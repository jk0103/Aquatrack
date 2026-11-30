"""The four technique domains every analysis is reported in, and where each of the twelve
measurements belongs.

A domain is a way of grouping what was measured, for the swimmer and for the result page. It
decides nothing about technique: a domain is always present in a result, also when none of
its measurements could be made, and then says so.

    body_position        Body Position                  body_line_angle, head_height
    arm_technique        Arm Technique                  pull_depth, elbow_angle_min,
                                                        catch_forearm_angle, pull_path_variation
    kick_leg_position    Kick & Leg Position            leg_line_angle
    stroke_rhythm        Stroke Rhythm & Consistency    stroke_rate, cycle_duration, cycle_count,
                                                        rhythm_variation, cycle_time_change

The kick itself (beats, timing) is not measured: the one leg measurement is where the legs
lie against the trunk line. `Metric.group` (schema 1.1) is kept as it was and is not the
same thing: it grouped the leg line with the body and the pull-path spread with consistency.
"""

from aquatrack.contracts import DomainSummary, Metric, MetricStatus

DOMAINS: tuple[tuple[str, str], ...] = (
    ("body_position", "Body Position"),
    ("arm_technique", "Arm Technique"),
    ("kick_leg_position", "Kick & Leg Position"),
    ("stroke_rhythm", "Stroke Rhythm & Consistency"),
)
DOMAIN_IDS = tuple(d for d, _ in DOMAINS)
DOMAIN_LABELS = dict(DOMAINS)

# The twelve measurements, in the order a domain lists them.
METRIC_DOMAIN: dict[str, str] = {
    "body_line_angle": "body_position",
    "head_height": "body_position",
    "pull_depth": "arm_technique",
    "elbow_angle_min": "arm_technique",
    "catch_forearm_angle": "arm_technique",
    "pull_path_variation": "arm_technique",
    "leg_line_angle": "kick_leg_position",
    "stroke_rate": "stroke_rhythm",
    "cycle_duration": "stroke_rhythm",
    "cycle_count": "stroke_rhythm",
    "rhythm_variation": "stroke_rhythm",
    "cycle_time_change": "stroke_rhythm",
}
# Per-cycle features of the motion profile (analysis/motion_profile.py).
FEATURE_DOMAIN: dict[str, str] = {
    "cycle_duration_s": "stroke_rhythm",
    "front_phase_s": "arm_technique",
    "catch_to_mid_pull_s": "arm_technique",
    "mid_pull_to_exit_s": "arm_technique",
    "exit_to_next_reach_s": "arm_technique",
    "elbow_angle_at_mid_pull_deg": "arm_technique",
    "min_elbow_angle_in_cycle_deg": "arm_technique",
    "wrist_deepest_below_shoulder": "arm_technique",
    "wrist_furthest_ahead_of_shoulder": "arm_technique",
    "hip_below_shoulder_line": "body_position",
    "head_ahead_of_shoulder": "body_position",
    "body_line_vs_picture_horizontal_deg": "body_position",
    "ankle_below_hip_line": "kick_leg_position",
    "knee_angle_range_deg": "kick_leg_position",
}
# The category a model gives a suggestion (advice 1.0), for answers that name no domain.
CATEGORY_DOMAIN: dict[str, str] = {
    "timing": "stroke_rhythm",
    "arm_path": "arm_technique",
    "body_alignment": "body_position",
    "head": "body_position",
    "legs": "kick_leg_position",
    "breathing": "body_position",
    "other": "",
}


def domain_of(key: str) -> str:
    """The domain of a metric key or per-cycle feature; "" when it belongs to none."""
    return METRIC_DOMAIN.get(key) or FEATURE_DOMAIN.get(key, "")


def domain_of_refs(refs: list[str], category: str = "") -> str:
    """The domain of what a statement cites: the first reference that names a measurement or
    a per-cycle feature decides; the model's category is the fallback."""
    for ref in refs:
        for part in reversed(ref.replace("[", ".").replace("]", "").split(".")):
            found = domain_of(part)
            if found:
                return found
    return CATEGORY_DOMAIN.get(category, "")


def summarise(metrics: list[Metric]) -> list[DomainSummary]:
    """One entry per domain, always all four and always in the same order, each with its
    measurements' keys and how many of them were reliable, limited or unavailable."""
    by_key = {m.key: m for m in metrics}
    out = []
    for domain, label in DOMAINS:
        keys = [k for k, d in METRIC_DOMAIN.items() if d == domain]
        have = [by_key[k] for k in keys if k in by_key]
        n = {s: sum(m.status is s for m in have) for s in MetricStatus}
        missing = len(keys) - len(have)
        unavailable = n[MetricStatus.UNAVAILABLE] + missing
        if n[MetricStatus.RELIABLE]:
            status = "measured"
        elif n[MetricStatus.LIMITED]:
            status = "limited"
        else:
            status = "unavailable"
        note = {
            "measured": f"{n[MetricStatus.RELIABLE]} of {len(keys)} measurements met their "
            "reliability criteria.",
            "limited": "Measured with limits: no measurement here met its reliability criteria.",
            "unavailable": "None of these measurements could be made from this clip.",
        }[status]
        out.append(
            DomainSummary(
                id=domain,
                label=label,
                metric_keys=keys,
                reliable=n[MetricStatus.RELIABLE],
                limited=n[MetricStatus.LIMITED],
                unavailable=unavailable,
                status=status,
                note=note,
            )
        )
    return out
