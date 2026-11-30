"""Reliability safeguards added after the 2026-11-30 validation on other swimmers.

Every swimmer here is SYNTHETIC: these tests show that each safeguard does what it says on a
simulated case. They are not evidence that the measurements are accurate on real swimmers.
The same safeguards were also recalculated on the saved real poses (not in the repository):
see docs/PHASE_9M_RELIABILITY.md.
"""

import copy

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
