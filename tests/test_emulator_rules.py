"""Security rules, checked against the running Firebase emulators.

Skipped unless the emulators are up (`npm --prefix frontend run emulators`). These go
through the same REST endpoints the web app's SDK uses, so the rules really are applied;
"admin" requests use the emulator's owner token the way the backend does.
"""

import secrets
import urllib.parse
import uuid

import httpx
import pytest

PROJECT = "demo-aquatrack"
BUCKET = f"{PROJECT}.appspot.com"
AUTH = "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1"
DOCS = f"http://127.0.0.1:8080/v1/projects/{PROJECT}/databases/(default)/documents"
STORAGE = f"http://127.0.0.1:9199/v0/b/{BUCKET}/o"
ADMIN = {"Authorization": "Bearer owner"}


def _emulators_running() -> bool:
    try:
        return all(
            httpx.get(url, timeout=1).status_code < 500
            for url in ("http://127.0.0.1:9099/", "http://127.0.0.1:8080/")
        )
    except httpx.HTTPError:
        return False


pytestmark = pytest.mark.skipif(not _emulators_running(), reason="Firebase emulators not running")


@pytest.fixture(scope="module", autouse=True)
def normal_rules():
    """These tests are about the normal rules. Load them whichever set the emulators were
    started with (`--restricted` for a demo rehearsal), and put that set back afterwards."""
    from test_emulator_restricted_rules import load_rules, rules_in_force

    before = rules_in_force()
    load_rules("firebase")
    assert rules_in_force() == "firebase"
    yield
    load_rules(before)


class User:
    def __init__(self):
        res = httpx.post(
            f"{AUTH}/accounts:signUp?key=demo-key",
            json={
                "email": f"rules-{secrets.token_hex(6)}@example.test",
                "password": secrets.token_urlsafe(12),
                "returnSecureToken": True,
            },
        ).json()
        self.uid, self.token = res["localId"], res["idToken"]
        self.firestore = {"Authorization": f"Bearer {self.token}"}
        self.storage = {"Authorization": f"Firebase {self.token}"}


@pytest.fixture(scope="module")
def alice():
    return User()


@pytest.fixture(scope="module")
def bob():
    return User()


def fields(**values):
    out = {}
    for key, value in values.items():
        if value is None:
            continue
        if isinstance(value, float):
            out[key] = {"doubleValue": value}
            continue
        kind = "integerValue" if isinstance(value, int) else "stringValue"
        out[key] = {kind: str(value) if isinstance(value, int) else value}
    return out


def create_video(user: User, video_id: str, **overrides) -> httpx.Response:
    """Create a video record the way the web app does (createdAt = server time)."""
    data = {
        "uid": user.uid,
        "status": "uploaded",
        "storagePath": f"videos/{user.uid}/{video_id}.mp4",
        "fileName": "swim.mp4",
        "contentType": "video/mp4",
        "sizeBytes": 1234,
        "swimDistanceM": 50,
        "swimTimeS": 48.2,
        "swimType": "sprint",
    } | overrides
    name = f"projects/{PROJECT}/databases/(default)/documents/videos/{video_id}"
    write = {
        "update": {"name": name, "fields": fields(**data)},
        "updateTransforms": [{"fieldPath": "createdAt", "setToServerValue": "REQUEST_TIME"}],
        "currentDocument": {"exists": False},
    }
    return httpx.post(f"{DOCS}:commit", json={"writes": [write]}, headers=user.firestore)


@pytest.fixture(scope="module")
def video(alice):
    """Alice's video, with an analysis and an artifact written by the backend (admin)."""
    video_id = f"rules-{secrets.token_hex(6)}"
    assert create_video(alice, video_id).status_code == 200
    analysis = f"{DOCS}/videos/{video_id}/analyses/a1"
    body = {"fields": fields(uid=alice.uid, schema_version="1.0")}
    assert httpx.patch(analysis, json=body, headers=ADMIN).status_code == 200
    artifact = f"analysis/{alice.uid}/{video_id}/a1/raw_pose.npz"
    up = httpx.post(
        f"http://127.0.0.1:9199/upload/storage/v1/b/{BUCKET}/o",
        params={"uploadType": "media", "name": artifact},
        content=b"pose-bytes",
        headers={"Content-Type": "application/octet-stream"},
    )
    assert up.status_code == 200
    interpretation = f"{DOCS}/videos/{video_id}/interpretations/i1"
    body = {"fields": fields(uid=alice.uid, interpretation_version="1.0")}
    assert httpx.patch(interpretation, json=body, headers=ADMIN).status_code == 200
    feedback = f"{DOCS}/videos/{video_id}/feedback/f1"
    body = {"fields": fields(uid=alice.uid, feedback_version="1.0")}
    assert httpx.patch(feedback, json=body, headers=ADMIN).status_code == 200
    return {
        "id": video_id,
        "analysis": analysis,
        "artifact": artifact,
        "interpretation": interpretation,
        "feedback": feedback,
    }


def obj(path: str) -> str:
    return f"{STORAGE}/{urllib.parse.quote(path, safe='')}"


def upload(user: User, path: str, content_type: str = "video/mp4") -> int:
    headers = user.storage | {"Content-Type": content_type}
    return httpx.post(
        STORAGE, params={"name": path}, content=b"x" * 64, headers=headers
    ).status_code


# ---------- existing upload flow ----------


def test_owner_can_upload_a_video_and_watch_it(alice):
    path = f"videos/{alice.uid}/{secrets.token_hex(4)}.mp4"
    assert upload(alice, path) == 200
    assert httpx.get(obj(path), params={"alt": "media"}, headers=alice.storage).status_code == 200


def test_upload_must_be_a_video_in_your_own_folder(alice, bob):
    assert upload(alice, f"videos/{bob.uid}/steal.mp4") == 403
    assert upload(alice, f"videos/{alice.uid}/notes.txt", content_type="text/plain") == 403
    assert httpx.post(STORAGE, params={"name": "videos/x/y.mp4"}, content=b"x").status_code == 403


def test_others_cannot_watch_a_video(alice, bob):
    path = f"videos/{alice.uid}/{secrets.token_hex(4)}.mp4"
    assert upload(alice, path) == 200
    assert httpx.get(obj(path), params={"alt": "media"}, headers=bob.storage).status_code == 403
    assert httpx.get(obj(path), params={"alt": "media"}).status_code == 403


# ---------- video records and job state ----------


def test_video_record_is_private_to_its_owner(alice, bob, video):
    url = f"{DOCS}/videos/{video['id']}"
    assert httpx.get(url, headers=alice.firestore).status_code == 200
    assert httpx.get(url, headers=bob.firestore).status_code == 403
    assert httpx.get(url).status_code == 403


def test_clients_cannot_forge_or_change_job_state(alice, bob, video):
    # can't create a record that already claims to be analysed, or one owned by someone else
    assert create_video(alice, f"forge-{secrets.token_hex(4)}", status="ready").status_code == 403
    assert create_video(alice, f"forge-{secrets.token_hex(4)}", uid=bob.uid).status_code == 403
    url = f"{DOCS}/videos/{video['id']}"
    for field, value in (("status", "ready"), ("latestAnalysisId", "fake")):
        res = httpx.patch(
            url,
            params={"updateMask.fieldPaths": field},
            json={"fields": fields(**{field: value})},
            headers=alice.firestore,
        )
        assert res.status_code == 403
    assert httpx.delete(url, headers=alice.firestore).status_code == 403


# ---------- analysis results ----------


def test_owner_can_read_their_analysis(alice, video):
    res = httpx.get(video["analysis"], headers=alice.firestore)
    assert res.status_code == 200
    assert res.json()["fields"]["schema_version"]["stringValue"] == "1.0"


def test_others_cannot_read_an_analysis(bob, video):
    assert httpx.get(video["analysis"], headers=bob.firestore).status_code == 403
    assert httpx.get(video["analysis"]).status_code == 403


def test_clients_cannot_write_analysis_results(alice, video):
    forged = {"fields": fields(uid=alice.uid, schema_version="1.0", grade="good")}
    assert httpx.patch(video["analysis"], json=forged, headers=alice.firestore).status_code == 403
    other = f"{DOCS}/videos/{video['id']}/analyses/forged"
    assert httpx.patch(other, json=forged, headers=alice.firestore).status_code == 403
    assert httpx.delete(video["analysis"], headers=alice.firestore).status_code == 403


def test_interpretations_are_read_only_and_private_to_their_owner(alice, bob, video):
    res = httpx.get(video["interpretation"], headers=alice.firestore)
    assert res.status_code == 200
    assert res.json()["fields"]["interpretation_version"]["stringValue"] == "1.0"
    assert httpx.get(video["interpretation"], headers=bob.firestore).status_code == 403
    assert httpx.get(video["interpretation"]).status_code == 403
    forged = {"fields": fields(uid=alice.uid, interpretation_version="1.0", note="forged")}
    for user in (alice, bob):
        assert (
            httpx.patch(video["interpretation"], json=forged, headers=user.firestore).status_code
            == 403
        )
    other = f"{DOCS}/videos/{video['id']}/interpretations/forged"
    assert httpx.patch(other, json=forged, headers=alice.firestore).status_code == 403
    assert httpx.delete(video["interpretation"], headers=alice.firestore).status_code == 403


def test_feedback_is_read_only_and_private_to_its_owner(alice, bob, video):
    assert httpx.get(video["feedback"], headers=alice.firestore).status_code == 200
    assert httpx.get(video["feedback"], headers=bob.firestore).status_code == 403
    assert httpx.get(video["feedback"]).status_code == 403
    forged = {"fields": fields(uid=alice.uid, feedback_version="1.0", note="forged")}
    assert httpx.patch(video["feedback"], json=forged, headers=alice.firestore).status_code == 403
    assert httpx.delete(video["feedback"], headers=alice.firestore).status_code == 403


def _profile_write(user, **extra):
    """Save a profile the way the web app does, with optional goal fields."""
    values = {
        "age": {"integerValue": "30"},
        "height_cm": {"integerValue": "175"},
        "weight_kg": {"integerValue": "70"},
        "swim_level": {"stringValue": "hobby"},
        "sessions_per_week": {"integerValue": "3"},
        "minutes_per_day": {"integerValue": "45"},
        "pbs": {"arrayValue": {}},
    } | extra
    name = f"projects/{PROJECT}/databases/(default)/documents/profiles/{user.uid}"
    write = {
        "update": {"name": name, "fields": values},
        "updateTransforms": [{"fieldPath": "updatedAt", "setToServerValue": "REQUEST_TIME"}],
    }
    return httpx.post(
        f"{DOCS}:commit", json={"writes": [write]}, headers=user.firestore
    ).status_code


def _strings(*values):
    return {"arrayValue": {"values": [{"stringValue": v} for v in values]}}


def test_profile_goals_are_optional_validated_and_private(alice, bob):
    assert _profile_write(alice) == 200  # a profile without goals still saves
    good = {
        "goals": _strings("stroke_consistency", "breathing"),
        "primary_goal": {"stringValue": "breathing"},
        "weak_note": {"stringValue": "my kick"},
    }
    assert _profile_write(alice, **good) == 200
    assert _profile_write(alice, goals=_strings("win_the_olympics")) == 403  # unknown goal
    not_chosen = {"goals": _strings("speed"), "primary_goal": {"stringValue": "breathing"}}
    assert _profile_write(alice, **not_chosen) == 403  # main goal must be one of the goals
    assert _profile_write(alice, weak_note={"stringValue": "x" * 201}) == 403
    assert _profile_write(alice, coach_id={"stringValue": "c1"}) == 403  # no other fields
    theirs = f"{DOCS}/profiles/{alice.uid}"
    assert httpx.get(theirs, headers=bob.firestore).status_code == 403


def test_clients_cannot_delete_videos_or_their_results_directly(alice, bob, video):
    """Deletion goes through the backend, which checks the owner and removes everything.
    The rules never let a browser delete a record and leave its private data behind."""
    doc = f"{DOCS}/videos/{video['id']}"
    for user in (alice, bob):
        assert httpx.delete(doc, headers=user.firestore).status_code == 403
        for key in ("analysis", "interpretation", "feedback"):
            assert httpx.delete(video[key], headers=user.firestore).status_code == 403
    assert httpx.delete(obj(video["artifact"]), headers=alice.storage).status_code == 403
    assert httpx.get(doc, headers=alice.firestore).status_code == 200


def _map(**values):
    return {"mapValue": {"fields": values}}


def test_training_preferences_are_optional_and_validated(alice):
    good = _map(
        days=_strings("mon", "wed"),
        time_of_day={"stringValue": "evening"},
        difficulty={"stringValue": "moderate"},
        strokes=_strings("Freestyle"),
        equipment=_strings("kickboard"),
        typical_distance_m={"integerValue": "1200"},
    )
    assert _profile_write(alice, training=good) == 200
    assert _profile_write(alice, training=_map()) == 200  # every preference is optional
    assert _profile_write(alice, training=_map(days=_strings("someday"))) == 403
    assert _profile_write(alice, training=_map(difficulty={"stringValue": "brutal"})) == 403
    assert _profile_write(alice, training=_map(equipment=_strings("jetpack"))) == 403
    assert _profile_write(alice, training=_map(typical_distance_m={"integerValue": "99999"})) == 403
    # nothing medical or otherwise unexpected can be stored there
    assert _profile_write(alice, training=_map(injuries={"stringValue": "shoulder"})) == 403


def test_training_plans_and_sessions_are_owner_read_only(alice, bob):
    """The backend writes training data after checking the owner and validating the edit.
    A browser can read its own documents and can never write, forge or delete one."""
    for collection in ("training_plans", "training_sessions"):
        doc = f"{DOCS}/{collection}/rules-{secrets.token_hex(4)}"
        body = {"fields": fields(uid=alice.uid, title="SYNTHETIC rules test", status="planned")}
        assert httpx.patch(doc, json=body, headers=ADMIN).status_code == 200
        assert httpx.get(doc, headers=alice.firestore).status_code == 200
        assert httpx.get(doc, headers=bob.firestore).status_code == 403
        assert httpx.get(doc).status_code == 403
        for user in (alice, bob):
            forged = {"fields": fields(uid=user.uid, title="forged", status="completed")}
            assert httpx.patch(doc, json=forged, headers=user.firestore).status_code == 403
            assert httpx.delete(doc, headers=user.firestore).status_code == 403
            new = f"{DOCS}/{collection}/forged-{secrets.token_hex(4)}"
            assert httpx.patch(new, json=forged, headers=user.firestore).status_code == 403
        assert httpx.delete(doc, headers=ADMIN).status_code == 200


def test_backend_bookkeeping_is_invisible_and_an_account_being_deleted_accepts_nothing(alice):
    carol = User()  # a disposable account for this test only
    for collection in ("training_state", "account_deletions", "system"):
        doc = f"{DOCS}/{collection}/{alice.uid}"
        assert (
            httpx.patch(doc, json={"fields": fields(uid=alice.uid)}, headers=ADMIN).status_code
            == 200
        )
        assert httpx.get(doc, headers=alice.firestore).status_code == 403
        assert (
            httpx.patch(
                doc, json={"fields": fields(uid=alice.uid)}, headers=alice.firestore
            ).status_code
            == 403
        )
        assert httpx.delete(doc, headers=alice.firestore).status_code == 403
        assert httpx.delete(doc, headers=ADMIN).status_code == 200
    assert _profile_write(carol) == 200
    assert httpx.delete(f"{DOCS}/profiles/{carol.uid}", headers=carol.firestore).status_code == 403
    marker = f"{DOCS}/account_deletions/{carol.uid}"
    assert (
        httpx.patch(marker, json={"fields": fields(uid=carol.uid)}, headers=ADMIN).status_code
        == 200
    )
    assert _profile_write(carol) == 403  # no profile can be written back during deletion
    assert (
        create_video(carol, f"late-{secrets.token_hex(4)}").status_code == 403
    )  # and no new upload record
    assert httpx.delete(marker, headers=ADMIN).status_code == 200
    assert _profile_write(carol) == 200


# ---------- analysis artifacts in storage ----------


def test_artifacts_are_readable_only_by_their_owner(alice, bob, video):
    url = obj(video["artifact"])
    assert httpx.get(url, params={"alt": "media"}, headers=alice.storage).content == b"pose-bytes"
    assert httpx.get(url, params={"alt": "media"}, headers=bob.storage).status_code == 403
    assert httpx.get(url, params={"alt": "media"}).status_code == 403


def test_clients_cannot_write_artifacts(alice, video):
    path = f"analysis/{alice.uid}/{video['id']}/a1/forged.npz"
    assert upload(alice, path, content_type="application/octet-stream") == 403
    assert httpx.delete(obj(video["artifact"]), headers=alice.storage).status_code == 403


def test_advice_is_read_only_and_private_to_its_owner(alice, bob, video):
    """`videos/{id}/advice/{adviceId}`: written by the backend, read by the owner only."""
    advice = f"{DOCS}/videos/{video['id']}/advice/adv1"
    body = {"fields": fields(uid=alice.uid, advice_version="1.0", source="ai")}
    assert httpx.patch(advice, json=body, headers=ADMIN).status_code == 200  # the backend's path
    assert httpx.get(advice, headers=alice.firestore).status_code == 200
    assert httpx.get(advice, headers=bob.firestore).status_code == 403
    assert httpx.get(advice).status_code == 403
    forged = {"fields": fields(uid=alice.uid, advice_version="1.0", source="ai", note="forged")}
    assert httpx.patch(advice, json=forged, headers=alice.firestore).status_code == 403
    assert httpx.delete(advice, headers=alice.firestore).status_code == 403
    # a client cannot create advice either, for its own video or for anyone's
    new = f"{DOCS}/videos/{video['id']}/advice/adv2"
    assert httpx.patch(new, json=forged, headers=alice.firestore).status_code == 403
    assert httpx.patch(new, json=forged, headers=bob.firestore).status_code == 403
    # listing the collection as another user gives nothing away
    listed = httpx.get(f"{DOCS}/videos/{video['id']}/advice", headers=bob.firestore)
    assert listed.status_code == 403


# ---------- Phase 10G: the swim entered with a video, and swims logged without one ----------


def test_a_new_upload_needs_the_swim_distance_and_time(alice):
    run = uuid.uuid4().hex[:8]  # the emulator keeps documents between runs
    assert create_video(alice, f"swim-ok-{run}", strokeCount=40).status_code == 200
    for bad in (
        {"swimDistanceM": None},  # missing
        {"swimTimeS": None},
        {"swimTimeS": 0},
        {"swimDistanceM": -50},
        {"swimTimeS": 5.0},  # 10 s per 100 m: not a swim
        {"swimTimeS": "48.20"},  # a string is not read as a time
        {"strokeCount": 0},
    ):
        video_id = f"swim-bad-{run}-{len(str(bad))}-{list(bad)[0]}"
        assert create_video(alice, video_id, **bad).status_code == 403, bad


def test_a_new_upload_needs_a_purpose_from_the_list(alice):
    """Phase 10J: Sprint, Endurance or Technique practice, chosen by the swimmer; nothing is
    assumed. Earlier documents without it stay readable (only creation is checked)."""
    run = uuid.uuid4().hex[:8]
    for kind in ("sprint", "endurance", "technique"):
        assert create_video(alice, f"purpose-{kind}-{run}", swimType=kind).status_code == 200
    for bad in (None, "", "Sprint", "race", 1):
        video_id = f"purpose-bad-{run}-{bad!s}"
        assert create_video(alice, video_id, swimType=bad).status_code == 403, bad


def test_logged_swims_are_read_only_for_clients_and_private(alice, bob):
    url = f"{DOCS}/swim_logs/log-rules-1"
    body = {"fields": fields(uid=alice.uid, distance_m=50, time_s=48.2)}
    assert httpx.patch(url, json=body, headers=alice.firestore).status_code == 403
    # written by the backend (the emulator's owner bypasses the rules)
    admin = {"Authorization": "Bearer owner"}
    assert httpx.patch(url, json=body, headers=admin).status_code == 200
    assert httpx.get(url, headers=alice.firestore).status_code == 200
    assert httpx.get(url, headers=bob.firestore).status_code == 403
    assert httpx.delete(url, headers=alice.firestore).status_code == 403
