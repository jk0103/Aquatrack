"""Google credentials for the backend, without a key file.

Firebase (Auth, Firestore, Storage) lives in one Google Cloud project and the GPU worker
job in another (docs/PHASE_9C_INTEGRATION.md). Two processes talk to them:

  the GPU worker   runs as its own service account inside Cloud Run. Google's application
                   default credentials are that account; nothing is configured here. Its
                   access to the Firebase project is a grant made in that project.
  the API          runs on Vercel, outside Google. `AQUATRACK_GCP_AUTH=vercel_oidc` makes it
                   exchange the short-lived identity token Vercel gives each deployment for
                   a Google access token (workload identity federation), acting as one
                   service account. No key exists to leak, copy or rotate.

Everything that needs a Google credential asks `credentials()`: the Firestore and Storage
clients (store.py), Firebase Auth administration (firebase.py) and the Cloud Run launcher
(dispatch.py). `None` means "use the library's default", which is the emulators locally and
the attached service account on Cloud Run.

The Vercel token arrives with every request (header `x-vercel-oidc-token`) and, in builds
and local `vercel dev`, in the environment (`VERCEL_OIDC_TOKEN`). It is never logged, stored
or returned. Whether a token is accepted is decided by Google, against the provider's own
conditions (which Vercel team, project and environment may act as the service account):
this module trusts nothing about it.
"""

import os
from contextvars import ContextVar
from functools import cache

MODES = ("adc", "vercel_oidc")
SCOPES = ("https://www.googleapis.com/auth/cloud-platform",)
TOKEN_HEADER = "x-vercel-oidc-token"
# The names Vercel's own Google Cloud guide uses, so its instructions can be followed as
# written.
FEDERATION_SETTINGS = (
    "GCP_PROJECT_NUMBER",
    "GCP_WORKLOAD_IDENTITY_POOL_ID",
    "GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID",
    "GCP_SERVICE_ACCOUNT_EMAIL",
)

_request_token: ContextVar[str] = ContextVar("aquatrack_vercel_oidc_token", default="")


def auth_mode() -> str:
    return os.environ.get("AQUATRACK_GCP_AUTH", "adc").strip().lower() or "adc"


def remember_request_token(token: str | None) -> None:
    """Called once per request with the platform's header. Kept for this request only."""
    _request_token.set((token or "").strip())


def current_token() -> str:
    return _request_token.get() or os.environ.get("VERCEL_OIDC_TOKEN", "").strip()


def problems(role: str = "api", local: bool = False) -> list[str]:
    """What is wrong with the credential settings, in plain words. No value is repeated."""
    env = os.environ
    mode = auth_mode()
    if mode not in MODES:
        return ["AQUATRACK_GCP_AUTH must be 'adc' or 'vercel_oidc'."]
    if mode == "adc":
        return []
    found: list[str] = []
    if local:
        found.append("AQUATRACK_GCP_AUTH=vercel_oidc reaches a real project: not allowed locally.")
    if role != "api":
        found.append(
            "AQUATRACK_GCP_AUTH=vercel_oidc is for the API on Vercel; the worker uses the "
            "service account Cloud Run runs it as."
        )
    missing = [name for name in FEDERATION_SETTINGS if not env.get(name, "").strip()]
    if missing:
        found.append("AQUATRACK_GCP_AUTH=vercel_oidc needs " + ", ".join(missing) + ".")
    number = env.get("GCP_PROJECT_NUMBER", "").strip()
    if number and not number.isdigit():
        found.append("GCP_PROJECT_NUMBER is the project's number (digits), not its id.")
    email = env.get("GCP_SERVICE_ACCOUNT_EMAIL", "").strip()
    if email and not email.endswith(".iam.gserviceaccount.com"):
        found.append("GCP_SERVICE_ACCOUNT_EMAIL must be a service account's address.")
    if env.get("GOOGLE_APPLICATION_CREDENTIALS"):
        found.append(
            "GOOGLE_APPLICATION_CREDENTIALS is set together with AQUATRACK_GCP_AUTH=vercel_oidc: "
            "remove the key file, the federation replaces it."
        )
    return found


def federation_audience() -> str:
    env = os.environ
    return (
        f"//iam.googleapis.com/projects/{env['GCP_PROJECT_NUMBER'].strip()}"
        f"/locations/global/workloadIdentityPools/{env['GCP_WORKLOAD_IDENTITY_POOL_ID'].strip()}"
        f"/providers/{env['GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID'].strip()}"
    )


def _federated():
    from google.auth import exceptions, identity_pool

    class VercelToken(identity_pool.SubjectTokenSupplier):
        """Hands Google the identity token Vercel issued for this request."""

        def get_subject_token(self, context, request):
            token = current_token()
            if not token:
                raise exceptions.RefreshError(
                    "No Vercel identity token is available (is OIDC federation enabled "
                    "for this Vercel project?)."
                )
            return token

    email = os.environ["GCP_SERVICE_ACCOUNT_EMAIL"].strip()
    return identity_pool.Credentials(
        audience=federation_audience(),
        subject_token_type="urn:ietf:params:oauth:token-type:jwt",
        token_url="https://sts.googleapis.com/v1/token",
        subject_token_supplier=VercelToken(),
        service_account_impersonation_url=(
            "https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/"
            f"{email}:generateAccessToken"
        ),
        scopes=list(SCOPES),
    )


@cache
def credentials():
    """The credential every Google client in this process uses, or None for the library's
    default (emulators locally, the attached service account on Cloud Run). One object per
    process: Google's libraries refresh it when its access token runs out."""
    if auth_mode() != "vercel_oidc":
        return None
    return _federated()


def keep_fresh() -> None:
    """Renew the access token while this request's identity token is at hand. Google's
    clients also refresh by themselves, but may do so from a thread that has no request
    (and so no token to exchange); doing it here, once per request when needed, avoids
    that. A failure is left to the call that needs the credential, which reports it."""
    creds = credentials()
    if creds is None or creds.valid or not _request_token.get():
        return
    try:
        from google.auth.transport.requests import Request

        creds.refresh(Request())
    except Exception:  # noqa: S110 - reported where the credential is used
        pass


def firebase_credential():
    """`credentials()` in the form firebase_admin takes, or None."""
    google_credential = credentials()
    if google_credential is None:
        return None
    from firebase_admin import credentials as firebase_credentials

    class Federated(firebase_credentials.Base):
        def get_credential(self):
            return google_credential

    return Federated()
