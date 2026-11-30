"""Reliability safeguards added after the 2026-11-30 validation on other swimmers.

Every swimmer here is SYNTHETIC: these tests show that each safeguard does what it says on a
simulated case. They are not evidence that the measurements are accurate on real swimmers.
The same safeguards were also recalculated on the saved real poses (not in the repository):
see docs/PHASE_9M_RELIABILITY.md.
"""

import copy

import numpy as np
import synthetic
from conftest import make_raw_pose
from test_advice import FakeInterpreter, analysed, answer, suggestion, swimmer
from test_biomechanics import FREESTYLE, VIDEO, side_view

from aquatrack.analysis import advice
from aquatrack.analysis.pipeline import analyze
from aquatrack.analysis.quality import out_of_picture
from aquatrack.contracts import MetricStatus, QualityGrade, Segment

POSITIONS = ("body_line_angle", "leg_line_angle", "head_height")


def analysed_raw(raw):
    result, _ = analyze(raw, "v", FREESTYLE, VIDEO)
    return result, {m.key: m for m in result.metrics}


def at_the_edge(raw, frames):
    """The swimmer's box reaches the right edge of the picture in these frames, as the
    detector reports a body that runs out of it. The joints keep their high scores, as the
    pose model's do."""
    raw.boxes[frames, 2] = raw.meta.width
    return raw


# ---------- partly outside the picture ----------


def test_a_swimmer_wholly_in_the_picture_is_not_cut_off():
    raw = make_raw_pose(xy=side_view(travel=1.0))
    assert not out_of_picture(raw).any()
    result, _ = analysed_raw(raw)
    assert result.quality.grade is QualityGrade.GOOD
    assert result.quality.tracking.cut_off_pct == 0.0


def test_frames_with_the_swimmer_at_the_pictures_edge_are_not_a_usable_pose():
    raw = make_raw_pose(xy=side_view(travel=1.0))
    n = len(raw)
    at_the_edge(raw, slice(n // 3, n))  # two thirds of the clip
    result, _ = analysed_raw(raw)
    q = result.quality
    assert q.tracking.cut_off_pct > 60 and q.valid_pose_pct < 40
    assert q.grade is QualityGrade.INSUFFICIENT  # every joint still has a score of 6
    assert "edge of the picture" in " ".join(q.grade_reasons)
    assert all(m.status is MetricStatus.UNAVAILABLE for m in result.metrics)


def test_a_few_frames_at_the_edge_lower_the_grade_without_withholding_everything():
    raw = make_raw_pose(xy=side_view(travel=1.0))
    n = len(raw)
    at_the_edge(raw, slice(0, n // 4))
    result, m = analysed_raw(raw)
    assert result.quality.grade is QualityGrade.LIMITED
    assert m["stroke_rate"].value is not None  # timing is still measured


def test_no_position_is_read_in_a_cycle_where_the_swimmer_is_at_the_edge():
    whole, before = analysed_raw(make_raw_pose(xy=side_view(travel=1.0)))
    raw = make_raw_pose(xy=side_view(travel=1.0))
    first = whole.stroke.cycles[0]
    fps = raw.meta.fps
    at_the_edge(raw, slice(int(first.start_s * fps), int(first.end_s * fps) + 1))
    _, after = analysed_raw(raw)
    for key in POSITIONS:
        assert after[key].n_cycles == before[key].n_cycles - 1, key


# ---------- few cycles ----------


def test_one_or_two_cycles_give_a_count_that_is_limited_and_says_what_it_is():
    for frames, expected in ((75, 1), (100, 2)):
        xy = synthetic.swimmer_xy(synthetic.times(frames), 1.2)
        _, m = analysed_raw(make_raw_pose(xy=xy))
        count = m["cycle_count"]
        if count.value is None:  # the clip's edges hid a pull: no count at all, also right
            continue
        assert count.value <= expected + 1
        if count.value < 3:
            assert count.status is MetricStatus.LIMITED
            assert "not a measure of the swimmer's usual rhythm" in count.reason
        assert m["rhythm_variation"].status is MetricStatus.UNAVAILABLE or count.value >= 3


def test_a_count_of_one_was_seen_in_a_short_synthetic_clip():
    # Guards the test above against passing by never seeing a small count.
    seen = set()
    for frames in range(60, 130, 5):
        xy = synthetic.swimmer_xy(synthetic.times(frames), 1.2)
        _, m = analysed_raw(make_raw_pose(xy=xy))
        if m["cycle_count"].value is not None and m["cycle_count"].value < 3:
            seen.add(m["cycle_count"].status)
    assert seen == {MetricStatus.LIMITED}


def test_enough_cycles_still_give_a_reliable_count():
    _, m = analysed_raw(make_raw_pose(xy=side_view(travel=1.0)))
    assert m["cycle_count"].value >= 3 and m["cycle_count"].status is MetricStatus.RELIABLE


# ---------- more than one person ----------


def test_a_box_that_moved_between_people_holds_every_number_at_limited(monkeypatch):
    raw = make_raw_pose(xy=side_view(travel=1.0))
    n = len(raw)
    raw.candidates[:] = 2
    from aquatrack.analysis import pipeline

    real = pipeline.process

    def two_people(r):
        processed = real(r)
        processed.pose.meta.segments = [
            Segment(start=0, end=n // 2, accepted=True),
            Segment(start=n // 2 + 1, end=n - 1, accepted=True),
        ]
        processed.clean.person_changes = (n // 2 + 1,)
        return processed

    monkeypatch.setattr(pipeline, "process", two_people)
    result, m = analysed_raw(raw)
    q = result.quality
    assert q.tracking.subject_uncertain and q.grade is QualityGrade.LIMITED
    assert "moved between people" in " ".join(q.grade_reasons)
    measured = [x for x in result.metrics if x.value is not None]
    assert measured and all(x.status is MetricStatus.LIMITED for x in measured)
    assert all("same swimmer" in x.reason for x in measured)
    # the cycle that runs across the change of person is not one swimmer's cycle
    fps = raw.meta.fps
    across = [c for c in result.stroke.cycles if c.start_s * fps < n // 2 + 1 <= c.end_s * fps]
    assert across and not any(c.trusted for c in across)


def test_one_person_followed_in_two_stretches_is_not_called_uncertain(monkeypatch):
    raw = make_raw_pose(xy=side_view(travel=1.0))
    n = len(raw)
    from aquatrack.analysis import pipeline

    real = pipeline.process

    def refound(r):
        processed = real(r)
        processed.pose.meta.segments = [
            Segment(start=0, end=n // 2, accepted=True),
            Segment(start=n // 2 + 1, end=n - 1, accepted=True),
        ]
        processed.clean.person_changes = (n // 2 + 1,)
        return processed

    monkeypatch.setattr(pipeline, "process", refound)
    result, _ = analysed_raw(raw)  # the detector never saw a second person
    assert result.quality.tracking.subject_uncertain is False


# ---------- what the advice may rest on ----------


def timing(**over):
    return suggestion(
        title="Cycle time differs", category="timing", evidence_refs=["cycle_duration"], **over
    )


def with_trusted(profile, n):
    """The same profile with only the first n cycles of the followed arm trusted."""
    profile = copy.deepcopy(profile)
    for section in (profile["motion"]["cycles"], profile["stroke_cycles"]["cycles"]):
        for k, c in enumerate(section):
            c["trusted"] = k < n
    return profile


def test_a_timing_suggestion_needs_three_reliable_cycles():
    _, profile = analysed(swimmer("alternating"))
    for n in (1, 2):
        kept = advice.check(
            answer(suggestions=[timing(cycles_supporting=2)]), with_trusted(profile, n)
        )
        assert not kept["suggestions"]
        assert "timing between cycles" in " ".join(kept["rejected"][0].reasons)
    kept = advice.check(answer(suggestions=[timing(cycles_supporting=3)]), with_trusted(profile, 3))
    assert [s.title for s in kept["suggestions"]] == ["Cycle time differs"]


def test_a_suggestion_cannot_claim_cycles_that_were_not_followed_reliably():
    _, profile = analysed(swimmer("alternating"))
    kept = advice.check(
        answer(suggestions=[suggestion(cycles_supporting=4)]), with_trusted(profile, 2)
    )
    assert not kept["suggestions"]
    assert "followed reliably" in " ".join(kept["rejected"][0].reasons)


def test_limited_evidence_and_poor_tracking_make_a_suggestion_tentative():
    _, profile = analysed(swimmer("alternating"))
    plain = advice.check(answer(), profile)["suggestions"][0]
    limited = copy.deepcopy(profile)
    for m in limited["metrics"]:
        if m["key"] == "cycle_duration":
            m["status"] = "limited"
    made = advice.check(answer(suggestions=[timing(cycles_supporting=4)]), limited)["suggestions"][
        0
    ]
    assert made.tentative and "marked limited" in " ".join(made.tentative_reasons)

    poor = copy.deepcopy(profile)
    poor["tracking_quality"]["grade"] = "limited"
    made = advice.check(answer(), poor)["suggestions"][0]
    assert made.tentative and "could not be followed cleanly" in " ".join(made.tentative_reasons)
    assert len(made.tentative_reasons) == len(plain.tentative_reasons) + 1

    mixed = copy.deepcopy(profile)
    mixed["tracking_quality"]["box_moved_between_people"] = True
    made = advice.check(answer(), mixed)["suggestions"][0]
    assert "same swimmer" in " ".join(made.tentative_reasons)


def test_the_model_is_told_why_the_tracking_was_graded_as_it_was():
    result, profile = analysed(swimmer("steady"))
    q = profile["tracking_quality"]
    assert q["grade"] == "good" and q["grade_reasons"]
    assert q["swimmer_partly_outside_picture_pct"] == 0.0
    assert q["box_moved_between_people"] is False


def test_no_model_call_is_made_when_no_cycle_is_trusted():
    result, profile = analysed(swimmer("steady"))
    fake = FakeInterpreter(answer())
    made = advice.build_advice(result, "a1", with_trusted(profile, 0), fake)
    assert fake.calls == 0 and made.source == "deterministic"


# ---------- where a change of person happens (engine 0.3.0) ----------


def with_runs(monkeypatch, raw, runs, people=True):
    """Analyse `raw` as if the tracker had split it into these runs of frames
    [(start, end, accepted)]. Frames between runs have no box and no pose; frames of a
    rejected run are someone else (the pipeline drops their pose itself)."""
    from aquatrack.analysis import pipeline

    n = len(raw)
    covered = np.zeros(n, dtype=bool)
    for start, end, _ in runs:
        covered[start : end + 1] = True
    raw.boxes[~covered] = np.nan
    raw.keypoints[~covered] = np.nan
    raw.box_source[~covered] = 0
    if people:
        for start, end, accepted in runs:
            if not accepted:
                raw.candidates[start : end + 1] = 2
    real = pipeline.process
    segments = [Segment(start=s, end=e, accepted=a) for s, e, a in runs]

    def patched(r):
        from aquatrack.analysis import processing

        monkeypatch.setattr(processing, "find_segments", lambda _: segments)
        return real(r)

    monkeypatch.setattr(pipeline, "process", patched)
    return analysed_raw(raw)


def measured_span(result, fps):
    cycles = result.stroke.cycles
    return round(min(c.start_s for c in cycles) * fps), round(max(c.end_s for c in cycles) * fps)


def baseline():
    raw = make_raw_pose(xy=side_view(travel=1.0))
    result, metrics = analysed_raw(raw)
    return result, metrics, len(raw), raw.meta.fps


def test_people_followed_before_the_swimmer_arrives_do_not_touch_the_measurements(monkeypatch):
    # Case A: someone on the deck, an empty picture for 2 s, then the swimmer.
    plain, before, n, fps = baseline()
    raw = make_raw_pose(xy=side_view(travel=1.0))
    result, m = with_runs(monkeypatch, raw, [(0, 9, False), (12, 20, False), (71, n - 1, True)])
    tr = result.quality.tracking
    assert tr.subject_uncertain  # the clip as a whole still records it
    assert tr.identity_breaks == 2 and tr.person_changes_in_cycles == 0
    assert tr.person_changes_near_swim == 0
    assert result.quality.grade is QualityGrade.GOOD
    assert tr.swim_valid_pose_pct > 95 and result.quality.valid_pose_pct < 80
    assert "away from the swim" in " ".join(result.quality.grade_reasons)
    assert m["stroke_rate"].status is MetricStatus.RELIABLE
    assert not any("same swimmer" in x.reason for x in result.metrics)


def test_people_followed_after_the_swimmer_leaves_do_not_touch_the_measurements(monkeypatch):
    plain, _, n, fps = baseline()
    raw = make_raw_pose(xy=side_view(travel=1.0))
    end = n - 70
    result, m = with_runs(monkeypatch, raw, [(0, end, True), (n - 12, n - 1, False)])
    tr = result.quality.tracking
    assert tr.person_changes_in_cycles == 0 and tr.person_changes_near_swim == 0
    assert result.quality.grade is QualityGrade.GOOD
    assert m["stroke_rate"].status is MetricStatus.RELIABLE


def test_a_change_of_person_right_at_the_end_of_the_swim_limits_the_grade_only(monkeypatch):
    # The swimmer's run ends and another person's begins at once, after the last cycle:
    # tracking cannot be called good, but no measured cycle is touched.
    plain, _, n, fps = baseline()
    ends = sorted(round(c.end_s * fps) for c in plain.stroke.cycles)
    last = ends[len(ends) // 2]  # the swim is cut short here, a few frames after a cycle ends
    assert last + 30 < n
    raw = make_raw_pose(xy=side_view(travel=1.0))
    result, m = with_runs(monkeypatch, raw, [(0, last + 2, True), (last + 3, last + 30, False)])
    tr = result.quality.tracking
    assert tr.person_changes_near_swim == 1 and tr.person_changes_in_cycles == 0
    assert result.quality.grade is QualityGrade.LIMITED
    assert "none of them inside the stroke cycles" in " ".join(result.quality.grade_reasons)
    assert m["stroke_rate"].status is MetricStatus.RELIABLE
    assert not any("same swimmer" in x.reason for x in result.metrics)


def test_a_change_of_person_inside_a_cycle_cannot_be_ignored(monkeypatch):
    # Case B: the box goes to someone else in the middle of the swim and comes back.
    plain, _, n, fps = baseline()
    first, last = measured_span(plain, fps)
    mid = (first + last) // 2
    raw = make_raw_pose(xy=side_view(travel=1.0))
    result, m = with_runs(
        monkeypatch, raw, [(0, mid, True), (mid + 1, mid + 4, False), (mid + 5, n - 1, True)]
    )
    tr = result.quality.tracking
    assert tr.person_changes_in_cycles == 2
    assert result.quality.grade is QualityGrade.LIMITED
    measured = [x for x in result.metrics if x.value is not None]
    assert measured and all(x.status is MetricStatus.LIMITED for x in measured)
    assert all("same swimmer" in x.reason for x in measured)
    across = [c for c in result.stroke.cycles if c.start_s * fps < mid + 1 <= c.end_s * fps]
    assert not any(c.trusted for c in across)


def test_two_accepted_runs_between_cycles_still_leave_the_subject_uncertain(monkeypatch):
    # Case C: both runs were kept as the swimmer, but nothing shows they are one person.
    plain, _, n, fps = baseline()
    first, last = measured_span(plain, fps)
    mid = (first + last) // 2
    raw = make_raw_pose(xy=side_view(travel=1.0))
    raw.candidates[:] = 2
    result, _ = with_runs(monkeypatch, raw, [(0, mid, True), (mid + 1, n - 1, True)])
    assert result.quality.tracking.person_changes_in_cycles == 1
    measured = [x for x in result.metrics if x.value is not None]
    assert measured and all(x.status is MetricStatus.LIMITED for x in measured)


def test_pose_failures_while_the_swimmer_is_detected_count_against_the_swim_window():
    # The window comes from the detector's boxes, so it cannot leave out its own failures.
    raw = make_raw_pose(xy=side_view(travel=1.0))
    n = len(raw)
    raw.keypoints[n // 4 :] = np.nan  # found by the detector, no pose
    result, _ = analysed_raw(raw)
    assert result.quality.tracking.swim_valid_pose_pct < 40
    assert result.quality.grade is QualityGrade.INSUFFICIENT


def test_the_advice_profile_says_where_the_changes_of_person_were(monkeypatch):
    from aquatrack.analysis import motion_profile
    from aquatrack.analysis.metrics.cycles import analyze_strokes
    from aquatrack.analysis.processing import process

    plain, _, n, fps = baseline()
    raw = make_raw_pose(xy=side_view(travel=1.0))
    result, _ = with_runs(monkeypatch, raw, [(0, 9, False), (12, 20, False), (71, n - 1, True)])
    clean = process(raw).clean
    profile = motion_profile.build(clean, analyze_strokes(clean), result)
    q = profile["tracking_quality"]
    assert q["changes_of_person_followed"] == {
        "inside_measured_cycles": 0,
        "during_or_right_next_to_the_swim": 0,
        "in_whole_clip": 2,
    }
    assert q["box_moved_between_people"] is False
    assert q["usable_pose_pct_of_swim"] > q["usable_pose_pct_of_whole_clip"]
    kept = advice.check(answer(suggestions=[]), profile)
    assert kept["rejected"] == []
