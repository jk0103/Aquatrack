"""Example documents for the result contract of analysis 9T (docs/analysis-9t/).

EXAMPLES, NOT SWIMMER RESULTS. Every document here comes from a SYNTHETIC swimmer run through
the real pipeline, with per-cycle values PUT IN BY HAND where a case needs a difference to
show, and with a FAKE model answer where a case needs recommendations. They exist so that a
page can be built and tested against the real shapes; no number in them was measured on a
person.

    uv run python tests/analysis_9t_examples.py     # rewrite docs/analysis-9t/fixtures/

`tests/test_analysis_9t.py` checks that the files on disk are what this module produces.
"""

import copy
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

import numpy as np  # noqa: E402
from test_advice import FakeInterpreter, analysed, answer, suggestion, swimmer  # noqa: E402

from aquatrack.analysis import advice, advice_frames, domains  # noqa: E402
from aquatrack.analysis import problem_frames as pf  # noqa: E402
from aquatrack.analysis.metrics.cycles import analyze_strokes  # noqa: E402
from aquatrack.analysis.pipeline import analyze  # noqa: E402
from aquatrack.analysis.processing import process  # noqa: E402
from aquatrack.contracts import MetricSample, MetricStatus, SessionInfo  # noqa: E402

OUT = Path(__file__).resolve().parents[1] / "docs" / "analysis-9t" / "fixtures"
LABEL = (
    "EXAMPLE DATA, NOT A SWIMMER'S RESULT. A synthetic swimmer through the real pipeline; "
    "per-cycle values put in by hand and a fake model answer where the case needs them."
)
WHEN = "2026-11-30T00:00:00+00:00"


def put(
    profile: dict, key: str, values: list[float], status: str = "reliable", result=None
) -> None:
    """Give one of the measurements these per-cycle values (one per counted-arm cycle).

    With `result`, the analysis document gets the same values (median, quartiles, samples),
    so a page shows one number for the measurement in the finding and in its table."""
    cycles = sorted(
        (
            c
            for c in profile["stroke_cycles"]["cycles"]
            if c["arm"] == profile["stroke_cycles"]["counted_arm"]
        ),
        key=lambda c: c["start_s"],
    )
    metric = next(m for m in profile["metrics"] if m["key"] == key)
    metric["status"] = status
    metric["why_limited_or_unavailable"] = (
        "" if status == "reliable" else "Only checked in this example."
    )
    metric["value"] = float(np.median(values))
    metric["per_cycle"] = [
        {"t_s": c["start_s"], "value": v, "cycle_start_s": c["start_s"], "cycle_end_s": c["end_s"]}
        for c, v in zip(cycles, values, strict=False)
    ]
    if result is None:
        return
    stored = next(m for m in result.metrics if m.key == key)
    stored.status = MetricStatus(status)
    stored.reason = metric["why_limited_or_unavailable"]
    stored.value = round(float(np.median(values)), 4)
    stored.low = round(float(np.percentile(values, 25)), 4)
    stored.high = round(float(np.percentile(values, 75)), 4)
    stored.n_cycles = len(metric["per_cycle"])
    stored.samples = [
        MetricSample(t_s=c["start_s"], value=v, start_s=c["start_s"], end_s=c["end_s"])
        for c, v in zip(cycles, values, strict=False)
    ]
    result.domains = domains.summarise(result.metrics)
    counts = [sum(m.status == s for m in result.metrics) for s in MetricStatus]
    cov = result.coverage
    cov.metrics_reliable, cov.metrics_limited, cov.metrics_unavailable = counts
    cov.summary = (  # the sentence the pipeline writes, for the new counts
        f"{counts[0] + counts[1]} of {len(result.metrics)} measurements could be made from "
        f"this clip: {counts[0]} met their reliability criteria, {counts[1]} are limited."
    )


def one_differs(n: int, usual: list[float], at: int | None, value: float) -> list[float]:
    """n values that repeat `usual`, with one of them (index `at`) replaced by `value`."""
    values = [usual[k % len(usual)] for k in range(n)]
    if at is not None and at < n:
        values[at] = value
    return values


def put_feature(profile: dict, feature: str, values: list[float]) -> None:
    rows = profile["motion"]["cycles"]
    profile["motion"]["cycle_to_cycle"][feature] = {"per_cycle": values[: len(rows)]}


def base(name: str = "alternating"):
    raw = swimmer(name)
    result, profile = analysed(raw)
    processed = process(raw)
    strokes = analyze_strokes(processed.clean)
    view = pf.view_of(processed, strokes, result)
    side = profile["motion"]["arm_followed"]
    # The synthetic figure shows both arms equally, so the analysis names no camera side; a
    # real side view has one. Say it is the followed arm, as the frame tests do.
    view = pf.PoseView(**{**view.__dict__, "camera_arm": side})
    return result, profile, view, strokes


def excerpt(result) -> dict:
    """What a page needs of the analysis document for these cases: versions, the four
    domains and the twelve measurements (their per-cycle samples left out for size)."""
    doc = json.loads(result.model_dump_json())
    return {
        "schema_version": doc["schema_version"],
        "engine_version": doc["engine_version"],
        "domains": doc["domains"],
        "metrics": [{k: v for k, v in m.items() if k != "samples"} for m in doc["metrics"]],
        "coverage": {
            k: doc["coverage"][k]
            for k in (
                "tracking_grade",
                "metrics_reliable",
                "metrics_limited",
                "metrics_unavailable",
                "summary",
            )
        },
    }


def frames_doc(made, result, view, strokes, profile) -> dict:
    chosen = advice_frames.select(made, result, view, strokes, profile["motion"])
    chosen.advice_id = "example-advice"
    chosen.created_at = WHEN
    doc = json.loads(chosen.model_dump_json())
    for group in doc["suggestions"]:
        for f in group["frames"]:
            # where the worker stores the image; the same video frame is stored once
            f["image"] = (
                f"analysis/EXAMPLE_UID/EXAMPLE_VIDEO/EXAMPLE_ANALYSIS/frames/"
                f"advice-example-advice/{f['frame_index']}.jpg"
            )
    return doc


def advice_doc(made) -> dict:
    made.created_at = WHEN
    doc = json.loads(made.model_dump_json())
    doc["profile_sha256"] = "0" * 64
    return doc


def case(result, made, frames, note: str) -> dict:
    return {
        "_example": LABEL,
        "_case": note,
        "analysis": excerpt(result),
        "advice": advice_doc(made),
        "frames": frames,
    }


def build() -> dict[str, dict]:
    out: dict[str, dict] = {}

    # 1. Nothing stands out and nothing is suggested.
    result, profile, view, strokes = base("steady")
    made = advice.build_advice(result, "EXAMPLE_ANALYSIS", profile, None)
    out["01_zero_findings"] = case(
        result, made, None, "No finding: no model was used and no cycle stands out."
    )

    # 2. One observation, no recommendation.
    result, profile, view, strokes = base()
    one = copy.deepcopy(profile)
    put_feature(one, "front_phase_s", [0.33, 0.38, 0.83, 0.36, 0.4, 0.35])
    made = advice.build_advice(result, "EXAMPLE_ANALYSIS", one, None)
    out["02_one_finding"] = case(
        result,
        made,
        frames_doc(made, result, view, strokes, one),
        "One observation (arm technique), no recommendation, with frames.",
    )

    # 3. Recommendations and observations in different domains.
    many = copy.deepcopy(profile)
    # cases 3 to 5 get the hand-put values in their analysis document too
    result = result.model_copy(deep=True)
    n = sum(
        c["arm"] == many["stroke_cycles"]["counted_arm"] for c in many["stroke_cycles"]["cycles"]
    )
    put(
        many,
        "body_line_angle",
        one_differs(n, [4.0, 4.5, 5.0, 4.2], at=4, value=24.0),
        result=result,
    )
    put(
        many,
        "leg_line_angle",
        one_differs(n, [-9.0, -10.0, -9.5, -10.5], at=3, value=-25.0),
        result=result,
    )
    put(many, "head_height", one_differs(n, [-0.03, -0.02], at=None, value=0.0), result=result)
    put_feature(many, "front_phase_s", [0.33, 0.38, 0.83, 0.36, 0.4, 0.35])
    reply = answer(
        suggestions=[
            suggestion(
                title="One body line angle was larger than the others",
                category="body_alignment",
                domain="body_position",
                noticed="In cycle 5 the body line angle was 24 degrees against a typical 4.5.",
                evidence_refs=["body_line_angle"],
                cycles_supporting=4,
            ),
            suggestion(
                title="One left reach-to-catch time was longer",
                category="arm_path",
                domain="arm_technique",
                noticed="In cycle 3 the catch began 0.83 s after reach against a typical 0.36 s.",
                evidence_refs=["motion.cycle_to_cycle.front_phase_s"],
                cycles_supporting=4,
            ),
        ]
    )
    made = advice.build_advice(result, "EXAMPLE_ANALYSIS", many, FakeInterpreter(reply))
    out["03_multiple_findings_across_domains"] = case(
        result,
        made,
        frames_doc(made, result, view, strokes, many),
        "Two recommendations (body position, arm technique) from a FAKE model answer and one "
        "observation (kick & leg position), each with its own frames.",
    )

    # 4. Several observations, no recommendation.
    made = advice.build_advice(
        result, "EXAMPLE_ANALYSIS", many, FakeInterpreter(answer(suggestions=[]))
    )
    out["04_multiple_observations_no_recommendations"] = case(
        result,
        made,
        frames_doc(made, result, view, strokes, many),
        "The model suggested nothing; three observations in three domains remain.",
    )

    # 5. Findings whose frames could not be made.
    blind = pf.PoseView(**{**view.__dict__, "confidence": np.zeros_like(view.confidence)})
    out["05_missing_evidence_frames"] = case(
        result,
        made,
        frames_doc(made, result, blind, strokes, many),
        "The same findings with no usable frame: every group is empty and says why.",
    )

    # 6. Too little usable video: nothing measured in any domain.
    raw = swimmer("steady")
    raw.keypoints[60:] = np.nan
    short, _ = analyze(raw, "vid1", SessionInfo(stroke="Freestyle", camera="Underwater"))
    from aquatrack.analysis import motion_profile

    clean = process(raw).clean
    short_profile = motion_profile.build(clean, analyze_strokes(clean), short)
    made = advice.build_advice(short, "EXAMPLE_ANALYSIS", short_profile, None)
    out["06_unavailable_measurements"] = case(
        short, made, None, "Insufficient tracking: all twelve measurements unavailable."
    )

    # 7. Documents as stored before this version (hand-written to the earlier shapes).
    out["07_older_versions"] = {
        "_example": LABEL,
        "_case": "Earlier stored shapes that must keep rendering: analysis 1.2 (no domains), "
        "advice 1.2 (no comparison, no noted, no findings), frames 1.0 (no kind, no ids).",
        "analysis": {
            "schema_version": "1.2",
            "engine_version": "0.3.0",
            "metrics": [
                {
                    "key": "stroke_rate",
                    "label": "Stroke rate",
                    "group": "timing",
                    "kind": "temporal",
                    "unit": "cycles/min",
                    "description": "Full arm cycles per minute.",
                    "status": "reliable",
                    "value": 24.1,
                    "n_cycles": 5,
                }
            ],
        },
        "advice": {
            "advice_version": "1.2",
            "video_id": "EXAMPLE_VIDEO",
            "analysis_id": "EXAMPLE_ANALYSIS",
            "source": "ai",
            "summary": "Example summary.",
            "suggestions": [
                {
                    "id": "s1",
                    "title": "Example suggestion",
                    "category": "timing",
                    "noticed": "Example observation.",
                    "why_it_may_matter": "Example.",
                    "try_this": "Example cue.",
                    "tentative": True,
                    "tentative_reasons": ["Example reason."],
                    "evidence_refs": ["cycle_duration"],
                }
            ],
        },
        "frames": {
            "frames_version": "1.0",
            "kind": "advice",
            "video_id": "EXAMPLE_VIDEO",
            "advice_id": "example-advice",
            "suggestions": [{"suggestion_id": "s1", "frames": [], "empty_reason": "no_frame_rule"}],
        },
    }
    return out


def write() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for name, doc in build().items():
        (OUT / f"{name}.json").write_text(json.dumps(doc, indent=1, sort_keys=True) + "\n")


if __name__ == "__main__":
    write()
    print(f"wrote {len(list(OUT.glob('*.json')))} examples to {OUT}")
