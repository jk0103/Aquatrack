"""The measured comparison behind a suggestion, and its link to the frames.

The profiles here are HAND-MADE to give known values, and the swimmer in the frame tests is
SYNTHETIC. These tests show that the numbers on the coaching card, in the captions and in
the frames are the same numbers for the same cycles. They say nothing about whether a
difference between cycles is a real feature of anyone's stroke.
"""

import copy

from test_advice import FakeInterpreter, analysed, answer, suggestion, swimmer
from test_advice_frames import idea
from test_advice_frames import swim as swim  # noqa: F401  (a fixture)

from aquatrack.analysis import advice, advice_evidence, advice_frames
from aquatrack.contracts import AdviceComparison, AdviceComparisonValue


def profile(values, trusted=None, fps=60.0, arm="left"):
    """A motion profile with these reach-to-catch times, one per cycle."""
    trusted = trusted or [True] * len(values)
    rows = []
    for n, (v, ok) in enumerate(zip(values, trusted, strict=True), 1):
        reach = 10.0 * n
        rows.append(
            {
                "cycle": n,
                "start_s": reach - 1,
                "end_s": reach + 1,
                "trusted": ok,
                "events_of_closing_pull": {
                    "reach_s": reach,
                    "catch_begins_s": None if v is None else round(reach + v, 2),
                },
            }
        )
    return {
        "motion": {
            "arm_followed": arm,
            "cycles": rows,
            "cycle_to_cycle": {"front_phase_s": {"per_cycle": list(values)}},
            "uncertainty": {
                "timing_resolution_s": round(1 / fps, 3),
                "angle_noise_deg_typical_and_90th_percentile": [2.4, 7],
                "point_noise_trunk_lengths": 0.05,
            },
        }
    }


# The shape found on the real pool clip (2026-11-30): four trusted cycles, one of them much
# longer, with two untrusted cycles right after it.
POOL = ([0.33, 0.38, 0.83, 0.65, 0.3, 0.47], [True, True, True, False, False, True])


def test_one_cycle_that_differs_is_named_with_the_typical_value_of_the_others():
    c = advice_evidence.compare("front_phase_s", profile(*POOL))
    assert [(v.cycle, v.value, v.flagged) for v in c.values] == [
        (1, 0.33, False),
        (2, 0.38, False),
        (3, 0.83, True),
        (6, 0.47, False),
    ]  # the untrusted cycles 4 and 5 are not evidence
    assert (c.typical, c.flagged_cycle, c.flagged_value, c.difference) == (0.38, 3, 0.83, 0.45)
    assert c.kind == "elapsed" and c.unit == "s" and c.arm == "left"
    assert c.summary == (
        "In 3 of the 4 measured stroke cycles the left arm took 0.33 s to 0.47 s from full "
        "reach to the start of the catch. In cycle 3 it took 0.83 s: 0.45 s longer than the "
        "typical 0.38 s."
    )
    # the video times of the two moments are kept apart from the elapsed value
    flagged = c.values[2]
    assert (flagged.start_s, flagged.end_s) == (30.0, 30.83)


def test_a_value_next_to_a_mistracked_cycle_carries_the_reason_to_doubt_it():
    c = advice_evidence.compare("front_phase_s", profile(*POOL))
    assert len(c.caveats) == 2
    assert "right after this one was not followed clearly" in c.caveats[0]
    assert "pose model's estimate" in c.caveats[1]
    clean = advice_evidence.compare("front_phase_s", profile([0.33, 0.38, 0.83, 0.47, 0.4, 0.36]))
    assert clean.flagged_cycle == 3
    assert clean.caveats == [advice_evidence.FRONT_CAVEAT]  # only what is true of every reach


def test_nothing_is_flagged_when_no_cycle_differs_more_than_the_others_do():
    c = advice_evidence.compare("front_phase_s", profile([0.31, 0.38, 0.45, 0.52]))
    assert c.flagged_cycle is None and c.difference is None and c.caveats == []
    assert "No single cycle stands out" in c.summary and c.typical == 0.42


def test_a_difference_of_a_few_video_frames_is_not_a_difference():
    # 25 fps: one frame is 0.04 s, so 0.10 s is under three frames.
    c = advice_evidence.compare("front_phase_s", profile([0.30, 0.30, 0.40, 0.30], fps=25.0))
    assert c.flagged_cycle is None
    c = advice_evidence.compare("front_phase_s", profile([0.30, 0.30, 0.50, 0.30], fps=25.0))
    assert c.flagged_cycle == 3


def test_too_few_measured_cycles_give_no_comparison_and_two_give_no_outlier():
    assert advice_evidence.compare("front_phase_s", profile([0.3, 0.8], [True, False])) is None
    assert advice_evidence.compare("front_phase_s", profile([0.3, None, None])) is None
    two = advice_evidence.compare("front_phase_s", profile([0.3, 0.8]))
    assert two.flagged_cycle is None and len(two.values) == 2
    assert advice_evidence.compare("not_a_feature", profile(*POOL)) is None


def test_the_value_compared_is_the_first_one_cited_that_has_a_series():
    f = advice_evidence.feature_of
    assert f(["motion.cycle_to_cycle.front_phase_s", "cycle_duration"]) == "front_phase_s"
    assert f(["motion.cycles", "cycle_duration"]) == "cycle_duration_s"
    assert f(["stroke_cycles.cycles", "motion.timing_note"]) == ""


def test_the_interpreter_is_given_the_same_numbers_the_card_will_show():
    _, built = analysed(swimmer("alternating"))
    given = built["motion"]["comparisons_over_trusted_cycles"]
    assert "cycle_duration_s" in given
    for feature, entry in given.items():
        c = advice_evidence.compare(feature, built)
        assert entry["typical"] == c.typical
        assert entry["cycle_that_stands_out"] == c.flagged_cycle
        assert entry["difference_from_typical"] == c.difference
    allowed = advice._numbers(built)
    assert all(e["typical"] in allowed for e in given.values())


def test_a_kept_suggestion_carries_its_comparison_and_doubt_makes_it_tentative():
    _, built = analysed(swimmer("alternating"))
    kept = advice.check(answer(), built)["suggestions"][0]
    assert kept.comparison is not None
    assert kept.comparison.feature == "elbow_angle_at_mid_pull_deg"  # what it cites
    assert kept.comparison.kind == "angle"

    doubted = copy.deepcopy(built)
    c = advice_evidence.compare("cycle_duration_s", doubted)
    rows = doubted["motion"]["cycles"]
    values = doubted["motion"]["cycle_to_cycle"]["cycle_duration_s"]["per_cycle"]
    values[1] = round(values[1] + 1.0, 2)  # one cycle much longer ...
    rows[2]["trusted"] = False  # ... right before a cycle that was not followed
    for stored in doubted["stroke_cycles"]["cycles"][:0]:
        stored["trusted"] = True
    made = advice.check(
        answer(
            suggestions=[
                suggestion(
                    title="One cycle took longer",
                    category="timing",
                    evidence_refs=["motion.cycle_to_cycle.cycle_duration_s"],
                )
            ]
        ),
        doubted,
    )["suggestions"]
    assert c is not None and made
    assert made[0].comparison.flagged_cycle == 2
    assert made[0].tentative
    assert any("is uncertain" in r for r in made[0].tentative_reasons)


# ---------- the frames show the cycles the comparison names ----------


def compared(swim, flagged, typical_of):  # noqa: F811
    values = {
        c.number: c.values["front_phase_s"]
        for c in swim["cycles"]
        if c.trusted and c.values.get("front_phase_s") is not None
    }
    return AdviceComparison(
        feature="front_phase_s",
        label="Reach to catch",
        unit="s",
        kind="elapsed",
        values=[
            AdviceComparisonValue(cycle=n, value=v, flagged=n == flagged) for n, v in values.items()
        ],
        typical=values[typical_of],
        flagged_cycle=flagged,
        flagged_value=values[flagged],
        difference=round(values[flagged] - values[typical_of], 2),
    ), values


def test_frames_show_the_flagged_cycle_in_full_and_the_cycle_nearest_typical(swim):  # noqa: F811
    numbers = sorted(
        c.number for c in swim["cycles"] if c.trusted and c.values.get("front_phase_s") is not None
    )
    flagged, other = numbers[1], numbers[-1]
    comparison, values = compared(swim, flagged, other)
    out = advice_frames.frames_for(
        idea(comparison=comparison), swim["view"], swim["cycles"], swim["side"]
    )
    assert out.frames, out.empty_reason
    in_flagged = [f for f in out.frames if f.cycle_index == flagged]
    assert [f.role for f in in_flagged] == ["start", "end"]
    shown = {f.cycle_index for f in out.frames} - {flagged}
    assert len(shown) == 1
    # the comparison frame is a cycle whose value is the typical one (the first such cycle)
    other = shown.pop()
    assert values[other] == comparison.typical
    start, end = in_flagged
    # the start of an interval states no value; the end states the cycle's own, in words
    # that cannot be read as a video time
    assert start.measure == "" and not start.stands_out
    assert end.measure == f"{values[flagged]:.2f} s after reach" and end.stands_out
    assert f"than the typical {values[other]:.2f} s" in end.caption
    typical_frame = next(f for f in out.frames if f.cycle_index == other)
    assert typical_frame.measure == f"{values[other]:.2f} s after reach"
    assert not typical_frame.stands_out and "(typical" in typical_frame.caption
    assert f"Cycle {flagged}, the one that stands out" in out.shows
    assert f"Cycle {other}, close to the typical value" in out.shows


def test_without_a_comparison_frames_are_chosen_as_before_and_still_name_their_value(swim):  # noqa: F811
    out = advice_frames.frames_for(idea(), swim["view"], swim["cycles"], swim["side"])
    assert out.frames
    ends = [f for f in out.frames if f.role == "end"]
    assert ends and all(f.measure.endswith("s after reach") for f in ends)
    assert not any(f.stands_out for f in out.frames)


def test_a_comparison_of_another_value_does_not_relabel_the_frames(swim):  # noqa: F811
    comparison, _ = compared(swim, 2, 3)
    comparison.feature = "cycle_duration_s"
    out = advice_frames.frames_for(
        idea(comparison=comparison), swim["view"], swim["cycles"], swim["side"]
    )
    assert out.frames and not any(f.stands_out for f in out.frames)


# ---------- observations: shown whether or not anything is suggested ----------


def test_a_clear_difference_becomes_one_observation_that_recommends_nothing():
    found = advice_evidence.noted(profile(*POOL))
    assert len(found) == 1
    n = found[0]
    assert n.id == "n1"
    assert n.title == "One left-arm reach-to-catch time was measured longer than the others"
    assert n.comparison.flagged_cycle == 3 and n.comparison.difference == 0.45
    # a possibility, the doubt, and no instruction of any kind
    assert n.could_mean.startswith("It could mean the arm stayed extended longer")
    assert "not confirmed that you moved differently" in n.could_mean
    assert n.conclusion == advice_evidence.NO_CHANGE
    text = " ".join([n.title, n.could_mean, n.conclusion, n.comparison.summary]).lower()
    for word in ("incorrect", "fault", "pause", "propulsion", "must", "should", "problem"):
        assert word not in text, word


def test_without_a_reason_to_doubt_it_one_cycle_is_still_only_one_cycle():
    n = advice_evidence.noted(profile([0.33, 0.38, 0.83, 0.47, 0.4, 0.36]))[0]
    assert n.comparison.caveats == [advice_evidence.FRONT_CAVEAT]
    assert "not confirmed" in n.could_mean  # the glide in front is never verified
    steady = dict(profile([2.4, 2.5, 3.6, 2.45]))
    steady["motion"]["cycle_to_cycle"] = {
        "cycle_duration_s": steady["motion"]["cycle_to_cycle"]["front_phase_s"]
    }
    n = advice_evidence.noted(steady)[0]
    assert n.title == "One stroke cycle time was measured longer than the others"  # no arm
    assert n.comparison.caveats == [] and "One cycle does not show a habit." in n.could_mean


def test_nothing_is_noted_for_a_small_difference_or_a_steady_swimmer():
    # flagged by the comparison, but only one and a half times the others' own spread
    weak = profile([0.30, 0.40, 0.50, 0.70])
    assert advice_evidence.compare("front_phase_s", weak).flagged_cycle == 4
    assert advice_evidence.noted(weak) == []
    assert advice_evidence.noted(profile([0.31, 0.38, 0.45, 0.52])) == []
    assert advice_evidence.noted(profile([0.3, 0.8], [True, False])) == []  # too little measured
    _, built = analysed(swimmer("steady"))
    assert advice_evidence.noted(built) == []  # a synthetic steady swimmer: nothing to show


def test_a_difference_a_suggestion_already_shows_is_not_noted_again():
    assert advice_evidence.noted(profile(*POOL), {"front_phase_s"}) == []


def pool_like(built):
    """A real profile with the reach-to-catch times of the pool clip put in."""
    out = copy.deepcopy(built)
    rows = out["motion"]["cycles"]
    values = [0.33, 0.38, 0.83, 0.65, 0.3, 0.47][: len(rows)]
    trust = [True, True, True, False, False, True][: len(rows)]
    for row, ok in zip(rows, trust, strict=True):
        row["trusted"] = ok
    out["motion"]["cycle_to_cycle"]["front_phase_s"] = {"per_cycle": values}
    return out


def test_the_observation_is_stored_when_the_model_suggests_nothing_and_with_no_model():
    result, built = analysed(swimmer("alternating"))
    doubted = pool_like(built)
    none = advice.build_advice(result, "a1", doubted, FakeInterpreter(answer(suggestions=[])))
    assert none.source == "ai" and none.suggestions == []
    assert [n.id for n in none.noted] == ["n1"]
    assert none.noted[0].comparison.feature == "front_phase_s"
    off = advice.build_advice(result, "a1", doubted, None)
    assert off.source == "deterministic" and [n.id for n in off.noted] == ["n1"]
    # a suggestion about the same value shows it itself
    same = advice.build_advice(
        result,
        "a1",
        doubted,
        FakeInterpreter(
            answer(
                suggestions=[
                    suggestion(
                        title="One left catch began later",
                        category="arm_path",
                        evidence_refs=["motion.cycle_to_cycle.front_phase_s"],
                    )
                ]
            )
        ),
    )
    assert same.suggestions and same.suggestions[0].comparison.feature == "front_phase_s"
    assert all(n.comparison.feature != "front_phase_s" for n in same.noted)


def test_an_observation_gets_frames_of_its_own_without_any_suggestion(swim):  # noqa: F811
    numbers = sorted(
        c.number for c in swim["cycles"] if c.trusted and c.values.get("front_phase_s") is not None
    )
    comparison, values = compared(swim, numbers[1], numbers[-1])
    from aquatrack.contracts import Advice, AdviceNoted

    doc = Advice(
        video_id="vid1",
        analysis_id="a1",
        source="ai",
        noted=[AdviceNoted(id="n1", title="One reach-to-catch time", comparison=comparison)],
    )
    chosen = advice_frames.select(
        doc, swim["result"], swim["view"], swim["strokes"], swim["motion"]
    )
    assert [g.suggestion_id for g in chosen.suggestions] == ["n1"]
    group = chosen.suggestions[0]
    assert group.frames and all(f.item_id == "n1" for f in group.frames)
    flagged = [f for f in group.frames if f.cycle_index == numbers[1]]
    assert [f.role for f in flagged] == ["start", "end"] and flagged[1].stands_out
    assert flagged[1].measure == f"{values[numbers[1]]:.2f} s after reach"
    assert "the one that stands out" in group.shows
