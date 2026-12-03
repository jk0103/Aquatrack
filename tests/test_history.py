"""Comparing sessions, progress series, checkpoint follow-up and deletion.

Every 'session' here is a synthetic fixture built from the synthetic swimmer, with values
edited to known differences. They test the software's logic. They are not a swimmer's
progress and say nothing about whether anyone improved."""

import pytest
from test_interpretation import EVEN, UNEVEN, metric, result

from aquatrack.analysis.comparison import Session, build_progress, compare, follow_up
from aquatrack.analysis.feedback import build_feedback
from aquatrack.analysis.interpretation import SwimmerContext, interpret
from aquatrack.api import jobs
from aquatrack.api.jobs import JobRequestError, request_analysis, run_job
from aquatrack.contracts import MetricStatus, QualityGrade

UID, OTHER = "swimmer-1", "swimmer-2"


def session(
    vid="s", day=1, times=EVEN, edit=None, swim=(50, "sprint"), **session_fields
) -> Session:
    """A synthetic session in the group of its swim distance, stroke and purpose (Phase 10J:
    the entries of its video record; `swim=(None, "")` for an upload without them)."""
    from aquatrack import performance as perf

    r = result(times, **session_fields)
    for key, value in (edit or {}).items():
        metric(r, key).value = value
    distance, purpose = swim
    stroke = r.session.stroke
    key = perf.group_key(distance, stroke, purpose)
    return Session(
        vid,
        r,
        f"a-{vid}",
        f"2026-10-{day:02d}T10:00:00+00:00",
        synthetic=True,
        swim_type=purpose,
        group=key or "",
        group_label=perf.group_name(distance, stroke, purpose) if key else "",
        missing=perf.missing(distance, stroke, purpose),
        swim_distance_m=distance,
    )


def states(c) -> dict[str, str]:
    return {m.metric_key: m.state for m in c.metrics}


# ---------- comparison ----------


def test_compatible_sessions_are_compared_metric_by_metric_in_neutral_words():
    before = session("a", 1)
    leg = metric(before.result, "leg_line_angle").value
    now = session(
        "b",
        8,
        edit={
            "leg_line_angle": leg + 9.0,
            "head_height": metric(before.result, "head_height").value + 0.02,
        },
    )
    c = compare(now, before)
    assert c.comparable and c.session_reasons == [] and c.comparison_version == "1.0"
    s = states(c)
    assert s["leg_line_angle"] == "increased" and s["head_height"] == "no_clear_change"
    assert s["stroke_rate"] == "no_clear_change" and s["pull_depth"] == "not_comparable"
    m = next(x for x in c.metrics if x.metric_key == "leg_line_angle")
    assert (m.previous, m.current, m.change) == (leg, leg + 9.0, 9.0) and m.threshold >= 4.0
    assert m.relative_pct is None and m.previous_status == m.current_status == "reliable"
    assert any("not whether it is better" in text for text in m.limitations)
    assert next(x for x in c.metrics if x.metric_key == "stroke_rate").relative_pct == 0.0
    text = c.model_dump_json().lower()
    assert not any(word in text for word in ('"improved"', '"worse"', '"better"', "deteriorat"))
    assert (c.previous.video_id, c.current.video_id, c.previous.analysis_id) == ("a", "b", "a-a")


def test_a_decrease_is_reported_as_a_decrease_not_as_progress():
    before = session("a", 1)
    now = session(
        "b", 8, edit={"leg_line_angle": metric(before.result, "leg_line_angle").value - 9.0}
    )
    assert states(compare(now, before))["leg_line_angle"] == "decreased"


@pytest.mark.parametrize(
    ("fields", "expect"),
    [
        ({"stroke": "Backstroke"}, "Different stroke"),
        ({"camera": "Overhead"}, "Different filming angle"),
        ({"distance": "200 m"}, "Different distance"),
    ],
)
def test_sessions_that_differ_as_a_whole_are_not_compared_and_say_exactly_why(fields, expect):
    c = compare(session("b", 8), session("a", 1, **fields))
    assert not c.comparable and any(expect in r for r in c.session_reasons)
    assert set(states(c).values()) == {"not_comparable"}
    assert all(m.change is None and m.reasons == c.session_reasons for m in c.metrics)
    assert "cannot be compared" in c.summary


def test_different_effort_is_not_compared_even_with_the_same_labels():
    easy = session("a", 1, [2.4, 2.5, 2.5, 2.6, 2.5, 2.5, 2.4])
    sprint = session("b", 8, [1.1, 1.1, 1.15, 1.1, 1.05, 1.1, 1.1])
    c = compare(sprint, easy)
    assert not c.comparable and "A different effort" in c.session_reasons[0]


def test_one_metric_can_be_comparable_while_another_is_not():
    before, now = session("a", 1), session("b", 8)
    now.result.coverage.view.status = "changing"  # body position off, timing still fine
    metric(now.result, "rhythm_variation").status = MetricStatus.LIMITED
    metric(now.result, "rhythm_variation").reason = "Only 3 stroke cycles."
    c = compare(now, before)
    s = states(c)
    assert c.comparable and s["stroke_rate"] == "no_clear_change"
    assert (
        s["leg_line_angle"] == "not_comparable" and s["rhythm_variation"] == "insufficient_evidence"
    )
    leg = next(m for m in c.metrics if m.metric_key == "leg_line_angle")
    assert "camera view changed" in leg.reasons[0]
    rhythm = next(m for m in c.metrics if m.metric_key == "rhythm_variation")
    assert "Limited in the later swim" in rhythm.reasons[0]


def test_metric_definitions_that_changed_between_versions_are_not_compared():
    before, now = session("a", 1), session("b", 8)
    before.result.schema_version = "1.1"
    s = states(compare(now, before))
    assert s["stroke_rate"] == "no_clear_change"  # defined the same way since 1.1
    assert s["leg_line_angle"] == "not_comparable"  # redefined in 1.2: no silent conversion
    leg = next(m for m in compare(now, before).metrics if m.metric_key == "leg_line_angle")
    assert "defined differently before analysis version 1.2" in leg.reasons[0]

    old = session("c", 1)
    old.result.schema_version, old.result.metrics, old.result.coverage = "1.0", [], None
    c = compare(now, old)
    assert not c.comparable and "before technique measurements existed" in c.session_reasons[0]


def test_differences_inside_measurement_noise_are_no_clear_change():
    before = session("a", 1)
    now = session(
        "b",
        8,
        edit={
            "leg_line_angle": metric(before.result, "leg_line_angle").value + 3.0,
            "cycle_duration": metric(before.result, "cycle_duration").value + 0.05,
        },
    )
    s = states(compare(now, before))
    assert s["leg_line_angle"] == "no_clear_change" and s["cycle_duration"] == "no_clear_change"


# ---------- progress ----------


def test_no_videos_and_one_video_are_a_baseline_with_nothing_invented():
    empty = build_progress([], 0)
    assert empty.baseline and empty.series == [] and empty.note == "No analysed videos yet."
    one = build_progress([session("a", 1)], 1)
    assert one.baseline and len(one.series) == 1 and "One swim so far" in one.note
    assert one.series[0].label == "50 m · Freestyle · Sprint"
    assert all(len(m.points) <= 1 and m.overall is None for m in one.series[0].metrics)


def test_a_group_is_distance_stroke_and_purpose_and_the_stroke_rate_never_splits_it():
    a = session("a", 1)
    leg = metric(a.result, "leg_line_angle").value
    sessions = [
        a,
        session("fast", 5, [0.8, 0.8, 0.84, 0.8, 0.76, 0.8, 0.8]),  # 75/min against 50/min
        session("b", 8, edit={"leg_line_angle": leg + 5.0}),
        session("c", 15, edit={"leg_line_angle": leg + 10.0}),
        session("back", 17, stroke="Backstroke"),
        session("long", 18, swim=(400, "sprint")),
        session("easy", 19, swim=(50, "endurance")),
    ]
    p = build_progress(sessions, 7)
    groups = {s.label: [x.video_id for x in s.sessions] for s in p.series}
    assert groups == {
        "50 m · Freestyle · Sprint": ["a", "fast", "b", "c"],
        "50 m · Backstroke · Sprint": ["back"],
        "400 m · Freestyle · Sprint": ["long"],
        "50 m · Freestyle · Endurance": ["easy"],
    }
    main = p.series[0]
    assert main.key == "50|Freestyle|sprint" and main.distance == "50 m"
    leg_metric = next(m for m in main.metrics if m.metric_key == "leg_line_angle")
    assert [pt.video_id for pt in leg_metric.points] == ["a", "fast", "b", "c"]  # oldest first
    assert leg_metric.overall.state == "increased" and leg_metric.overall.change == 10.0
    rate = next(m for m in main.metrics if m.metric_key == "stroke_rate")
    assert len(rate.points) == 4 and rate.overall is not None  # 50 then 75/min: still one line
    # Backstroke's measurements are only limited (checked on freestyle only): reference points,
    # never a line
    back = p.series[1]
    assert all(m.points == [] and m.overall is None for m in back.metrics)
    assert any(m.reference_points for m in back.metrics)


def test_stroke_rate_24_30_40_stays_one_group_with_the_same_name():
    rates = {"r24": 2.5, "r30": 2.0, "r40": 1.5}  # seconds per cycle: 24, 30, 40 cycles/min
    sessions = [session(v, d + 1, [t] * 7) for d, (v, t) in enumerate(rates.items())]
    p = build_progress(sessions, 3)
    assert [s.label for s in p.series] == ["50 m · Freestyle · Sprint"]
    assert [x.video_id for x in p.series[0].sessions] == ["r24", "r30", "r40"]
    rate = next(m for m in p.series[0].metrics if m.metric_key == "stroke_rate")
    assert [round(pt.value) for pt in rate.points] == [24, 30, 40]


def test_unreliable_or_distorted_values_are_reference_points_not_the_line():
    a, b, c = session("a", 1), session("b", 8), session("c", 15)
    b.result.coverage.view.status = "changing"
    metric(c.result, "leg_line_angle").status = MetricStatus.LIMITED
    metric(c.result, "leg_line_angle").reason = "Few cycles were side-on."
    weak = session("weak", 20)
    weak.result.quality.grade = QualityGrade.INSUFFICIENT
    nan = session("nan", 21)
    metric(nan.result, "leg_line_angle").value = float("nan")
    p = build_progress([a, b, c, weak, nan, session("d", 22)], 6)
    assert len(p.series) == 1 and p.not_in_any_series == []  # every swim stays in its group
    assert [x.video_id for x in p.series[0].sessions] == ["a", "b", "c", "weak", "nan", "d"]
    leg = next(m for m in p.series[0].metrics if m.metric_key == "leg_line_angle")
    assert [pt.video_id for pt in leg.points] == ["a", "d"]
    ref = {pt.video_id: pt for pt in leg.reference_points}
    assert set(ref) == {"b", "c"} and all(pt.status == "limited" for pt in ref.values())
    assert (
        "camera view changed" in ref["b"].reason and ref["c"].reason == "Few cycles were side-on."
    )
    rate = next(m for m in p.series[0].metrics if m.metric_key == "stroke_rate")
    # timing is unaffected by the view; a swimmer who could not be followed adds nothing
    assert [pt.video_id for pt in rate.points] == ["a", "b", "c", "nan", "d"]


def test_another_filming_angle_keeps_the_group_but_picture_values_are_not_joined():
    a, b = session("a", 1), session("b", 8, camera="Above water")
    p = build_progress([a, b], 2)
    assert len(p.series) == 1 and p.series[0].camera == ""
    leg = next(m for m in p.series[0].metrics if m.metric_key == "leg_line_angle")
    segments = [pt.segment for pt in leg.points + leg.reference_points]
    assert len(set(segments)) == 2  # two angles: shown, never joined
    assert leg.overall is None and any("different angles" in n for n in leg.notes)
    rate = next(m for m in p.series[0].metrics if m.metric_key == "stroke_rate")
    # above water the analysis itself only gives a limited stroke rate: reference, not line
    assert [pt.video_id for pt in rate.points] == ["a"] and rate.overall is None
    assert [pt.video_id for pt in rate.reference_points] == ["b"]


def test_a_swim_missing_its_distance_or_purpose_is_listed_with_why_never_grouped():
    p = build_progress(
        [
            session("a", 1),
            session("old", 2, swim=(None, "sprint")),
            session("np", 3, swim=(50, "")),
        ],
        3,
    )
    assert [[x.video_id for x in s.sessions] for s in p.series] == [["a"]]
    assert [x.video_id for x in p.not_in_any_series] == ["old", "np"]
    assert p.not_included_reasons == {
        "old": ["Swim distance not recorded"],
        "np": ["Purpose not specified"],
    }


def test_repeated_limitations_are_reported_as_filming_issues_not_technique():
    sessions = [session(v, d) for v, d in (("a", 1), ("b", 8), ("c", 15))]
    for s in sessions[:2]:
        s.result.coverage.view.status = "changing"
    p = build_progress(sessions, 3)
    assert (
        len(p.repeated_limitations) == 1
        and "camera view changed during 2 of your 3" in p.repeated_limitations[0]
    )
    assert "Filming" in p.repeated_limitations[0]


# ---------- recurrence strengthens a supported issue, and nothing else ----------


def test_a_pattern_that_recurs_in_compatible_swims_can_become_a_priority_without_a_goal():
    alone = interpret(result(UNEVEN), "v")
    assert len(alone.issue_candidates) == 1 and alone.priorities == []
    again = interpret(
        result(UNEVEN),
        "v",
        history=[jobs.PriorSession("e1", result(UNEVEN)), jobs.PriorSession("e2", result(UNEVEN))],
    )
    issue = again.issue_candidates[0]
    assert (
        issue.recurrences == 2
        and "found in 2 of your earlier comparable swims" in issue.description
    )
    assert [p.finding_id for p in again.priorities] == ["issue.timing.uneven_rhythm"]
    seen = next(f for f in again.priorities[0].factors if f.name == "Seen across swims")
    assert seen.points == 2 and again.rules_version.endswith("-2")
    assert "Worth a look" in issue.description  # still not called a fault


def test_values_that_stay_the_same_across_swims_never_become_an_issue():
    r = result(EVEN)
    metric(r, "body_line_angle").value = 30.0  # the same unusual value every time
    history = [jobs.PriorSession(f"e{k}", r.model_copy(deep=True)) for k in range(3)]
    i = interpret(
        r.model_copy(deep=True),
        "v",
        context=SwimmerContext(goals=["body_alignment"]),
        history=history,
    )
    assert i.issue_candidates == [] and i.priorities == []
    steady = next(f for f in i.observations if f.id == "obs.history.body_line_angle")
    assert "steady across your last 4 comparable swims" in steady.title


# ---------- checkpoints followed up ----------


def stored_checkpoints(s: Session) -> list[dict]:
    return [
        c.model_dump()
        for c in build_feedback(interpret(s.result, s.video_id, s.analysis_id), "i").checkpoints
    ]


def test_checkpoints_record_their_baseline_and_origin():
    a = session("a", 1)
    cps = stored_checkpoints(a)
    repeat = next(c for c in cps if c["id"] == "cp.repeat_same_conditions")
    assert (
        repeat["source_video_id"] == "a"
        and repeat["source_analysis_id"] == "a-a"
        and repeat["created_at"]
    )
    assert "baseline" in repeat["reason"]
    assert {b["metric_key"] for b in repeat["baseline"]} >= {"cycle_duration", "leg_line_angle"}
    leg = next(b for b in repeat["baseline"] if b["metric_key"] == "leg_line_angle")
    assert leg["value"] == metric(a.result, "leg_line_angle").value


def test_a_later_compatible_video_answers_the_checkpoint_in_neutral_states():
    a = session("a", 1)
    cps = stored_checkpoints(a)
    same = follow_up(cps, a, session("b", 8))
    assert (
        next(f for f in same if f.checkpoint_id == "cp.repeat_same_conditions").state
        == "no_clear_measurable_change"
    )
    moved = follow_up(
        cps,
        a,
        session("c", 9, edit={"leg_line_angle": metric(a.result, "leg_line_angle").value + 9.0}),
    )
    f = next(x for x in moved if x.checkpoint_id == "cp.repeat_same_conditions")
    assert f.state == "measurable_change_observed" and f.source_video_id == "a"
    assert (
        "not that it is better or worse" in f.explanation and "improv" not in f.explanation.lower()
    )
    assert any(m.metric_key == "leg_line_angle" and m.state == "increased" for m in f.metrics)


def test_an_unsuitable_later_video_cannot_evaluate_the_checkpoint_and_says_why():
    a = session("a", 1)
    cps = stored_checkpoints(a)
    other = follow_up(cps, a, session("b", 8, stroke="Backstroke"))
    f = next(x for x in other if x.checkpoint_id == "cp.repeat_same_conditions")
    assert f.state == "cannot_evaluate" and "Different stroke" in f.explanation

    short = session("s", 1)
    for key in ("cycle_duration", "stroke_rate", "rhythm_variation"):
        metric(short.result, key).n_cycles = 3
    cps = stored_checkpoints(short)
    assert any(c["id"] == "cp.longer_clip" for c in cps)
    still_short = follow_up(cps, short, short)
    assert (
        next(x for x in still_short if x.checkpoint_id == "cp.longer_clip").state
        == "cannot_evaluate"
    )
    long_enough = follow_up(cps, short, session("l", 8))
    assert (
        next(x for x in long_enough if x.checkpoint_id == "cp.longer_clip").state
        == "comparable_measurement_available"
    )


# ---------- store-level: history, follow-ups, deletion ----------


@pytest.fixture
def two_videos(store, source):
    """The same synthetic clip analysed as two uploads a week apart (a labelled fixture)."""
    request_analysis(store, "vid1", UID)
    run_job(store, source, "vid1")
    store.videos["vid1"]["createdAt"] = "2026-11-01T10:00:00+00:00"
    store.videos["vid2"] = {
        k: v
        for k, v in store.videos["vid1"].items()
        if k
        in (
            "uid",
            "storagePath",
            "contentType",
            "sizeBytes",
            "stroke",
            "camera",
            "distance",
            "poolLength",
            "swimDistanceM",
            "swimTimeS",
            "swimType",
        )
    }
    store.videos["vid2"] |= {"status": "uploaded", "createdAt": "2026-11-08T10:00:00+00:00"}
    request_analysis(store, "vid2", UID)
    run_job(store, source, "vid2")
    return store


@pytest.fixture
def store(swim_video):
    from aquatrack.api.store import MemoryStore

    s = MemoryStore()
    path = f"videos/{UID}/vid1.mp4"
    s.files[path] = swim_video.read_bytes()
    s.videos["vid1"] = {
        "uid": UID,
        "storagePath": path,
        "status": "uploaded",
        "contentType": "video/mp4",
        "sizeBytes": len(s.files[path]),
        "stroke": "Freestyle",
        "camera": "Underwater",
        "distance": "50 m",
        "poolLength": "25 m",
        "swimDistanceM": 50,
        "swimTimeS": 48.2,
        "swimType": "sprint",
        "createdAt": "2026-11-01T10:00:00+00:00",
    }
    return s


@pytest.fixture
def source(tmp_path, swim_video):
    from conftest import make_raw_pose

    from aquatrack.analysis.pose.sources import PrecomputedPoseSource
    from aquatrack.analysis.video import video_identity

    src = PrecomputedPoseSource(tmp_path / "poses")
    src.directory.mkdir()
    make_raw_pose(swim_video).save(src.path_for(video_identity(swim_video).sha256))
    return src


def test_the_second_video_follows_up_the_firsts_checkpoints_and_history_is_kept(two_videos):
    store = two_videos
    first = store.feedback[("vid1", store.videos["vid1"]["latestFeedbackId"])]
    second = store.feedback[("vid2", store.videos["vid2"]["latestFeedbackId"])]
    assert first["followups"] == [] and first["checkpoints"]  # the first one is untouched
    ups = second["followups"]
    assert ups and all(u["source_video_id"] == "vid1" for u in ups)
    assert {u["state"] for u in ups} <= {
        "no_clear_measurable_change",
        "comparable_measurement_available",
        "cannot_evaluate",
        "measurable_change_observed",
    }
    repeat = next(u for u in ups if u["checkpoint_id"] == "cp.repeat_same_conditions")
    assert repeat["state"] == "no_clear_measurable_change"  # the very same clip
    interp = store.interpretations[("vid2", store.videos["vid2"]["latestInterpretationId"])]
    assert interp["baseline"] is False and interp["sessions"][0]["video_id"] == "vid1"


def test_compare_and_progress_use_only_the_callers_own_videos(two_videos):
    store = two_videos
    c = jobs.compare_videos(store, UID, "vid2", "vid1")
    assert (c["previous"]["video_id"], c["current"]["video_id"]) == ("vid1", "vid2") and c[
        "comparable"
    ]
    assert (
        jobs.compare_videos(store, UID, "vid1", "vid2")["previous"]["video_id"] == "vid1"
    )  # order by date
    for bad in (("vid1", "vid1"), ("vid1", "nope")):
        with pytest.raises(JobRequestError) as e:
            jobs.compare_videos(store, UID, *bad)
        assert e.value.status_code == 404
    with pytest.raises(JobRequestError) as e:
        jobs.compare_videos(store, OTHER, "vid1", "vid2")
    assert e.value.status_code == 404
    mine = jobs.progress_for(store, UID)
    assert mine["progress"]["analyzed"] == 2 and not mine["progress"]["baseline"]
    assert [h["video_id"] for h in mine["history"]] == ["vid1", "vid2"] and mine[
        "latest_video_id"
    ] == "vid2"
    assert mine["open_checkpoints"] and mine["followups"]
    theirs = jobs.progress_for(store, OTHER)
    assert (
        theirs["progress"]["analyzed"] == 0
        and theirs["history"] == []
        and theirs["open_checkpoints"] == []
    )
    assert "storage" not in str(mine).lower() and "videos/" not in str(mine)


def test_deleting_a_video_removes_everything_stored_for_it_and_nothing_else(two_videos):
    store = two_videos
    kept = {k: dict(v) for k, v in store.feedback.items() if k[0] == "vid1"}
    assert any(p.startswith(f"analysis/{UID}/vid2/") for p in store.files)
    out = jobs.delete_video(store, "vid2", UID)
    assert out == {"deleted": True, "already_deleted": False}
    assert "vid2" not in store.videos
    for table in (store.analyses, store.interpretations, store.feedback):
        assert not any(k[0] == "vid2" for k in table)
    assert not any("/vid2/" in p for p in store.files)
    # The other video is untouched, file and all (both uploads share one file path here,
    # so check the records and artifacts).
    assert (
        "vid1" in store.videos
        and {k: v for k, v in store.feedback.items() if k[0] == "vid1"} == kept
    )
    assert any(p.startswith(f"analysis/{UID}/vid1/") for p in store.files)
    assert jobs.delete_video(store, "vid2", UID) == {
        "deleted": True,
        "already_deleted": True,
    }  # idempotent
    after = jobs.progress_for(store, UID)
    assert [h["video_id"] for h in after["history"]] == ["vid1"] and after["progress"]["baseline"]


def test_nobody_can_delete_someone_elses_video(two_videos):
    store = two_videos
    with pytest.raises(JobRequestError) as e:
        jobs.delete_video(store, "vid1", OTHER)
    assert e.value.status_code == 404 and e.value.detail == "Video not found."
    assert store.videos["vid1"]["status"] == "ready" and any(k[0] == "vid1" for k in store.analyses)


@pytest.mark.parametrize("step", ["artifacts", "video_file", "documents", "record"])
def test_a_deletion_that_fails_part_way_can_be_finished_by_asking_again(two_videos, step):
    store = two_videos
    store.fail_delete_at = step
    with pytest.raises(JobRequestError) as e:
        jobs.delete_video(store, "vid2", UID)
    assert e.value.status_code == 503 and "videos/" not in e.value.detail  # no paths leak
    assert store.videos["vid2"]["status"] == "deleting"  # still findable, and locked
    with pytest.raises(JobRequestError) as locked:
        request_analysis(store, "vid2", UID, rerun=True)
    assert locked.value.status_code == 409 and "being deleted" in locked.value.detail
    store.fail_delete_at = None
    assert jobs.delete_video(store, "vid2", UID) == {"deleted": True, "already_deleted": False}
    assert "vid2" not in store.videos and not any(k[0] == "vid2" for k in store.analyses)


def test_an_analysis_that_finishes_after_deletion_started_stores_nothing(
    store, source, monkeypatch
):
    request_analysis(store, "vid1", UID)
    real = jobs.analyze

    def analyze_then_user_deletes(*args, **kwargs):
        out = real(*args, **kwargs)
        store.videos["vid1"]["status"] = "deleting"  # the delete request lands mid-analysis
        return out

    monkeypatch.setattr(jobs, "analyze", analyze_then_user_deletes)
    run_job(store, source, "vid1")
    assert store.analyses == {} and store.interpretations == {} and store.feedback == {}
    assert not any(p.startswith("analysis/") for p in store.files)
    assert store.videos["vid1"]["status"] == "deleting"  # not flipped back to ready
    jobs.delete_video(store, "vid1", UID)
    store.update_video("vid1", {"status": "ready"})  # a late write must not bring it back
    assert "vid1" not in store.videos


# ---------- the kind of swim (Phase 10F) ----------


def kinded(vid: str, day: int, kind: str) -> Session:
    return session(vid, day, swim=(50, kind))


def test_a_sprint_and_an_endurance_swim_never_share_a_progress_line():
    p = build_progress(
        [kinded("a", 1, "sprint"), kinded("b", 2, "endurance"), kinded("c", 3, "sprint")], 3
    )
    lines = {tuple(x.video_id for x in s.sessions): s.swim_type for s in p.series}
    assert lines == {("a", "c"): "sprint", ("b",): "endurance"}
    c = compare(kinded("b", 2, "endurance"), kinded("a", 1, "sprint"))
    assert not c.comparable
    assert any("different kind of swim" in r for r in c.session_reasons)


def test_a_swim_without_a_purpose_is_never_put_in_a_group():
    # earlier records have no purpose: the compare page still compares them on its own rules
    assert compare(kinded("b", 2, ""), kinded("a", 1, "")).comparable
    p = build_progress(
        [kinded("a", 1, ""), kinded("b", 2, "sprint"), kinded("c", 3, "endurance")], 3
    )
    assert sorted(s.swim_type for s in p.series) == ["endurance", "sprint"]
    assert [x.video_id for x in p.not_in_any_series] == ["a"]
    assert p.not_included_reasons["a"] == ["Purpose not specified"]


def test_the_kind_is_read_from_the_upload_and_anything_else_is_not_given():
    from aquatrack.api.store import swim_type

    assert [swim_type(v) for v in ("sprint", "endurance", "technique")] == [
        "sprint",
        "endurance",
        "technique",
    ]
    assert swim_type("race") == "" and swim_type(None) == "" and swim_type(3) == ""


# ---------- the compare page: two swims of one Progress group (Phase 10K) ----------


def test_same_group_swims_are_compared_whatever_their_stroke_rate():
    from aquatrack.analysis.comparison import compare_in_group

    slow, fast = session("a", 1, [2.5] * 7), session("b", 8, [1.5] * 7)  # 24 and 40 per minute
    c = compare_in_group(fast, slow)
    assert c.group_state == "same" and c.session_reasons == [] and c.comparable
    assert c.group_label == "50 m · Freestyle · Sprint"
    s = states(c)
    assert s["stroke_rate"] == "increased" and s["leg_line_angle"] == "no_clear_change"
    assert s["pull_depth"] == "not_comparable"  # arm measurements stay context only
    # the old whole-session comparison would have refused this pair
    assert not compare(fast, slow).comparable


def test_a_limited_value_and_another_angle_block_only_their_own_measurement():
    from aquatrack.analysis.comparison import compare_in_group

    before, now = session("a", 1), session("b", 8, camera="Above water")
    c = compare_in_group(now, before)
    by = {m.metric_key: m for m in c.metrics}
    assert c.group_state == "same" and c.session_reasons == []
    assert by["leg_line_angle"].state == "not_comparable"
    assert "Different filming angles" in by["leg_line_angle"].reasons[0]
    assert by["leg_line_angle"].previous is not None and by["leg_line_angle"].change is None
    # above water the stroke rate is only limited: its two values are shown, no change
    rate = by["stroke_rate"]
    assert rate.state == "insufficient_evidence" and rate.change is None
    assert rate.previous is not None and rate.current is not None


def test_a_redefined_measurement_is_not_compared_and_the_rest_still_are():
    from aquatrack.analysis.comparison import compare_in_group

    before, now = session("a", 1), session("b", 8)
    before.result.schema_version = "1.1"
    s = states(compare_in_group(now, before))
    assert s["stroke_rate"] == "no_clear_change" and s["leg_line_angle"] == "not_comparable"


def test_different_groups_and_missing_details_compare_nothing_and_say_why():
    from aquatrack.analysis.comparison import compare_in_group

    c = compare_in_group(session("b", 8, swim=(100, "endurance")), session("a", 1))
    assert c.group_state == "different" and not c.comparable
    assert c.group_differences == [
        "Swim distance: 50 m then, 100 m now.",
        "Purpose: Sprint then, Endurance now.",
    ]
    assert all(
        m.change is None and m.previous is not None
        for m in c.metrics
        if m.metric_key == "stroke_rate"
    )
    gap = compare_in_group(session("b", 8, swim=(50, "")), session("a", 1))
    assert gap.group_state == "incomplete" and "purpose not specified" in gap.session_reasons[0]


def test_compare_and_progress_agree_on_the_same_pair():
    from aquatrack.analysis.comparison import compare_in_group

    a = session("a", 1)
    leg = metric(a.result, "leg_line_angle").value
    b = session("b", 8, [1.5] * 7, edit={"leg_line_angle": leg + 10.0})
    progress = build_progress([a, b], 2).series[0]
    c = compare_in_group(b, a)
    for m in progress.metrics:
        if m.overall is not None:
            mine = next(x for x in c.metrics if x.metric_key == m.metric_key)
            assert (mine.state, mine.change) == (m.overall.state, m.overall.change)


def test_the_compare_route_orders_by_time_and_checks_the_owner(two_videos):
    store = two_videos
    one = jobs.compare_videos(store, UID, "vid2", "vid1")
    two = jobs.compare_videos(store, UID, "vid1", "vid2")
    assert one == two and one["previous"]["video_id"] == "vid1"
    assert (
        one["group_state"] == "same"
        and one["previous"]["group_label"] == "50 m · Freestyle · Sprint"
    )
    store.videos["vid2"]["swimType"] = "endurance"  # the record's latest entry decides
    assert jobs.compare_videos(store, UID, "vid1", "vid2")["group_state"] == "different"
    for bad in (("vid1", "vid1"), ("vid1", "nope")):
        with pytest.raises(JobRequestError):
            jobs.compare_videos(store, UID, *bad)
    with pytest.raises(JobRequestError):
        jobs.compare_videos(store, OTHER, "vid1", "vid2")
