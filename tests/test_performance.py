"""Phase 10G / 10J: swims logged without a video, the swim entered with a video, pace, distance
per stroke and the groups (swim distance, stroke, purpose) that share a progress line.
Hand-made records; nothing here is a real swimmer's data."""

from datetime import date

import pytest
from fastapi.testclient import TestClient
from firebase_admin import auth

from aquatrack import performance as perf
from aquatrack.api import firebase, jobs, main
from aquatrack.api.store import MemoryStore, _record

UID = "swimmer-1"


# ---------- times, distances, pace ----------


@pytest.mark.parametrize(
    ("text", "seconds"),
    [
        ("31.80", 31.8),
        ("48.2", 48.2),
        ("1:05.20", 65.2),
        ("2:15.00", 135.0),
        ("1:02:03.5", 3723.5),
        (48.2, 48.2),
    ],
)
def test_common_time_formats_are_read_as_seconds(text, seconds):
    assert perf.parse_time(text) == seconds


@pytest.mark.parametrize(
    "bad", ["", "abc", "0", "-5", "1:75.00", "1::05", "48,20", "1:05.201", True, None, 0]
)
def test_a_time_that_cannot_be_read_is_refused_not_guessed(bad):
    with pytest.raises(perf.PerformanceError):
        perf.parse_time(bad)


def test_pace_is_time_times_100_over_distance():
    assert perf.pace_per_100(50, 48.2) == 96.4
    assert perf.format_pace(96.4) == "1:36.4"
    assert perf.pace_per_100(200, 135.0) == 67.5


def test_distance_per_stroke_needs_a_stroke_count_for_the_same_swim():
    assert perf.distance_per_stroke(50, 40) == 1.25
    assert perf.distance_per_stroke(50, None) is None
    assert perf.distance_per_stroke(50, 0) is None


@pytest.mark.parametrize(
    "body",
    [
        {"distance_m": 50},  # no time
        {"time": "48.20"},  # no distance
        {"distance_m": 0, "time": "48.20"},
        {"distance_m": -50, "time": "48.20"},
        {"distance_m": 50, "time": "5.00"},  # 10 s per 100 m
        {"distance_m": 50, "time": "20:00.00"},  # 40 min per 100 m
        {"distance_m": 50, "time": "48.20", "stroke_count": 2.5},
        {"distance_m": 50, "time": "48.20", "stroke": "Doggy"},
        {"distance_m": 50, "time": "48.20", "purpose": "race"},
        {"distance_m": 50, "time": "48.20", "date": "2099-01-01"},
        # Phase 10J: the stroke and the purpose are required and never assumed
        {"distance_m": 50, "time": "48.20", "stroke": "Freestyle"},
        {"distance_m": 50, "time": "48.20", "purpose": "sprint"},
        {"distance_m": 50, "time": "48.20", "stroke": "Freestyle", "purpose": ""},
        {"distance_m": 50, "time": "48.20", "stroke": "Freestyle", "purpose": "Sprint"},
    ],
)
def test_a_logged_swim_is_checked(body):
    with pytest.raises(perf.PerformanceError):
        perf.clean_log(body, today=date(2026, 12, 2))


SWIM = {"stroke": "Freestyle", "purpose": "sprint"}


def test_the_swimmers_local_day_may_be_one_ahead_of_the_servers():
    # 04:30 on Dec 3 in Seoul is still Dec 2 in UTC
    assert (
        perf.clean_log(
            {"distance_m": 50, "time": "48.20", "date": "2026-12-03", **SWIM},
            today=date(2026, 12, 2),
        )["date"]
        == "2026-12-03"
    )
    with pytest.raises(perf.PerformanceError):
        perf.clean_log(
            {"distance_m": 50, "time": "48.20", "date": "2026-12-04", **SWIM},
            today=date(2026, 12, 2),
        )


def test_optional_details_are_left_out_when_not_given():
    out = perf.clean_log({"distance_m": "50", "time": "48.20", **SWIM}, today=date(2026, 12, 2))
    assert out == {
        "date": "2026-12-02",
        "distance_m": 50.0,
        "time_s": 48.2,
        "pace_s_per_100m": 96.4,
        "stroke": "Freestyle",
        "purpose": "sprint",
        "pool_length": "",
        "stroke_count": None,
        "notes": "",
    }


# ---------- the group key (Phase 10J) ----------


def test_the_group_key_is_the_three_entries_however_they_were_written():
    keys = {
        perf.group_key(50, "Freestyle", "sprint"),
        perf.group_key(50.0, "freestyle", "sprint"),
        perf.group_key("50", "Freestyle", "sprint"),
        perf.group_key("50 m", "FREESTYLE", "sprint"),
    }
    assert keys == {"50|Freestyle|sprint"}
    assert (
        perf.group_name(50.0, "freestyle", "technique") == "50 m · Freestyle · Technique practice"
    )
    for missing in [(None, "Freestyle", "sprint"), (50, "", "sprint"), (50, "Freestyle", "")]:
        assert perf.group_key(*missing) is None
    assert perf.missing(None, "Freestyle", "") == [perf.NO_DISTANCE, perf.NO_PURPOSE]


# ---------- the API: no job, no model, owner only ----------


@pytest.fixture
def store():
    return MemoryStore()


@pytest.fixture
def client(monkeypatch, store):
    def fake_verify(token: str) -> dict:
        if token == "good-token":
            return {"uid": UID}
        if token == "other-token":
            return {"uid": "swimmer-2"}
        raise auth.InvalidIdTokenError("bad token")

    class NoRunner:
        """Any attempt to start analysis work fails the test."""

        def __init__(self, s):
            self.store = s

        def submit(self, video_id):  # pragma: no cover - must never be called
            raise AssertionError("a logged swim must not start a job")

    monkeypatch.setattr(firebase, "verify_token", fake_verify)
    main.app.dependency_overrides[main.get_runner] = lambda: NoRunner(store)
    yield TestClient(main.app)
    main.app.dependency_overrides.clear()


ME = {"Authorization": "Bearer good-token"}
OTHER = {"Authorization": "Bearer other-token"}


def post(client, headers=ME, **body):
    return client.post("/swims", json={**SWIM, **body}, headers=headers)


def test_logging_a_swim_saves_one_document_and_starts_nothing(client, store, monkeypatch):
    called = []
    monkeypatch.setattr(jobs, "run_job", lambda *a, **k: called.append("job"))
    res = post(client, distance_m=50, time="48.20")
    assert res.status_code == 201, res.text
    doc = res.json()
    assert doc["pace_s_per_100m"] == 96.4 and doc["kind"] == "swim_log" and doc["uid"] == UID
    assert called == [] and store.videos == {} and store.files == {}
    assert store.analyses == {} and store.advice == {} and store.frames == {}
    assert list(store.docs["swim_logs"]) == [doc["id"]]
    # read back, as after a refresh
    assert client.get(f"/swims/{doc['id']}", headers=ME).json()["time_s"] == 48.2


def test_a_logged_swim_without_a_purpose_is_refused(client, store):
    res = client.post(
        "/swims", json={"distance_m": 50, "time": "48.20", "stroke": "Freestyle"}, headers=ME
    )
    assert res.status_code == 422 and "purpose" in res.json()["detail"].lower()
    res = post(client, distance_m=50, time="48.20", purpose="race")
    assert res.status_code == 422
    assert "swim_logs" not in store.docs or store.docs["swim_logs"] == {}


def test_a_logged_swim_is_its_owners_only(client):
    doc = post(client, distance_m=100, time="1:45.00").json()
    assert client.get(f"/swims/{doc['id']}", headers=OTHER).status_code == 404
    assert (
        client.put(
            f"/swims/{doc['id']}", json={"distance_m": 100, "time": "1:40", **SWIM}, headers=OTHER
        ).status_code
        == 404
    )
    assert client.delete(f"/swims/{doc['id']}", headers=OTHER).status_code == 404
    assert client.get(f"/swims/{doc['id']}", headers={}).status_code == 401


def test_the_list_holds_the_callers_swims_only(client):
    post(client, distance_m=50, time="48.20")
    post(client, OTHER, distance_m=50, time="47.00")
    mine = client.get("/swims", headers=ME).json()["swims"]
    assert [s["time_s"] for s in mine] == [48.2]
    assert client.get("/swims", headers={}).status_code == 401


def test_a_logged_swim_can_be_edited_and_deleted(client, store):
    doc = post(client, distance_m=100, time="1:45.00").json()
    edited = client.put(
        f"/swims/{doc['id']}",
        json={"distance_m": 100, "time": "1:40.00", "stroke_count": 80, **SWIM},
        headers=ME,
    ).json()
    assert edited["pace_s_per_100m"] == 100.0 and edited["stroke_count"] == 80
    assert edited["created_at"] == doc["created_at"]
    assert (
        client.put(
            f"/swims/{doc['id']}", json={"distance_m": 100, "time": "x", **SWIM}, headers=ME
        ).status_code
        == 422
    )
    assert client.delete(f"/swims/{doc['id']}", headers=ME).json() == {"deleted": True}
    assert store.docs["swim_logs"] == {}


def test_an_invalid_swim_is_refused_with_a_plain_reason(client):
    res = post(client, distance_m=50, time="5.00")
    assert res.status_code == 422 and "per 100 m" in res.json()["detail"]


# ---------- performance across swims ----------


def video(vid, **fields):
    base = {
        "uid": UID,
        "storagePath": f"videos/{UID}/{vid}.mp4",
        "status": "ready",
        "stroke": "Freestyle",
        "camera": "Underwater",
        "distance": "50 m",
        "createdAt": "2026-12-01T10:00:00+00:00",
    }
    return _record(vid, base | fields)


def test_a_videos_swim_comes_from_its_entries_never_from_the_clip():
    old = perf.from_video(video("old", timeSeconds=30.0, durationSeconds=26.0))
    assert old.distance_m is None and old.pace is None  # the clip's "50 m" is not the swim's
    assert old.key() is None and perf.NO_DISTANCE in old.missing()
    r = perf.from_video(
        video("new", swimDistanceM=50, swimTimeS=48.2, swimType="sprint", durationSeconds=26.0)
    )
    assert r.time_s == 48.2 and r.pace == 96.4  # the clip's 26 s is not the swim time
    assert r.distance_per_stroke is None  # no stroke count entered: none made up
    assert r.key() == "50|Freestyle|sprint"
    bad = perf.from_video(video("bad", swimDistanceM=50, swimTimeS=-1, swimType="sprint"))
    assert bad.time_s is None and bad.pace is None  # a time that is not one is not read


def log(i, d, t, **extra):
    return perf.from_log(
        {
            "id": f"l{i}",
            "date": f"2026-11-{i:02d}",
            "distance_m": d,
            "time_s": t,
            "stroke": "Freestyle",
            "purpose": "sprint",
        }
        | extra
    )


def test_logged_swims_and_a_video_of_the_same_three_share_one_line():
    v = perf.from_video(
        video("v1", swimDistanceM=50, swimTimeS=47.0, swimType="sprint", sessionDate="2026-11-20")
    )
    out = perf.build([log(1, 50, 48.2), log(5, 50, 47.6), v])
    assert len(out["groups"]) == 1 and out["incomplete"] == []
    g = out["groups"][0]
    assert [r["source"] for r in g["records"]] == ["log", "log", "video"]
    assert [r["pace"] for r in g["records"]] == [96.4, 95.2, 94.0]
    assert g["label"] == "50 m · Freestyle · Sprint" and g["key"] == "50|Freestyle|sprint"


def test_only_distance_stroke_and_purpose_separate_groups():
    out = perf.build(
        [
            log(1, 50, 40.0, pool_length="25 m"),
            log(2, 50, 41.0, pool_length="50 m"),  # another pool: same group
            log(3, 50, 30.0),  # a much faster time: same group, only the pace differs
            log(4, 50, 50.0, purpose="endurance"),
            log(5, 400, 420.0, purpose="endurance"),
            log(6, 50, 39.5, stroke="Backstroke"),
        ]
    )
    labels = {g["label"]: len(g["records"]) for g in out["groups"]}
    assert labels == {
        "50 m · Freestyle · Sprint": 3,
        "50 m · Freestyle · Endurance": 1,
        "400 m · Freestyle · Endurance": 1,
        "50 m · Backstroke · Sprint": 1,
    }
    assert out["groups"][0]["label"] == "50 m · Freestyle · Sprint"  # most swims first
    sprint = out["groups"][0]["records"]
    assert [r["pace"] for r in sprint] == [80.0, 82.0, 60.0]


def test_a_swim_missing_an_entry_is_listed_apart_never_guessed_into_a_group():
    old_log = log(7, 50, 48.0, purpose="")  # logged before the purpose was required
    old_video = perf.from_video(video("v0", swimTimeS=48.0))  # no swim distance entered
    out = perf.build([log(1, 50, 48.2), old_log, old_video])
    assert [len(g["records"]) for g in out["groups"]] == [1]
    missing = {r["id"]: r["missing"] for r in out["incomplete"]}
    assert missing == {"l7": [perf.NO_PURPOSE], "v0": [perf.NO_DISTANCE, perf.NO_PURPOSE]}


def test_logged_swims_never_get_rhythm_and_a_videos_rhythm_is_kept():
    a = perf.from_video(video("v1", swimDistanceM=50, swimTimeS=47.0, swimType="sprint"))
    b = perf.from_video(video("v2", swimDistanceM=50, swimTimeS=46.0, swimType="sprint"))
    a.rhythm, b.rhythm = 9.1, 5.0  # filmed differently or not: both stay in the group
    out = perf.build([log(1, 50, 48.2), a, b])
    recs = out["groups"][0]["records"]
    assert [r["rhythm"] for r in recs if r["source"] == "log"] == [None]
    assert sorted(r["rhythm"] for r in recs if r["rhythm"] is not None) == [5.0, 9.1]
    assert out["groups"][0]["rhythm_left_out"] == 0


def test_the_performance_route_combines_logs_and_videos_of_the_caller_only(client, store):
    post(client, distance_m=50, time="48.20")
    post(client, OTHER, distance_m=50, time="47.00")
    store.videos["v9"] = {
        "uid": UID,
        "storagePath": f"videos/{UID}/v9.mp4",
        "status": "uploaded",
        "stroke": "Freestyle",
        "swimType": "sprint",
        "swimDistanceM": 50,
        "swimTimeS": 46.0,
        "createdAt": "2026-12-01T10:00:00+00:00",
    }
    body = client.get("/performance", headers=ME).json()
    assert body["grouping"] == "distance-stroke-purpose"
    groups = body["groups"]
    assert len(groups) == 1
    assert sorted(r["pace"] for r in groups[0]["records"]) == [92.0, 96.4]


def test_deleting_an_account_deletes_its_logged_swims(client, store):
    from aquatrack.api import account

    post(client, distance_m=50, time="48.20")
    account.delete_account(store, UID, account.CONFIRM_PHRASE, lambda uid: None)
    assert store.docs["swim_logs"] == {}


def test_swims_of_the_same_day_keep_the_order_they_were_added_in():
    base = {"date": "2026-12-02", "distance_m": 50, **SWIM}
    a = perf.from_log(
        {"id": "zzz", "time_s": 48.2, "created_at": "2026-12-02T08:00:00+00:00", **base}
    )
    b = perf.from_log(
        {"id": "aaa", "time_s": 47.6, "created_at": "2026-12-02T09:00:00+00:00", **base}
    )
    recs = perf.build([b, a])["groups"][0]["records"]
    assert [r["id"] for r in recs] == ["zzz", "aaa"]  # both kept, in the order added


# ---------- adding what an earlier upload lacks (Phase 10J) ----------


def old_upload(store, vid="v1", uid=UID, **fields):
    store.videos[vid] = {
        "uid": uid,
        "storagePath": f"videos/{uid}/{vid}.mp4",
        "status": "ready",
        "stroke": "Freestyle",
        "distance": "50 m",  # the clip's, never the swim's
        "createdAt": "2026-11-20T10:00:00+00:00",
        "latestAnalysisId": "a1",
        "job": {"state": "done"},
        **fields,
    }
    return vid


def test_a_swimmer_adds_the_missing_distance_and_purpose_and_only_those_change(
    client, store, monkeypatch
):
    called = []
    monkeypatch.setattr(jobs, "run_job", lambda *a, **k: called.append("job"))
    vid = old_upload(store)
    before = dict(store.videos[vid])
    res = client.put(
        f"/videos/{vid}/swim", json={"distance_m": "50", "purpose": "endurance"}, headers=ME
    )
    assert res.status_code == 200, res.text
    after = store.videos[vid]
    changed = {k for k in after if after.get(k) != before.get(k)}
    assert changed == {"swimDistanceM", "swimType", "swimDetailsUpdatedAt"}
    assert after["status"] == "ready" and after["uid"] == UID and after["job"] == {"state": "done"}
    assert called == [] and store.analyses == {}  # no job, nothing re-analysed
    body = client.get("/performance", headers=ME).json()
    assert [g["label"] for g in body["groups"]] == ["50 m · Freestyle · Endurance"]
    assert body["groups"][0]["records"][0]["pace"] is None  # no time entered: no pace made up


def test_adding_details_is_checked_and_the_callers_own_video_only(client, store):
    vid = old_upload(store)
    other = old_upload(store, "v2", uid="swimmer-2")
    put = lambda v, body, h=ME: client.put(f"/videos/{v}/swim", json=body, headers=h)  # noqa: E731
    assert put(vid, {"distance_m": 50}).status_code == 422  # no purpose
    assert put(vid, {"distance_m": 50, "purpose": "race"}).status_code == 422
    assert put(vid, {"purpose": "sprint"}).status_code == 422  # no distance
    assert put(vid, {"distance_m": 50, "purpose": "sprint", "status": "queued"}).status_code == 422
    assert put(vid, {"distance_m": 50, "purpose": "sprint", "uid": "swimmer-2"}).status_code == 422
    assert put(vid, {"distance_m": 50, "purpose": "sprint", "time": "5.00"}).status_code == 422
    assert put(other, {"distance_m": 50, "purpose": "sprint"}).status_code == 404
    assert put(vid, {"distance_m": 50, "purpose": "sprint"}, {}).status_code == 401
    assert "swimType" not in store.videos[vid] and "swimType" not in store.videos[other]
    ok = put(vid, {"distance_m": 50, "purpose": "sprint", "time": "48.20"})
    assert ok.status_code == 200 and store.videos[vid]["swimTimeS"] == 48.2
