"""Phase 10G: swims logged without a video, the swim entered with a video, pace, distance per
stroke and the groups that may share a progress line. Hand-made records; nothing here is a
real swimmer's data."""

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
    ],
)
def test_a_logged_swim_is_checked(body):
    with pytest.raises(perf.PerformanceError):
        perf.clean_log(body, today=date(2026, 12, 2))


def test_the_swimmers_local_day_may_be_one_ahead_of_the_servers():
    # 04:30 on Dec 3 in Seoul is still Dec 2 in UTC
    assert (
        perf.clean_log(
            {"distance_m": 50, "time": "48.20", "date": "2026-12-03"}, today=date(2026, 12, 2)
        )["date"]
        == "2026-12-03"
    )
    with pytest.raises(perf.PerformanceError):
        perf.clean_log(
            {"distance_m": 50, "time": "48.20", "date": "2026-12-04"}, today=date(2026, 12, 2)
        )


def test_optional_details_are_left_out_when_not_given():
    out = perf.clean_log({"distance_m": "50", "time": "48.20"}, today=date(2026, 12, 2))
    assert out == {
        "date": "2026-12-02",
        "distance_m": 50.0,
        "time_s": 48.2,
        "pace_s_per_100m": 96.4,
        "stroke": "",
        "purpose": "",
        "pool_length": "",
        "stroke_count": None,
        "notes": "",
    }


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


def test_logging_a_swim_saves_one_document_and_starts_nothing(client, store, monkeypatch):
    called = []
    monkeypatch.setattr(jobs, "run_job", lambda *a, **k: called.append("job"))
    res = client.post("/swims", json={"distance_m": 50, "time": "48.20"}, headers=ME)
    assert res.status_code == 201, res.text
    doc = res.json()
    assert doc["pace_s_per_100m"] == 96.4 and doc["kind"] == "swim_log" and doc["uid"] == UID
    assert called == [] and store.videos == {} and store.files == {}
    assert store.analyses == {} and store.advice == {} and store.frames == {}
    assert list(store.docs["swim_logs"]) == [doc["id"]]
    # read back, as after a refresh
    assert client.get(f"/swims/{doc['id']}", headers=ME).json()["time_s"] == 48.2


def test_a_logged_swim_is_its_owners_only(client):
    doc = client.post("/swims", json={"distance_m": 100, "time": "1:45.00"}, headers=ME).json()
    assert client.get(f"/swims/{doc['id']}", headers=OTHER).status_code == 404
    assert (
        client.put(
            f"/swims/{doc['id']}", json={"distance_m": 100, "time": "1:40"}, headers=OTHER
        ).status_code
        == 404
    )
    assert client.delete(f"/swims/{doc['id']}", headers=OTHER).status_code == 404
    assert client.get(f"/swims/{doc['id']}", headers={}).status_code == 401


def test_the_list_holds_the_callers_swims_only(client):
    client.post("/swims", json={"distance_m": 50, "time": "48.20"}, headers=ME)
    client.post("/swims", json={"distance_m": 50, "time": "47.00"}, headers=OTHER)
    mine = client.get("/swims", headers=ME).json()["swims"]
    assert [s["time_s"] for s in mine] == [48.2]
    assert client.get("/swims", headers={}).status_code == 401


def test_a_logged_swim_can_be_edited_and_deleted(client, store):
    doc = client.post("/swims", json={"distance_m": 100, "time": "1:45.00"}, headers=ME).json()
    edited = client.put(
        f"/swims/{doc['id']}",
        json={"distance_m": 100, "time": "1:40.00", "stroke_count": 80},
        headers=ME,
    ).json()
    assert edited["pace_s_per_100m"] == 100.0 and edited["stroke_count"] == 80
    assert edited["created_at"] == doc["created_at"]
    assert (
        client.put(
            f"/swims/{doc['id']}", json={"distance_m": 100, "time": "x"}, headers=ME
        ).status_code
        == 422
    )
    assert client.delete(f"/swims/{doc['id']}", headers=ME).json() == {"deleted": True}
    assert store.docs["swim_logs"] == {}


def test_an_invalid_swim_is_refused_with_a_plain_reason(client):
    res = client.post("/swims", json={"distance_m": 50, "time": "5.00"}, headers=ME)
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


def test_a_video_has_a_swim_only_when_distance_and_time_were_entered_with_it():
    assert perf.from_video(video("old", timeSeconds=30.0, durationSeconds=26.0)) is None
    r = perf.from_video(video("new", swimDistanceM=50, swimTimeS=48.2, durationSeconds=26.0))
    assert r.time_s == 48.2 and r.pace == 96.4  # the clip's 26 s is not the swim time
    assert r.distance_per_stroke is None  # no stroke count entered: none made up
    assert perf.from_video(video("bad", swimDistanceM=50, swimTimeS=-1)) is None


def log(i, d, t, **extra):
    return perf.from_log(
        {
            "id": f"l{i}",
            "date": f"2026-11-{i:02d}",
            "distance_m": d,
            "time_s": t,
            "stroke": "Freestyle",
        }
        | extra
    )


def test_compatible_logged_swims_and_a_video_share_one_pace_line():
    v = perf.from_video(video("v1", swimDistanceM=50, swimTimeS=47.0, sessionDate="2026-11-20"))
    out = perf.build([log(1, 50, 48.2), log(5, 50, 47.6), v])
    assert len(out["groups"]) == 1
    g = out["groups"][0]
    assert [r["source"] for r in g["records"]] == ["log", "log", "video"]
    assert [r["pace"] for r in g["records"]] == [96.4, 95.2, 94.0]
    assert g["label"] == "50 m · Freestyle"  # no pool named by any of them


def test_sprint_endurance_distances_and_pools_never_share_a_line():
    out = perf.build(
        [
            log(1, 50, 40.0, purpose="sprint", pool_length="25 m"),
            log(2, 50, 50.0, purpose="endurance"),
            log(3, 400, 420.0, purpose="endurance"),
            log(4, 50, 41.0, purpose="sprint", pool_length="50 m"),
            log(5, 50, 39.5, purpose="sprint", pool_length="25 m"),
            log(6, 50, 39.8, purpose="sprint"),  # no pool given, and two pools named: alone
        ]
    )
    labels = {g["label"]: len(g["records"]) for g in out["groups"]}
    assert labels == {
        "50 m · Freestyle · Sprint · 25 m pool": 2,
        "50 m · Freestyle · Sprint · 50 m pool": 1,
        "50 m · Freestyle · Sprint": 1,
        "50 m · Freestyle · Endurance": 1,
        "400 m · Freestyle · Endurance": 1,
    }
    assert out["groups"][0]["label"] == "50 m · Freestyle · Sprint · 25 m pool"  # most swims


def test_a_swim_with_no_pool_given_joins_the_one_pool_the_others_name():
    v = perf.from_video(video("v1", swimDistanceM=50, swimTimeS=47.0, poolLength="25 m"))
    out = perf.build([log(1, 50, 48.2), v])
    assert [(g["label"], len(g["records"])) for g in out["groups"]] == [
        ("50 m · Freestyle · 25 m pool", 2)
    ]


def test_logged_swims_never_get_rhythm_and_rhythm_keeps_to_one_technique_series():
    a = perf.from_video(video("v1", swimDistanceM=50, swimTimeS=47.0))
    b = perf.from_video(video("v2", swimDistanceM=50, swimTimeS=46.0))
    c = perf.from_video(video("v3", swimDistanceM=50, swimTimeS=46.5))
    a.rhythm, a.rhythm_series = 9.1, "series-1"
    b.rhythm, b.rhythm_series = 8.0, "series-1"
    c.rhythm, c.rhythm_series = 5.0, "series-2"  # filmed differently: not on the same line
    out = perf.build([log(1, 50, 48.2), a, b, c])
    recs = out["groups"][0]["records"]
    assert [r["rhythm"] for r in recs if r["source"] == "log"] == [None]
    assert sorted(r["rhythm"] for r in recs if r["rhythm"] is not None) == [8.0, 9.1]
    assert out["groups"][0]["rhythm_left_out"] == 1


def test_the_performance_route_combines_logs_and_videos_of_the_caller_only(client, store):
    client.post(
        "/swims", json={"distance_m": 50, "time": "48.20", "stroke": "Freestyle"}, headers=ME
    )
    client.post(
        "/swims", json={"distance_m": 50, "time": "47.00", "stroke": "Freestyle"}, headers=OTHER
    )
    store.videos["v9"] = {
        "uid": UID,
        "storagePath": f"videos/{UID}/v9.mp4",
        "status": "uploaded",
        "stroke": "Freestyle",
        "swimDistanceM": 50,
        "swimTimeS": 46.0,
        "createdAt": "2026-12-01T10:00:00+00:00",
    }
    groups = client.get("/performance", headers=ME).json()["groups"]
    assert len(groups) == 1
    assert sorted(r["pace"] for r in groups[0]["records"]) == [92.0, 96.4]


def test_deleting_an_account_deletes_its_logged_swims(client, store):
    from aquatrack.api import account

    client.post("/swims", json={"distance_m": 50, "time": "48.20"}, headers=ME)
    account.delete_account(store, UID, account.CONFIRM_PHRASE, lambda uid: None)
    assert store.docs["swim_logs"] == {}


def test_swims_of_the_same_day_keep_the_order_they_were_added_in():
    a = perf.from_log(
        {
            "id": "zzz",
            "date": "2026-12-02",
            "distance_m": 50,
            "time_s": 48.2,
            "created_at": "2026-12-02T08:00:00+00:00",
        }
    )
    b = perf.from_log(
        {
            "id": "aaa",
            "date": "2026-12-02",
            "distance_m": 50,
            "time_s": 47.6,
            "created_at": "2026-12-02T09:00:00+00:00",
        }
    )
    recs = perf.build([b, a])["groups"][0]["records"]
    assert [r["id"] for r in recs] == ["zzz", "aaa"]  # both kept, in the order added
