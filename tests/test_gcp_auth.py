"""Google credentials without a key file (aquatrack.api.gcp): the settings, how the Vercel
identity token reaches Google's token exchange, and that every Google client in the backend
takes its credential from this one place.

Nothing here talks to Google or to Vercel. The token exchange is answered by a FAKE HTTP
transport, so these tests show the request the API would make, never that a real pool,
provider or service account accepts it.
"""

import json

import pytest

from aquatrack.api import config, gcp

FEDERATION = {
    "AQUATRACK_GCP_AUTH": "vercel_oidc",
    "GCP_PROJECT_NUMBER": "437130896295",
    "GCP_WORKLOAD_IDENTITY_POOL_ID": "vercel",
    "GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID": "vercel",
    "GCP_SERVICE_ACCOUNT_EMAIL": "aquatrack-api@aquatrack-gpu.iam.gserviceaccount.com",
}
PRODUCTION = {
    "AQUATRACK_ENV": "production",
    "FIREBASE_PROJECT_ID": "aquatrack-live",
    "FIREBASE_STORAGE_BUCKET": "aquatrack-live.firebasestorage.app",
    "AQUATRACK_ALLOW_PRODUCTION_FIREBASE": "1",
    "AQUATRACK_WORKER": "external",
    "AQUATRACK_POSE_SOURCE": "local",
}
NAMES = [
    *FEDERATION,
    *PRODUCTION,
    "VERCEL_OIDC_TOKEN",
    "GOOGLE_APPLICATION_CREDENTIALS",
    "AQUATRACK_ALLOW_SERVICE_ACCOUNT_KEY",
    "FIREBASE_AUTH_EMULATOR_HOST",
    "FIRESTORE_EMULATOR_HOST",
    "STORAGE_EMULATOR_HOST",
    "AQUATRACK_DISPATCH",
]


@pytest.fixture
def env(monkeypatch):
    def configure(**values):
        for name in NAMES:
            monkeypatch.delenv(name, raising=False)
        for name, value in values.items():
            monkeypatch.setenv(name, value)
        gcp.credentials.cache_clear()
        gcp.remember_request_token("")

    yield configure
    gcp.credentials.cache_clear()
    gcp.remember_request_token("")


class FakeResponse:
    def __init__(self, body):
        self.status, self.data, self.headers = 200, json.dumps(body).encode(), {}


class FakeGoogle:
    """FAKE transport standing in for Google's token endpoints: records what was sent."""

    def __init__(self):
        self.calls = []

    def __call__(self, url, method="GET", body=None, headers=None, **kwargs):
        self.calls.append((url, body, headers or {}))
        if "sts.googleapis.com" in url:
            return FakeResponse(
                {
                    "access_token": "federated-token",
                    "issued_token_type": "urn:ietf:params:oauth:token-type:access_token",
                    "token_type": "Bearer",
                    "expires_in": 3600,
                }
            )
        return FakeResponse({"accessToken": "sa-token", "expireTime": "2099-01-01T00:00:00Z"})


def test_by_default_the_librarys_own_credential_is_used(env):
    env()
    assert gcp.auth_mode() == "adc" and gcp.credentials() is None
    assert gcp.firebase_credential() is None and gcp.problems() == []


def test_the_vercel_token_is_exchanged_for_the_service_accounts_access_token(env):
    env(**FEDERATION)
    creds = gcp.credentials()
    assert creds is gcp.credentials()  # one object per process
    gcp.remember_request_token("vercel.jwt.for-this-request")
    google = FakeGoogle()
    creds.refresh(google)
    exchange, impersonation = google.calls
    assert exchange[0] == "https://sts.googleapis.com/v1/token"
    sent = exchange[1].decode() if isinstance(exchange[1], bytes) else str(exchange[1])
    assert "vercel.jwt.for-this-request" in sent  # the request's own token, not a stored one
    assert "workloadIdentityPools%2Fvercel%2Fproviders%2Fvercel" in sent
    assert "projects%2F437130896295" in sent
    assert impersonation[0] == (
        "https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/"
        "aquatrack-api@aquatrack-gpu.iam.gserviceaccount.com:generateAccessToken"
    )
    assert creds.token == "sa-token" and creds.valid


def test_the_token_comes_from_the_request_first_then_the_environment(env):
    env(**FEDERATION, VERCEL_OIDC_TOKEN="from-the-build-environment")
    assert gcp.current_token() == "from-the-build-environment"
    gcp.remember_request_token("from-the-request")
    assert gcp.current_token() == "from-the-request"


def test_without_any_vercel_token_the_exchange_fails_clearly_and_asks_google_nothing(env):
    from google.auth import exceptions

    env(**FEDERATION)
    google = FakeGoogle()
    with pytest.raises(exceptions.RefreshError, match="No Vercel identity token"):
        gcp.credentials().refresh(google)
    assert google.calls == []


def test_firebase_admin_gets_the_same_credential(env):
    env(**FEDERATION)
    wrapped = gcp.firebase_credential()
    assert wrapped.get_credential() is gcp.credentials()


def test_keep_fresh_renews_only_when_needed_and_never_raises(env, monkeypatch):
    env(**FEDERATION)
    gcp.keep_fresh()  # no request token: nothing to exchange, nothing raised
    creds = gcp.credentials()
    refreshed = []
    monkeypatch.setattr(type(creds), "refresh", lambda self, request: refreshed.append(1))
    gcp.remember_request_token("a.b.c")
    gcp.keep_fresh()
    assert refreshed == [1]
    monkeypatch.setattr(type(creds), "valid", property(lambda self: True))
    gcp.keep_fresh()
    assert refreshed == [1]  # still valid: no second exchange

    def broken(self, request):
        raise RuntimeError("sts unreachable")

    monkeypatch.setattr(type(creds), "valid", property(lambda self: False))
    monkeypatch.setattr(type(creds), "refresh", broken)
    gcp.keep_fresh()  # the call that needs the credential reports it, not the middleware


def test_federation_settings_are_checked(env):
    env(**PRODUCTION, **FEDERATION)
    assert config.validate("api") == []

    def complaint(role="api", **change):
        values = {k: v for k, v in (PRODUCTION | FEDERATION | change).items() if v is not None}
        env(**values)
        return " ".join(config.validate(role))

    assert "needs GCP_PROJECT_NUMBER" in complaint(GCP_PROJECT_NUMBER=None)
    assert "digits" in complaint(GCP_PROJECT_NUMBER="aquatrack-gpu")
    assert "service account's address" in complaint(GCP_SERVICE_ACCOUNT_EMAIL="me@example.com")
    assert "must be 'adc' or 'vercel_oidc'" in complaint(AQUATRACK_GCP_AUTH="key")
    # the worker never federates: Cloud Run runs it as its own service account
    assert "the worker uses the service account" in complaint(role="worker")
    # a key file and the federation together is a leftover
    both = complaint(GOOGLE_APPLICATION_CREDENTIALS="/keys/secret.json")
    assert "remove the key file" in both and "/keys/secret.json" not in both
    # locally the federation would reach a real project
    env(AQUATRACK_ENV="test", **FEDERATION)
    assert "not allowed locally" in " ".join(config.validate("api"))


def test_production_refuses_a_key_file_unless_it_is_asked_for_by_name(env):
    env(**PRODUCTION, GOOGLE_APPLICATION_CREDENTIALS="/keys/secret.json")
    said = " ".join(config.validate("worker"))
    assert "no service-account key" in said and "/keys/secret.json" not in said
    env(
        **PRODUCTION,
        GOOGLE_APPLICATION_CREDENTIALS="/keys/secret.json",
        AQUATRACK_ALLOW_SERVICE_ACCOUNT_KEY="1",
    )
    assert config.validate("worker") == []


def test_the_store_names_the_firebase_project_and_takes_the_shared_credential(env, monkeypatch):
    """A worker running in the GPU project must open Firestore and Storage of the Firebase
    project, not of the project it runs in. FAKE clients: nothing is contacted."""
    from google.cloud import firestore, storage

    from aquatrack.api import store

    env(**PRODUCTION)
    monkeypatch.setenv("GOOGLE_CLOUD_PROJECT", "aquatrack-gpu")  # where the job runs
    monkeypatch.setattr(store, "FIREBASE_PROJECT_ID", "aquatrack-live")
    opened = {}

    class Client:
        def __init__(self, project=None, credentials=None):
            opened[type(self).__name__] = (project, credentials)

        def bucket(self, name):
            opened["bucket"] = name
            return name

    monkeypatch.setattr(firestore, "Client", type("Firestore", (Client,), {}))
    monkeypatch.setattr(storage, "Client", type("Storage", (Client,), {}))
    store.FirebaseStore()
    assert opened["Firestore"] == ("aquatrack-live", None)  # the attached service account
    assert opened["Storage"] == ("aquatrack-live", None)
    assert opened["bucket"] == "aquatrack-live.firebasestorage.app"

    env(**PRODUCTION, **FEDERATION)  # the API on Vercel: the federated credential
    store.FirebaseStore()
    assert opened["Firestore"] == ("aquatrack-live", gcp.credentials())
    assert opened["Storage"][1] is gcp.credentials()


def test_the_cloud_run_launcher_uses_the_shared_credential(env, monkeypatch):
    from google.auth.transport import requests as transport

    from aquatrack.api.dispatch import CloudRunJobLauncher

    env(**FEDERATION)
    used = []
    monkeypatch.setattr(transport, "AuthorizedSession", lambda creds: used.append(creds) or "s")
    launcher = CloudRunJobLauncher("aquatrack-gpu", "us-central1", "aquatrack-worker")
    assert launcher._http() == "s" and used == [gcp.credentials()]


def test_the_api_takes_the_platform_token_from_the_request_only_when_federating(env, monkeypatch):
    from fastapi.testclient import TestClient

    from aquatrack.api.main import app

    seen = []
    monkeypatch.setattr(gcp, "remember_request_token", seen.append)
    monkeypatch.setattr(gcp, "keep_fresh", lambda: None)
    env()
    seen.clear()
    client = TestClient(app)
    assert client.get("/health", headers={gcp.TOKEN_HEADER: "ignored"}).status_code == 200
    assert seen == []  # not federating: the header means nothing
    env(**FEDERATION)
    seen.clear()
    assert client.get("/health", headers={gcp.TOKEN_HEADER: "a.b.c"}).status_code == 200
    assert seen == ["a.b.c"]
    body = client.get("/health").text
    assert "a.b.c" not in body  # never returned


def test_on_vercel_access_claims_are_synced_with_the_first_request_not_at_start(env, monkeypatch):
    """At start-up there is no request and so no identity token to exchange; the claim sync
    of a restricted deployment therefore runs once, inside the first real request."""
    from fastapi.testclient import TestClient

    from aquatrack.api import main

    calls = []
    monkeypatch.setattr(main, "sync_access_claims", lambda uids: calls.append(set(uids)) or {})
    monkeypatch.setattr(gcp, "keep_fresh", lambda: None)
    monkeypatch.setitem(main._claims, "synced", False)
    env(**FEDERATION)
    monkeypatch.setenv("AQUATRACK_ACCESS", "restricted")
    monkeypatch.setenv("AQUATRACK_ALLOWED_UIDS", "uid-a,uid-b")
    with TestClient(main.app) as client:  # start-up runs here
        assert calls == []
        client.get("/health")  # liveness never waits on Google
        assert calls == []
        client.get("/health/ready", headers={gcp.TOKEN_HEADER: "a.b.c"})
        client.get("/health/ready", headers={gcp.TOKEN_HEADER: "a.b.c"})
    assert calls == [{"uid-a", "uid-b"}]  # once per process


def test_a_failed_claim_sync_is_tried_again_and_never_opens_the_door(env, monkeypatch):
    from aquatrack.api import main

    attempts = []

    def failing(uids):
        attempts.append(1)
        raise RuntimeError("identity toolkit unreachable")

    monkeypatch.setattr(main, "sync_access_claims", failing)
    monkeypatch.setitem(main._claims, "synced", False)
    env()
    monkeypatch.setenv("AQUATRACK_ACCESS", "restricted")
    main.sync_claims_once()
    main.sync_claims_once()
    assert len(attempts) == 2 and main._claims["synced"] is False
