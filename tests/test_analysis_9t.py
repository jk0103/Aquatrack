"""Analysis 9T: four technique domains, any number of findings, frames per finding.

The swimmers are SYNTHETIC and the per-cycle values that make something stand out are PUT IN
BY HAND (tests/analysis_9t_examples.py); the model answers are FAKE. These tests show that
the structure holds: every measurement in its domain, findings kept apart and deduplicated,
each with its own frames, earlier documents still readable. They are not evidence that any
difference between cycles means anything for a real swimmer.
"""

import copy
import json
import os
from pathlib import Path

import pytest
from analysis_9t_examples import OUT, base, build, one_differs, put, put_feature
from test_advice import FakeInterpreter, answer, suggestion

from aquatrack.analysis import advice, advice_evidence, advice_frames, domains
from aquatrack.analysis import problem_frames as pf
from aquatrack.contracts import (
    ADVICE_FRAMES_VERSION,
    ADVICE_VERSION,
    ANALYSIS_SCHEMA_VERSION,
    Advice,
    AdviceFrames,
    AnalysisResult,
    MetricStatus,
)

TWELVE = {
    "body_position": ["body_line_angle", "head_height"],
    "arm_technique": [
        "pull_depth",
        "elbow_angle_min",
        "catch_forearm_angle",
        "pull_path_variation",
    ],
    "kick_leg_position": ["leg_line_angle"],
    "stroke_rhythm": [
        "stroke_rate",
        "cycle_duration",
        "cycle_count",
        "rhythm_variation",
        "cycle_time_change",
    ],
}


@pytest.fixture(scope="module")
def swim():
    result, profile, view, strokes = base()
    return {"result": result, "profile": profile, "view": view, "strokes": strokes}


def cycles_of_arm(profile) -> int:
    arm = profile["stroke_cycles"]["counted_arm"]
    return sum(c["arm"] == arm for c in profile["stroke_cycles"]["cycles"])


def differing(swim, **which):
    """The profile with one cycle made to differ in each named measurement."""
    out = copy.deepcopy(swim["profile"])
    n = cycles_of_arm(out)
    if which.get("body"):
        put(out, "body_line_angle", one_differs(n, [4.0, 4.5, 5.0, 4.2], at=4, value=24.0))
    if which.get("legs"):
        put(out, "leg_line_angle", one_differs(n, [-9.0, -10.0, -9.5, -10.5], at=3, value=-25.0))
    if which.get("head"):
        put(out, "head_height", one_differs(n, [-0.03, -0.02], at=2, value=0.4))
    if which.get("rhythm"):
        put(out, "cycle_duration", one_differs(n, [1.2, 1.21, 1.19], at=1, value=1.9))
    if which.get("arm"):
        put_feature(out, "front_phase_s", [0.33, 0.38, 0.83, 0.36, 0.4, 0.35])
    return out


# ---------- the four domains and the twelve measurements ----------


def test_every_measurement_belongs_to_exactly_one_of_the_four_domains():
    assert [d for d, _ in domains.DOMAINS] == list(TWELVE)
    assert {d: [k for k, v in domains.METRIC_DOMAIN.items() if v == d] for d in TWELVE} == TWELVE
    assert len(domains.METRIC_DOMAIN) == 12


def test_a_result_reports_all_four_domains_with_their_measurements(swim):
    result = swim["result"]
    assert result.schema_version == ANALYSIS_SCHEMA_VERSION == "1.4"
    assert [d.id for d in result.domains] == list(TWELVE)
    by_key = {m.key: m for m in result.metrics}
    assert set(by_key) == set(domains.METRIC_DOMAIN)
    for d in result.domains:
        assert d.metric_keys == TWELVE[d.id] and d.label == domains.DOMAIN_LABELS[d.id]
        mine = [by_key[k] for k in d.metric_keys]
        assert all(m.domain == d.id for m in mine)
        assert d.reliable == sum(m.status is MetricStatus.RELIABLE for m in mine)
        assert d.limited == sum(m.status is MetricStatus.LIMITED for m in mine)
        assert d.unavailable == sum(m.status is MetricStatus.UNAVAILABLE for m in mine)
        assert d.reliable + d.limited + d.unavailable == len(d.metric_keys)
    # every measurement has what a page needs to show it, also when it has no value
    for m in result.metrics:
        assert m.label and m.unit and m.description and m.status and m.domain
        assert m.value is not None or m.reason


def test_a_domain_with_nothing_measured_is_still_there_and_says_so():
    doc = build()["06_unavailable_measurements"]["analysis"]
    assert [d["id"] for d in doc["domains"]] == list(TWELVE)
    assert all(d["status"] == "unavailable" for d in doc["domains"])
    assert all(d["unavailable"] == len(d["metric_keys"]) for d in doc["domains"])
    assert all("could be made" in d["note"] for d in doc["domains"])
    assert all(m["status"] == "unavailable" and m["reason"] for m in doc["metrics"])


def test_the_domain_of_a_finding_comes_from_what_it_cites():
    assert domains.domain_of_refs(["body_line_angle"]) == "body_position"
    assert domains.domain_of_refs(["motion.cycle_to_cycle.front_phase_s"]) == "arm_technique"
    assert domains.domain_of_refs(["metrics.leg_line_angle.value"]) == "kick_leg_position"
    assert domains.domain_of_refs(["stroke_cycles.cycles"], "timing") == "stroke_rhythm"
    assert domains.domain_of_refs(["motion.timing_note"], "other") == ""


# ---------- observations: as many as stand out, one per measurement ----------


def test_measurements_are_compared_cycle_by_cycle_with_their_reliability(swim):
    profile = differing(swim, legs=True)
    c = advice_evidence.compare_metric("leg_line_angle", profile)
    assert c.metric_key == "leg_line_angle" and c.domain == "kick_leg_position"
    assert c.status == "reliable" and c.kind == "angle" and c.unit == "°"
    assert (c.flagged_cycle, c.flagged_value) == (4, -25.0)
    assert "-25.0°" in c.summary and "less than the typical" in c.summary
    # a limited measurement carries that as a reason to doubt the value
    put(profile, "leg_line_angle", [v.value for v in c.values], status="limited")
    limited = advice_evidence.compare_metric("leg_line_angle", profile)
    assert limited.status == "limited"
    assert any("marked limited in this clip" in x for x in limited.caveats)
    # an unavailable one, or one with no value per cycle, is not compared at all
    next(m for m in profile["metrics"] if m["key"] == "leg_line_angle")["status"] = "unavailable"
    assert advice_evidence.compare_metric("leg_line_angle", profile) is None
    assert advice_evidence.compare_metric("rhythm_variation", profile) is None


def test_several_observations_in_different_domains_strongest_first(swim):
    profile = differing(swim, body=True, legs=True, arm=True, rhythm=True)
    found = advice_evidence.noted(profile)
    assert {n.domain for n in found} == set(TWELVE)  # one in each of the four domains
    assert [n.id for n in found] == [f"n{k}" for k in range(1, len(found) + 1)]
    strengths = [advice_evidence._strength(n.comparison, profile) for n in found]
    assert strengths == sorted(strengths, reverse=True)
    assert all(s >= advice_evidence.NOTED_MIN_RATIO for s in strengths)
    by_domain = {n.domain: n for n in found}
    assert by_domain["body_position"].metric_key == "body_line_angle"
    assert by_domain["kick_leg_position"].metric_key == "leg_line_angle"
    assert by_domain["stroke_rhythm"].metric_key == "cycle_duration"
    assert by_domain["arm_technique"].metric_key == ""  # a timing no measurement covers
    for n in found:
        assert n.conclusion == advice_evidence.NO_CHANGE
        text = " ".join([n.title, n.could_mean, n.comparison.summary]).lower()
        assert not any(w in text for w in ("incorrect", "fault", "must", "should", "problem"))


def test_two_values_of_one_movement_are_one_observation_and_the_measurement_speaks(swim):
    profile = differing(swim, rhythm=True)
    # the per-cycle feature of the same movement differs too: still one observation
    put_feature(profile, "cycle_duration_s", [1.2, 1.9, 1.19, 1.21, 1.2, 1.2])
    found = advice_evidence.noted(profile)
    assert [(n.metric_key, n.domain) for n in found] == [("cycle_duration", "stroke_rhythm")]
    # a rougher value of a measured movement is not used when the measurement is unavailable
    gone = copy.deepcopy(swim["profile"])
    put_feature(gone, "head_ahead_of_shoulder", [0.3, 0.3, 0.9, 0.3, 0.31, 0.3])
    next(m for m in gone["metrics"] if m["key"] == "head_height")["status"] = "unavailable"
    assert advice_evidence.noted(gone) == []


def test_a_steady_swimmer_and_missing_measurements_give_no_observation(swim):
    assert advice_evidence.noted(swim["profile"]) == []
    empty = copy.deepcopy(swim["profile"])
    for m in empty["metrics"]:
        m["status"], m["per_cycle"] = "unavailable", []
    empty["motion"]["cycle_to_cycle"] = {}
    assert advice_evidence.noted(empty) == []


# ---------- recommendations: as many as pass, each on its own ----------


def many_suggestions():
    return [
        suggestion(title="Body line", category="body_alignment", evidence_refs=["body_line_angle"]),
        suggestion(title="Legs", category="legs", evidence_refs=["leg_line_angle"]),
        suggestion(title="Head", category="head", evidence_refs=["head_height"]),
        suggestion(title="Rhythm", category="timing", evidence_refs=["cycle_duration"]),
        suggestion(
            title="Reach to catch",
            category="arm_path",
            evidence_refs=["motion.cycle_to_cycle.front_phase_s"],
        ),
    ]


def test_more_than_three_recommendations_are_kept_when_each_is_supported(swim):
    profile = differing(swim, body=True, legs=True, head=True, rhythm=True, arm=True)
    made = advice.build_advice(
        swim["result"], "a1", profile, FakeInterpreter(answer(suggestions=many_suggestions()))
    )
    kept = {s.title: s for s in made.suggestions}
    assert set(kept) >= {"Body line", "Head", "Rhythm", "Reach to catch"}
    assert len(made.suggestions) > 3  # no fixed number of findings
    assert kept["Body line"].domain == "body_position"
    assert kept["Head"].domain == "body_position"
    assert kept["Rhythm"].domain == "stroke_rhythm"
    assert kept["Reach to catch"].domain == "arm_technique"
    assert kept["Body line"].metric_keys == ["body_line_angle"]
    assert kept["Body line"].metric_status == {"body_line_angle": "reliable"}
    assert kept["Body line"].comparison.metric_key == "body_line_angle"
    # what a suggestion shows is not shown again as an observation
    shown = {advice_evidence.family_of(s.comparison.feature) for s in made.suggestions}
    assert not shown & {advice_evidence.family_of(n.comparison.feature) for n in made.noted}
    # one list, recommendations first, in order
    assert [f.order for f in made.findings] == list(range(1, len(made.findings) + 1))
    kinds = [f.kind for f in made.findings]
    assert kinds == sorted(kinds, key=lambda k: k != "recommendation")
    assert [f.id for f in made.findings] == [s.id for s in made.suggestions] + [
        n.id for n in made.noted
    ]


def test_an_unsupported_or_repeated_recommendation_is_dropped_alone(swim):
    profile = differing(swim, body=True, legs=True, arm=True)
    next(m for m in profile["metrics"] if m["key"] == "pull_depth")["status"] = "unavailable"
    reply = answer(
        suggestions=[
            suggestion(
                title="Body line", category="body_alignment", evidence_refs=["body_line_angle"]
            ),
            suggestion(title="Invented", category="arm_path", evidence_refs=["pull_depth"]),
            suggestion(
                title="Body line again",
                category="body_alignment",
                evidence_refs=["body_line_angle"],
            ),
            suggestion(
                title="Promise",
                category="timing",
                evidence_refs=["cycle_duration"],
                why_it_may_matter="This will make you faster.",
            ),
            suggestion(title="Legs", category="legs", evidence_refs=["leg_line_angle"]),
        ]
    )
    made = advice.build_advice(swim["result"], "a1", profile, FakeInterpreter(reply))
    assert [s.title for s in made.suggestions if s.evidence_basis == "measured"] == ["Body line"]
    reasons = {r.title: " ".join(r.reasons) for r in made.rejected}
    assert "was not measured" in reasons["Invented"]
    assert "same measurement as suggestion 1" in reasons["Body line again"]
    assert "promises" in reasons["Promise"]
    # the arm difference nobody suggested is still an observation
    assert "arm_technique" in {n.domain for n in made.noted}


# ---------- references into the comparisons by cycle (advice 1.6) ----------
#
# The prompt sends the model to `measurement_comparisons_by_cycle` for the values by cycle.
# On the first real answer (2026-12-01) such paths were refused as "not in the data" and a
# suggestion was lost. They stand for the metric key now, and only when they exist.

BY_CYCLE = "measurement_comparisons_by_cycle"


def refused(made) -> dict[str, str]:
    return {r.title: " ".join(r.reasons) for r in made.rejected}


def advise(swim, profile, **reply):
    return advice.build_advice(swim["result"], "a1", profile, FakeInterpreter(answer(**reply)))


def test_a_reference_into_the_comparisons_by_cycle_is_a_reference_to_that_measurement(swim):
    profile = differing(swim, body=True, rhythm=True)
    assert {"cycle_duration", "body_line_angle", "head_height"} <= set(profile[BY_CYCLE])
    made = advise(
        swim,
        profile,
        consistent=[
            {
                "statement": "The head stayed close to the trunk line.",
                "evidence_refs": [f"{BY_CYCLE}.head_height"],
                "times_s": [],
            }
        ],
        suggestions=[
            suggestion(
                title="Rhythm", category="timing", evidence_refs=[f"{BY_CYCLE}.cycle_duration"]
            ),
            suggestion(
                title="Body",
                category="body_alignment",
                evidence_refs=[f"{BY_CYCLE}.body_line_angle.values_by_cycle[0].value"],
            ),
        ],
    )
    kept = {s.title: s for s in made.suggestions}
    assert set(kept) == {"Rhythm", "Body"}
    assert kept["Rhythm"].domain == "stroke_rhythm"
    assert kept["Rhythm"].metric_keys == ["cycle_duration"]
    assert kept["Rhythm"].comparison.metric_key == "cycle_duration"
    assert kept["Body"].domain == "body_position"
    assert kept["Body"].metric_keys == ["body_line_angle"]
    assert [c.statement for c in made.consistent] == ["The head stayed close to the trunk line."]
    assert made.rejected == []
    # every finding still has its own frame group, by its id
    assert [f.id for f in made.findings][:2] == [s.id for s in made.suggestions]


def test_a_path_that_does_not_exist_is_still_refused(swim):
    profile = differing(swim, body=True, rhythm=True)
    assert "stroke_rate" not in profile[BY_CYCLE]  # measured, but has no values by cycle
    made = advise(
        swim,
        profile,
        suggestions=[
            suggestion(title="No such metric", evidence_refs=[f"{BY_CYCLE}.hand_speed"]),
            suggestion(title="No comparison", evidence_refs=[f"{BY_CYCLE}.stroke_rate"]),
            suggestion(title="No such field", evidence_refs=[f"{BY_CYCLE}.cycle_duration.speed"]),
            suggestion(
                title="No such value",
                evidence_refs=[f"{BY_CYCLE}.cycle_duration.values_by_cycle[99]"],
            ),
            suggestion(
                title="No such part",
                evidence_refs=[f"{BY_CYCLE}.cycle_duration.values_by_cycle[0].pace"],
            ),
            suggestion(title="Other section", evidence_refs=["invented_section.cycle_duration"]),
        ],
    )
    assert made.suggestions == []
    why = refused(made)
    assert len(why) == 6
    assert all("which is not in the data" in reason for reason in why.values())


def test_a_sentence_may_name_only_stroke_cycles_the_profile_has(swim):
    profile = differing(swim, rhythm=True)
    have = sorted(v["cycle"] for v in profile[BY_CYCLE]["cycle_duration"]["values_by_cycle"])
    made = advise(
        swim,
        profile,
        suggestions=[
            suggestion(
                title="Real cycles",
                category="timing",
                noticed=f"Cycles {have[0]} and {have[1]} were quicker than the others.",
                evidence_refs=[f"{BY_CYCLE}.cycle_duration"],
            ),
            suggestion(
                title="Invented cycle",
                category="body_alignment",
                noticed="In cycle 42 the body line dropped.",
                evidence_refs=["body_line_angle"],
            ),
        ],
    )
    assert [s.title for s in made.suggestions] == ["Real cycles"]
    assert (
        "names a stroke cycle that is not in the measurements: 42"
        in refused(made)["Invented cycle"]
    )


def test_grounding_and_reliability_hold_for_a_reference_by_path(swim):
    profile = differing(swim, body=True, rhythm=True)
    status = {m["key"]: m for m in profile["metrics"]}
    status["head_height"]["status"] = "unavailable"
    status["body_line_angle"]["status"] = "limited"
    made = advise(
        swim,
        profile,
        suggestions=[
            suggestion(
                title="Made-up number",
                category="timing",
                noticed="Cycle time rose to 7.77 s.",
                evidence_refs=[f"{BY_CYCLE}.cycle_duration"],
            ),
            suggestion(
                title="Not measured",
                category="body_alignment",
                evidence_refs=[f"{BY_CYCLE}.head_height"],
            ),
            suggestion(
                title="Limited",
                category="body_alignment",
                evidence_refs=[f"{BY_CYCLE}.body_line_angle"],
            ),
        ],
    )
    why = refused(made)
    assert "not in the measurements: 7.77" in why["Made-up number"]
    assert "was not measured" in why["Not measured"]
    (limited,) = made.suggestions
    assert limited.title == "Limited" and limited.tentative
    assert limited.metric_status == {"body_line_angle": "limited"}
    assert any("marked limited" in reason for reason in limited.tentative_reasons)


def test_several_recommendations_are_checked_one_by_one(swim):
    profile = differing(swim, body=True, legs=True, rhythm=True)
    made = advise(
        swim,
        profile,
        summary="Work on rhythm first, then the body line; the hand speed cue comes last.",
        suggestions=[
            suggestion(
                title="Rhythm", category="timing", evidence_refs=[f"{BY_CYCLE}.cycle_duration"]
            ),
            suggestion(
                title="Body line", category="body_alignment", evidence_refs=["body_line_angle"]
            ),
            # the same area as the body line, another measurement: a finding of its own
            suggestion(
                title="Head", category="body_alignment", evidence_refs=[f"{BY_CYCLE}.head_height"]
            ),
            suggestion(title="Hand speed", evidence_refs=[f"{BY_CYCLE}.hand_speed"]),
            # the same measurement as "Rhythm", cited the other way
            suggestion(title="Rhythm again", category="timing", evidence_refs=["cycle_duration"]),
            suggestion(
                title="Legs", category="legs", domain="nutrition", evidence_refs=["leg_line_angle"]
            ),
        ],
    )
    kept = {s.title: s for s in made.suggestions}
    assert list(kept) == ["Rhythm", "Body line", "Head", "Legs"]  # four, none cut off
    assert [kept[k].domain for k in kept] == [
        "stroke_rhythm",
        "body_position",
        "body_position",
        "kick_leg_position",  # "nutrition" is not an area: taken from what it cites
    ]
    why = refused(made)
    assert "which is not in the data" in why["Hand speed"]
    assert "same measurement as suggestion 1" in why["Rhythm again"]
    # what was refused is kept as the model wrote it, and is not among the findings
    assert {r.title: r.piece["title"] for r in made.rejected} == {
        "Hand speed": "Hand speed",
        "Rhythm again": "Rhythm again",
    }
    assert {f.title for f in made.findings}.isdisjoint(why)
    # a difference a kept suggestion already shows is not shown again as an observation
    assert not {n.metric_key for n in made.noted} & {"cycle_duration", "body_line_angle"}


# ---------- the summary never speaks of a suggestion that is not shown ----------


def test_the_models_summary_is_kept_only_when_every_suggestion_is_shown(swim):
    profile = differing(swim, body=True, arm=True)
    words = "Work on the rhythm cue first."
    whole = advise(
        swim, profile, summary=words, suggestions=[suggestion(title="Rhythm", category="timing")]
    )
    assert whole.summary == words

    # one of two refused: the summary is written from what is shown
    part = advise(
        swim,
        profile,
        summary="Try the rhythm cue, then the hand speed cue.",
        suggestions=[
            suggestion(title="Rhythm", category="timing", evidence_refs=["cycle_duration"]),
            suggestion(title="Hand speed", evidence_refs=[f"{BY_CYCLE}.hand_speed"]),
        ],
    )
    assert [s.title for s in part.suggestions] == ["Rhythm"]
    assert part.summary.startswith(
        "1 suggestion to try from this clip (Stroke Rhythm & Consistency)."
    )
    assert "hand speed" not in part.summary.lower() and "cue" not in part.summary.lower()
    assert len(part.noted) > 0 and "shown as" in part.summary  # the observations stay

    # every suggestion refused: no cue is mentioned, the observations are
    none = advise(
        swim,
        profile,
        summary="Try the hand speed cue at an easy effort.",
        suggestions=[suggestion(title="Hand speed", evidence_refs=[f"{BY_CYCLE}.hand_speed"])],
    )
    assert none.suggestions == [] and none.source == "ai"
    assert none.summary.startswith("No technique change is recommended from this clip.")
    assert f"{len(none.noted)} measured difference" in none.summary
    assert "cue" not in none.summary.lower()
    assert [f.kind for f in none.findings] == ["observation"] * len(none.noted)

    # refused, and nothing stands out either: nothing is said here; the page has its own words
    steady = advise(
        swim,
        swim["profile"],
        summary="Try the hand speed cue.",
        suggestions=[suggestion(title="Hand speed", evidence_refs=[f"{BY_CYCLE}.hand_speed"])],
        observations=[],
        consistent=[],
    )
    if not steady.noted and steady.source == "ai":
        assert steady.summary == ""


def test_a_domain_the_model_names_is_kept_only_when_it_is_one_of_the_four(swim):
    profile = differing(swim, body=True)
    reply = answer(
        suggestions=[
            suggestion(
                title="Named",
                category="other",
                domain="stroke_rhythm",
                evidence_refs=["cycle_duration"],
            ),
            suggestion(
                title="Made up",
                category="body_alignment",
                domain="aerodynamics",
                evidence_refs=["body_line_angle"],
            ),
        ]
    )
    made = advice.build_advice(swim["result"], "a1", profile, FakeInterpreter(reply))
    assert {s.title: s.domain for s in made.suggestions} == {
        "Named": "stroke_rhythm",
        "Made up": "body_position",
    }


def test_the_answer_schema_asks_for_a_domain_and_sets_no_number_of_suggestions():
    item = advice.SCHEMA["properties"]["suggestions"]["items"]
    assert item["properties"]["domain"]["enum"] == list(domains.DOMAIN_IDS)
    assert "domain" in item["required"]
    assert "maxItems" not in advice.SCHEMA["properties"]["suggestions"]
    assert "at most three" not in advice.SYSTEM and "none when there is none" in advice.SYSTEM
    assert not hasattr(advice, "MAX_SUGGESTIONS")


def test_with_no_model_the_observations_and_the_findings_list_are_still_stored(swim):
    profile = differing(swim, body=True, legs=True, arm=True)
    off = advice.build_advice(swim["result"], "a1", profile, None)
    assert off.source == "deterministic" and off.suggestions == []
    assert len(off.noted) == 3
    assert [(f.id, f.kind) for f in off.findings] == [(n.id, "observation") for n in off.noted]
    failed = advice.build_advice(
        swim["result"], "a1", profile, FakeInterpreter(error=advice.AdviceError("down"))
    )
    assert failed.source == "deterministic" and len(failed.noted) == 3


# ---------- frames: one group per finding ----------


def test_every_finding_has_its_own_frames_with_ids_that_tie_them_together(swim):
    profile = differing(swim, body=True, legs=True, head=True, arm=True)
    reply = answer(
        suggestions=[
            suggestion(
                title="Body line", category="body_alignment", evidence_refs=["body_line_angle"]
            )
        ]
    )
    made = advice.build_advice(swim["result"], "a1", profile, FakeInterpreter(reply))
    chosen = advice_frames.select(
        made, swim["result"], swim["view"], swim["strokes"], profile["motion"]
    )
    assert [g.suggestion_id for g in chosen.suggestions] == [f.id for f in made.findings]
    by_id = {f.id: f for f in made.findings}
    seen = set()
    for g in chosen.suggestions:
        finding = by_id[g.suggestion_id]
        assert (g.kind, g.domain) == (finding.kind, finding.domain)
        assert g.frames and len(g.frames) <= advice_frames.MAX_FRAMES_PER_SUGGESTION
        for f in g.frames:
            assert f.item_id == g.suggestion_id
            assert f.frame_id == f"{g.suggestion_id}-{f.frame_index}"
            assert f.frame_id not in seen
            seen.add(f.frame_id)
    groups = {g.suggestion_id: g for g in chosen.suggestions}
    body = groups[
        next(
            f.id
            for f in made.findings
            if f.domain == "body_position" and f.kind == "recommendation"
        )
    ]
    assert body.metric_key == "body_line_angle" and body.feature == "body_line_angle"
    flagged = [f for f in body.frames if f.stands_out]
    assert len(flagged) == 1 and flagged[0].cycle_index == 5
    assert flagged[0].measure == "Body line angle: 24.0°"
    assert "more than the typical 4.5°" in flagged[0].caption
    legs = next(g for g in chosen.suggestions if g.domain == "kick_leg_position")
    assert legs.feature == "leg_line_angle" and legs.evidence != "exploratory"
    assert any(f.measure.startswith("Legs against the trunk line: -25.0°") for f in legs.frames)
    arm = next(g for g in chosen.suggestions if g.domain == "arm_technique")
    assert [f.role for f in arm.frames if f.stands_out] == ["end"]


def test_a_finding_without_usable_frames_keeps_its_group_and_says_why(swim):
    profile = differing(swim, legs=True, arm=True)
    made = advice.build_advice(swim["result"], "a1", profile, None)
    blind = pf.PoseView(**{**swim["view"].__dict__, "confidence": swim["view"].confidence * 0})
    chosen = advice_frames.select(made, swim["result"], blind, swim["strokes"], profile["motion"])
    assert [g.suggestion_id for g in chosen.suggestions] == [n.id for n in made.noted]
    assert all(g.frames == [] and g.empty_reason == "no_trusted_frame" for g in chosen.suggestions)
    assert all(g.kind == "observation" and g.domain for g in chosen.suggestions)
    # what a single frame cannot show is said, not left out
    rhythm = differing(swim, rhythm=True)
    only = advice.build_advice(swim["result"], "a1", rhythm, None)
    group = advice_frames.select(
        only, swim["result"], swim["view"], swim["strokes"], rhythm["motion"]
    ).suggestions[0]
    assert group.domain == "stroke_rhythm" and (group.frames or group.empty_reason)


# ---------- stored documents ----------


def test_documents_serialise_for_firestore_and_read_back(swim):
    profile = differing(swim, body=True, legs=True, arm=True)
    made = advice.build_advice(
        swim["result"], "a1", profile, FakeInterpreter(answer(suggestions=many_suggestions()[:1]))
    )
    doc = made.to_firestore()
    assert doc["advice_version"] == ADVICE_VERSION == "1.10"
    assert Advice.model_validate(json.loads(json.dumps(doc))) == made
    frames = advice_frames.select(
        made, swim["result"], swim["view"], swim["strokes"], profile["motion"]
    ).to_firestore()

    def no_nested_lists(x):
        if isinstance(x, list):
            assert not any(isinstance(i, list) for i in x)
            for i in x:
                no_nested_lists(i)
        elif isinstance(x, dict):
            for v in x.values():
                no_nested_lists(v)

    no_nested_lists(doc)
    no_nested_lists(frames)
    assert (
        AdviceFrames.model_validate(json.loads(json.dumps(frames))).frames_version
        == ADVICE_FRAMES_VERSION
    )
    result_doc = json.loads(swim["result"].model_dump_json())
    assert AnalysisResult.model_validate(result_doc).domains == swim["result"].domains


def test_documents_stored_before_this_version_still_load():
    old = build()["07_older_versions"]
    made = Advice.model_validate(old["advice"])
    assert made.advice_version == "1.2" and made.noted == [] and made.findings == []
    s = made.suggestions[0]
    assert (s.domain, s.metric_keys, s.comparison) == ("", [], None)
    frames = AdviceFrames.model_validate(old["frames"])
    assert frames.suggestions[0].kind == "" and frames.suggestions[0].domain == ""
    # an analysis without domains: the mapping gives the same grouping
    keys = [m["key"] for m in old["analysis"]["metrics"]]
    assert [domains.METRIC_DOMAIN[k] for k in keys] == ["stroke_rhythm"]
    stored = json.loads(base()[0].model_dump_json())
    stored["schema_version"] = "1.2"
    del stored["domains"]
    for m in stored["metrics"]:
        del m["domain"]
    result = AnalysisResult.model_validate(stored)
    assert result.domains == [] and result.schema_version == "1.2"
    assert all(m.domain == "" for m in result.metrics)
    # a page can still group it: the mapping is the same for every version
    assert {domains.METRIC_DOMAIN[m.key] for m in result.metrics} == set(TWELVE)


# ---------- the examples the integration contract points at ----------


def test_the_example_files_are_what_the_code_produces_and_are_labelled_as_examples():
    built = build()
    assert sorted(built) == sorted(p.stem for p in OUT.glob("*.json"))
    for name, doc in built.items():
        on_disk = json.loads((OUT / f"{name}.json").read_text())
        assert on_disk == json.loads(json.dumps(doc)), name
        assert on_disk["_example"].startswith("EXAMPLE DATA, NOT A SWIMMER'S RESULT")
        text = json.dumps(on_disk)
        assert "@" not in text and "myswim" not in text  # no account, no real file name
        Advice.model_validate(on_disk["advice"])
        if on_disk["frames"]:
            AdviceFrames.model_validate(on_disk["frames"])
    kinds = lambda name: [f["kind"] for f in built[name]["advice"]["findings"]]  # noqa: E731
    assert kinds("01_zero_findings") == []
    assert kinds("02_one_finding") == ["observation"]
    assert kinds("03_multiple_findings_across_domains").count("recommendation") == 2
    assert set(kinds("04_multiple_observations_no_recommendations")) == {"observation"}
    assert len(kinds("04_multiple_observations_no_recommendations")) >= 2
    assert all(
        g["frames"] == [] and g["empty_reason"]
        for g in built["05_missing_evidence_frames"]["frames"]["suggestions"]
    )
    domains_of = {
        f["domain"] for f in built["03_multiple_findings_across_domains"]["advice"]["findings"]
    }
    assert len(domains_of) >= 3


# ---------- saved output of the real models, where it is on this machine ----------

REAL = [
    p
    for root in filter(None, [os.environ.get("AQUATRACK_REAL_POSE_DIR"), "data/precomputed_pose"])
    for p in sorted(Path(root).glob("**/*.npz"))
    if "processed" not in p.name
]


@pytest.mark.skipif(not REAL, reason="no saved real pose on this machine (they are not in git)")
def test_saved_real_poses_go_through_the_whole_structure():
    """Saved output of the real detector and pose model (a development fixture: no model is
    run here). Shows that real poses give well-formed documents; says nothing about whether
    any value is right."""
    from aquatrack.analysis import motion_profile
    from aquatrack.analysis.metrics.cycles import analyze_strokes
    from aquatrack.analysis.pipeline import analyze
    from aquatrack.analysis.processing import process
    from aquatrack.contracts import RawPose, SessionInfo

    for path in REAL:
        raw = RawPose.load(path)
        processed = process(raw)
        strokes = analyze_strokes(processed.clean)
        result, _ = analyze(raw, "v", SessionInfo(stroke="Freestyle", camera="Underwater"))
        assert [d.id for d in result.domains] == list(TWELVE), path.name
        assert {m.key for m in result.metrics} == set(domains.METRIC_DOMAIN)
        assert all(m.domain == domains.METRIC_DOMAIN[m.key] for m in result.metrics)
        profile = motion_profile.build(processed.clean, strokes, result)
        made = advice.build_advice(result, "a1", profile, None)
        assert [f.id for f in made.findings] == [n.id for n in made.noted]
        families = [advice_evidence.family_of(n.comparison.feature) for n in made.noted]
        assert len(families) == len(set(families))
        for n in made.noted:
            assert n.domain in TWELVE and n.comparison.flagged_cycle is not None
        chosen = advice_frames.select(
            made, result, pf.view_of(processed, strokes, result), strokes, profile["motion"]
        )
        assert [g.suggestion_id for g in chosen.suggestions] == [n.id for n in made.noted]
        assert all(g.frames or g.empty_reason for g in chosen.suggestions)
        Advice.model_validate(json.loads(json.dumps(made.to_firestore())))
