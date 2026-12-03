"""The QA demonstration account's own entries (Phase 10L): sign-up, profile, logged swims and
training sessions, written through the deployed app's public paths only (Firebase Auth's
e-mail sign-up, the profile's Firestore rules, the API's /swims and /training/sessions),
exactly as the web app writes them. No admin rights, no model, no AI call, no analysis.

    FIREBASE_API_KEY=... QA_ACCOUNT_FILE=docs/private/qa_demo/account.json \
        uv run python scripts/qa_demo_account.py [--link-video <copied video id>]

The account file (private, ignored by git) holds {"email", "password"}; when it does not exist
a strong password is made and saved there. The password is never printed. Every entry below is
FICTIONAL demonstration data for a test account and is labelled so in the app (profile note,
swim notes). Running it again adds nothing that is already there (swims by date, distance and
time; sessions by date and title). It prints a manifest of what it wrote (no secrets).
"""

import argparse
import json
import os
import secrets
import string
import sys
import urllib.error
import urllib.request
from pathlib import Path

PROJECT = "aquaproject-ac6ab"
API = os.environ.get("AQUATRACK_API", "https://aquatrack-api.vercel.app").rstrip("/")
EMAIL = "qa.demo@aquatrack.test"
NAME = "QA Demo Swimmer"
NOTE = "QA demo account: fictional swimmer settings and fictional swim times for demonstrations."

PROFILE = {
    "age": 24,
    "height_cm": 172,
    "weight_kg": 65,
    "swim_level": "hobby",
    "sessions_per_week": 3,
    "minutes_per_day": 45,
    "goals": ["stroke_consistency", "body_alignment", "endurance"],
    "primary_goal": "stroke_consistency",
    "target": {"event": "100 Free", "pool": "25 m", "seconds": 110},
    "weak_note": NOTE,
    "pbs": [],
    "training": {
        "days": ["tue", "thu", "sat"],
        "time_of_day": "evening",
        "typical_distance_m": 1200,
        "strokes": ["Freestyle"],
        "equipment": ["kickboard"],
        "difficulty": "moderate",
    },
}

# (date, distance m, time, purpose, stroke count or None): fictional times, typed as a swimmer
# would. Groups: 25 m technique (with the three copied videos), 100 m endurance, 50 m sprint.
SWIMS = [
    ("2026-11-10", 25, "35.10", "technique", 25),
    ("2026-11-12", 25, "34.60", "technique", None),
    ("2026-11-17", 25, "33.90", "technique", 24),
    ("2026-11-19", 25, "33.50", "technique", None),
    ("2026-11-25", 25, "32.90", "technique", 23),
    ("2026-11-27", 25, "32.40", "technique", None),
    ("2026-12-02", 25, "31.80", "technique", 22),
    ("2026-11-11", 100, "1:58.40", "endurance", 92),
    ("2026-11-16", 100, "1:56.90", "endurance", None),
    ("2026-11-21", 100, "1:57.60", "endurance", 90),
    ("2026-11-26", 100, "1:55.20", "endurance", None),
    ("2026-11-30", 100, "1:54.10", "endurance", 88),
    ("2026-11-15", 50, "41.20", "sprint", None),
    ("2026-11-23", 50, "40.10", "sprint", 40),
    ("2026-11-29", 50, "39.60", "sprint", None),
]

W, C = ("warm.easy_swim", 10), ("cool.easy_swim", 5)
KINDS = {
    "Easy freestyle and stroke count": [
        W,
        ("tech.count_strokes", 10),
        ("main.easy_repeats", 20),
        C,
    ],
    "Head and body line": [
        W,
        ("tech.head_still", 10),
        ("tech.side_kick", 10),
        ("main.technique_swim", 10),
        C,
    ],
    "Steady freestyle": [W, ("main.steady_repeats", 25), C],
    "Breathing rhythm": [W, ("tech.breathe_every_three", 10), ("tech.kickboard_breathing", 10), C],
    "Stroke count practice": [W, ("tech.count_strokes", 10), ("main.technique_swim", 15), C],
    "Technique practice": [W, ("tech.catch_up", 10), ("main.technique_swim", 15), C],
    "Even-effort repeats": [W, ("tech.even_pace", 15), ("main.easy_repeats", 15), C],
}
# (date, title, wanted status, note when completed); "link" = the copied video of that day
SESSIONS = [
    ("2026-11-21", "Easy freestyle and stroke count", "completed", "Counted strokes each length."),
    ("2026-11-24", "Head and body line", "completed", "Side kick felt easier on the left."),
    ("2026-11-26", "Steady freestyle", "completed", ""),
    ("2026-11-28", "Breathing rhythm", "skipped", ""),
    ("2026-12-01", "Stroke count practice", "completed", "Filmed a 25 m length. link"),
    ("2026-12-03", "Technique practice", "planned", ""),
    ("2026-12-05", "Steady freestyle", "planned", ""),
    ("2026-12-08", "Head and body line", "planned", ""),
    ("2026-12-10", "Even-effort repeats", "planned", ""),
    ("2026-12-12", "Easy freestyle and stroke count", "planned", ""),
]


def call(method: str, url: str, body=None, token: str = "") -> dict:
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        detail = e.read().decode(errors="replace")[:300]
        raise RuntimeError(f"{method} {url.split('?')[0]} -> {e.code} {detail}") from None


def account(path: Path, key: str) -> tuple[str, str]:
    """Sign in, or sign up first; returns (uid, id token). Never prints the password."""
    if path.exists():
        creds = json.loads(path.read_text())
    else:
        alphabet = string.ascii_letters + string.digits
        pw = "".join(secrets.choice(alphabet) for _ in range(20)) + "-Qa7"
        creds = {"email": EMAIL, "password": pw}
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(creds))
        path.chmod(0o600)
    base = "https://identitytoolkit.googleapis.com/v1/accounts"
    body = {"email": creds["email"], "password": creds["password"], "returnSecureToken": True}
    try:
        r = call("POST", f"{base}:signInWithPassword?key={key}", body)
    except RuntimeError as e:
        if "EMAIL_NOT_FOUND" not in str(e) and "INVALID_LOGIN_CREDENTIALS" not in str(e):
            raise
        r = call("POST", f"{base}:signUp?key={key}", body)
        print("account created", file=sys.stderr)
    call("POST", f"{base}:update?key={key}", {"idToken": r["idToken"], "displayName": NAME})
    return r["localId"], r["idToken"]


def _value(v):
    if isinstance(v, bool):
        return {"booleanValue": v}
    if isinstance(v, int):
        return {"integerValue": str(v)}
    if isinstance(v, float):
        return {"doubleValue": v}
    if isinstance(v, str):
        return {"stringValue": v}
    if isinstance(v, list):
        return {"arrayValue": {"values": [_value(x) for x in v]}}
    if isinstance(v, dict):
        return {"mapValue": {"fields": {k: _value(x) for k, x in v.items()}}}
    raise TypeError(type(v))


def profile(uid: str, token: str) -> None:
    """The profile as the Profile page saves it (its Firestore rules decide)."""
    name = f"projects/{PROJECT}/databases/(default)/documents/profiles/{uid}"
    body = {
        "writes": [
            {
                "update": {"name": name, "fields": {k: _value(v) for k, v in PROFILE.items()}},
                "updateTransforms": [
                    {"fieldPath": "updatedAt", "setToServerValue": "REQUEST_TIME"}
                ],
            }
        ]
    }
    url = f"https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)/documents:commit"
    call("POST", url, body, token)


def swims(token: str) -> list[str]:
    have = call("GET", f"{API}/swims", token=token)["swims"]
    seen = {(s["date"], float(s["distance_m"]), float(s["time_s"])): s["id"] for s in have}
    ids = []
    for day, dist, time, purpose, count in SWIMS:
        mm, _, ss = time.rpartition(":")
        secs = round((int(mm) * 60 if mm else 0) + float(ss), 2)
        if (day, float(dist), secs) in seen:
            ids.append(seen[(day, float(dist), secs)])
            continue
        body = {
            "date": day,
            "distance_m": dist,
            "time": time,
            "stroke": "Freestyle",
            "purpose": purpose,
            "pool_length": "25 m",
            "notes": "QA demo entry: fictional time.",
        }
        if count:
            body["stroke_count"] = count
        ids.append(call("POST", f"{API}/swims", body, token)["id"])
    return ids


def sessions(token: str, link_video: str) -> list[dict]:
    cal = call("GET", f"{API}/training/calendar?start=2026-11-01&end=2026-12-31", token=token)
    have = {(s["date"], s["title"]): s for s in cal["sessions"] if s["status"] != "replaced"}
    out = []
    for day, title, want, note in SESSIONS:
        s = have.get((day, title))
        if s is None:
            items = [{"activity_id": a, "minutes": m} for a, m in KINDS[title]]
            body = {"date": day, "title": title, "items": items}
            s = call("POST", f"{API}/training/sessions", body, token)
        if s["status"] == "planned" and want == "completed":
            body = {
                "revision": s["revision"],
                "completed_on": day,
                "note": note.replace(" link", ""),
            }
            if note.endswith("link") and link_video:
                body["video_id"] = link_video
            s = call("POST", f"{API}/training/sessions/{s['id']}/complete", body, token)
        elif s["status"] == "planned" and want == "skipped":
            body = {"revision": s["revision"], "status": "skipped"}
            s = call("PATCH", f"{API}/training/sessions/{s['id']}", body, token)
        out.append({"id": s["id"], "date": day, "title": title, "status": s["status"]})
    return out


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--link-video", default="")
    p.add_argument("--only-account", action="store_true")
    a = p.parse_args()
    key = os.environ["FIREBASE_API_KEY"]
    uid, token = account(Path(os.environ["QA_ACCOUNT_FILE"]), key)
    manifest: dict = {"uid": uid, "email": EMAIL, "display_name": NAME}
    profile(uid, token)
    manifest["profile"] = f"profiles/{uid}"
    if not a.only_account:
        manifest["swim_logs"] = swims(token)
        manifest["training_sessions"] = sessions(token, a.link_video)
    json.dump(manifest, sys.stdout, indent=1)


if __name__ == "__main__":
    main()
