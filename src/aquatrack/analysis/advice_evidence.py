"""The measured comparison behind a coaching suggestion, worked out by code.

A suggestion says in words what was noticed. The numbers that carry it (which stroke cycles
were measured, what each gave, which one stands out and by how much) are taken here from the
motion profile, not from the model's sentence, so that the coaching card, the frames and the
captions all state the same values for the same cycles. Nothing here is a judgement about
technique: a value that stands out is a value that differs, and the caveats say when the
tracking around it gives reason to doubt it.

Everything is computed from the trusted cycles of the followed arm only.
"""

from statistics import median

from aquatrack.analysis import domains
from aquatrack.contracts import AdviceComparison, AdviceComparisonValue, AdviceNoted

# feature: (label, unit, kind, the two pull events it runs between, what it measures)
FEATURES: dict[str, tuple[str, str, str, tuple[str, str] | None, str]] = {
    "front_phase_s": (
        "Reach to catch",
        "s",
        "elapsed",
        ("reach_s", "catch_begins_s"),
        "from full reach to the start of the catch",
    ),
    "catch_to_mid_pull_s": (
        "Catch to mid-pull",
        "s",
        "elapsed",
        ("catch_begins_s", "wrist_mid_pull_s"),
        "from the start of the catch to the hand passing under the shoulder",
    ),
    "mid_pull_to_exit_s": (
        "Mid-pull to the end of the followed pull",
        "s",
        "elapsed",
        ("wrist_mid_pull_s", "pull_followed_until_s"),
        "from the hand passing under the shoulder to where the pull could still be followed",
    ),
    "cycle_duration_s": ("Time per stroke cycle", "s", "elapsed", None, "for one full cycle"),
    "elbow_angle_at_mid_pull_deg": (
        "Elbow bend at mid-pull (2D)",
        "°",
        "angle",
        None,
        "at the elbow as the upper arm points straight down",
    ),
    "min_elbow_angle_in_cycle_deg": (
        "Most bent elbow in the pull (2D)",
        "°",
        "angle",
        None,
        "at the elbow where it was bent most during the followed pull",
    ),
    "wrist_deepest_below_shoulder": (
        "Deepest hand position",
        "trunk lengths",
        "distance",
        None,
        "below the shoulder at the deepest point of the pull",
    ),
    "wrist_furthest_ahead_of_shoulder": (
        "Reach ahead of the shoulder",
        "trunk lengths",
        "distance",
        None,
        "ahead of the shoulder at full reach",
    ),
    "head_ahead_of_shoulder": (
        "Head ahead of the shoulders",
        "trunk lengths",
        "distance",
        None,
        "between the head and the line of the trunk",
    ),
    "hip_below_shoulder_line": (
        "Hips against the shoulder line",
        "trunk lengths",
        "distance",
        None,
        "between the hips and the line through the shoulders",
    ),
}
# Metric keys a suggestion may cite, shown through the per-cycle feature they come from.
ALIASES = {
    "cycle_duration": "cycle_duration_s",
    "stroke_rate": "cycle_duration_s",
    "rhythm_variation": "cycle_duration_s",
    "elbow_angle_min": "min_elbow_angle_in_cycle_deg",
    "pull_depth": "wrist_deepest_below_shoulder",
    "head_height": "head_ahead_of_shoulder",
}
# A timing difference smaller than this many video frames is not a difference
# (advice.MIN_FRAMES_FOR_TIMING, repeated here to keep this module free of imports from it).
MIN_FRAMES = 3
# The hand gliding in front of the body is where the pose model is on its own: arm points
# are only supported from the start of the pull (usability.arm_use).
FRONT_CAVEAT = (
    "The hand's position while it glides in front is the pose model's estimate: the analysis "
    "checks the arm only from the start of the pull."
)


def feature_of(refs: list[str]) -> str:
    """The first cited value that has a per-cycle series to compare, or ""."""
    for ref in refs:
        key = ref.replace("[", ".").split(".")[-1]
        key = ALIASES.get(key, key)
        if key in FEATURES:
            return key
    return ""


def fmt(value: float, unit: str) -> str:
    if unit == "°":
        # One decimal, as the measurements themselves are stored: a difference then adds up
        # with the two values it is the difference of.
        return f"{value:.1f}°"
    return f"{value:.2f} {unit}"


def compare(feature: str, profile: dict) -> AdviceComparison | None:
    """Per-cycle values of one feature over the trusted cycles, the typical value and, when
    one cycle differs from the others by more than they differ among themselves, that cycle.
    None when fewer than two trusted cycles have a value."""
    if feature not in FEATURES:
        return None
    label, unit, kind, events, phrase = FEATURES[feature]
    motion = profile.get("motion") or {}
    rows = motion.get("cycles") or []
    series = ((motion.get("cycle_to_cycle") or {}).get(feature) or {}).get("per_cycle") or []
    arm = str(motion.get("arm_followed") or "")
    values: list[AdviceComparisonValue] = []
    for row, value in zip(rows, series, strict=False):
        if value is None or not row.get("trusted"):
            continue
        pull = row.get("events_of_closing_pull") or {}
        start, end = (
            (pull.get(events[0]), pull.get(events[1]))
            if events
            else (row.get("start_s"), row.get("end_s"))
        )
        values.append(
            AdviceComparisonValue(
                cycle=int(row["cycle"]), value=round(float(value), 2), start_s=start, end_s=end
            )
        )
    if len(values) < 2:
        return None
    numbers = [v.value for v in values]
    typical = round(float(median(numbers)), 2)
    out = AdviceComparison(
        feature=feature,
        label=label,
        unit=unit,
        kind=kind,
        arm=arm,
        values=values,
        typical=typical,
        domain=domains.domain_of(feature),
    )
    _flag_and_say(out, profile, rows, events, phrase)
    return out


def _floor(kind: str, profile: dict) -> float:
    """Below the profile's own stated uncertainty a difference is not one: a few video frames
    for a time, the 90th-percentile angle noise, two point errors for a distance."""
    noise = (profile.get("motion") or {}).get("uncertainty") or {}
    angles = noise.get("angle_noise_deg_typical_and_90th_percentile") or [0.0, 0.0]
    return {
        "elapsed": MIN_FRAMES * float(noise.get("timing_resolution_s") or 0.0),
        "angle": float(angles[-1]),
        "distance": 2 * float(noise.get("point_noise_trunk_lengths") or 0.0),
    }[kind]


def _flag_and_say(
    out: AdviceComparison,
    profile: dict,
    rows: list[dict],
    events: tuple[str, str] | None,
    phrase: str,
) -> None:
    """Name the cycle that stands out, if one does, and write the comparison as a sentence."""
    values, unit, kind, label = out.values, out.unit, out.kind, out.label
    numbers = [v.value for v in values]
    typical = out.typical
    if len(values) >= 3:
        far = max(values, key=lambda v: abs(v.value - typical))
        rest = [v.value for v in values if v is not far]
        rest_typical = round(float(median(rest)), 2)
        difference = round(far.value - rest_typical, 2)
        # Stands out: further from the others' typical value than the others are spread.
        if abs(difference) > (max(rest) - min(rest)) and abs(difference) > _floor(kind, profile):
            far.flagged = True
            out.typical = rest_typical
            out.flagged_cycle, out.flagged_value, out.difference = far.cycle, far.value, difference
            out.caveats = _caveats(far.cycle, rows, events)
    who = f"the {out.arm} arm" if out.arm else "the arm"
    count = len(values)
    if out.flagged_cycle is None:
        lo, hi = fmt(min(numbers), unit), fmt(max(numbers), unit)
        out.summary = (
            f"Across the {count} measured stroke cycles {label.lower()} was {lo} to {hi} "
            f"(typical {fmt(typical, unit)}). No single cycle stands out from the others."
        )
        return
    rest = [v.value for v in values if not v.flagged]
    lo, hi = fmt(min(rest), unit), fmt(max(rest), unit)
    span = lo if lo == hi else f"{lo} to {hi}"
    more = (
        ("longer" if out.difference > 0 else "shorter")
        if kind == "elapsed"
        else ("more" if out.difference > 0 else "less")
    )
    if kind == "elapsed" and phrase:
        out.summary = (
            f"In {count - 1} of the {count} measured stroke cycles {who} took {span} {phrase}. "
            f"In cycle {out.flagged_cycle} it took {fmt(out.flagged_value, unit)}: "
            f"{fmt(abs(out.difference), unit)} {more} than the typical "
            f"{fmt(out.typical, unit)}."
        )
    else:
        out.summary = (
            f"In {count - 1} of the {count} measured stroke cycles {label.lower()} was {span}. "
            f"In cycle {out.flagged_cycle} it was {fmt(out.flagged_value, unit)}: "
            f"{fmt(abs(out.difference), unit)} {more} than the typical "
            f"{fmt(out.typical, unit)}."
        )


def _caveats(cycle: int, rows: list[dict], events: tuple[str, str] | None) -> list[str]:
    """Reasons from the tracking to doubt the value of this cycle. A cycle's value comes from
    the pull that closes it, so the cycle after it is the one that shares that pull."""
    by_number = {int(r["cycle"]): r for r in rows}
    out = []
    for other, where in ((cycle + 1, "right after"), (cycle - 1, "right before")):
        row = by_number.get(other)
        if row is not None and not row.get("trusted"):
            out.append(
                f"The stroke cycle {where} this one was not followed clearly, so this value "
                "may come from the tracking and not from your movement."
            )
            break
    if events and "reach_s" in events:
        out.append(FRONT_CAVEAT)
    return out


def all_comparisons(profile: dict) -> dict:
    """Every comparison the profile supports, for the interpreter: the same numbers the
    coaching card will show, so that it can state them without computing anything."""
    out = {}
    for feature in FEATURES:
        c = compare(feature, profile)
        if c is None:
            continue
        out[feature] = {
            "values_by_trusted_cycle": [{"cycle": v.cycle, "value": v.value} for v in c.values],
            "typical": c.typical,
            "cycle_that_stands_out": c.flagged_cycle,
            "its_value": c.flagged_value,
            "difference_from_typical": c.difference,
            "reasons_to_doubt_it": c.caveats,
        }
    return out


# ---------- the twelve measurements, compared cycle by cycle ----------

# The measurements that have a value per stroke cycle (the others are one number for the
# clip): key -> (unit, kind, how it is named in a title, whether the title names the arm).
METRICS: dict[str, tuple[str, str, str, bool]] = {
    "body_line_angle": ("°", "angle", "body line angle", False),
    "head_height": ("trunk lengths", "distance", "head position against the trunk line", False),
    "leg_line_angle": ("°", "angle", "leg line angle against the trunk", False),
    "pull_depth": ("trunk lengths", "distance", "pull depth", True),
    "elbow_angle_min": ("°", "angle", "elbow bend in the pull", True),
    "catch_forearm_angle": ("°", "angle", "forearm angle at the catch", True),
    "cycle_duration": ("s", "elapsed", "stroke cycle time", False),
}
# What a comparison is of, underneath: two comparisons with the same family describe the
# same movement and are one finding, not two.
FAMILY: dict[str, str] = {
    "cycle_duration": "cycle_time",
    "stroke_rate": "cycle_time",
    "cycle_duration_s": "cycle_time",
    "elbow_angle_min": "elbow_bend",
    "min_elbow_angle_in_cycle_deg": "elbow_bend",
    "pull_depth": "pull_depth",
    "wrist_deepest_below_shoulder": "pull_depth",
    "elbow_angle_at_mid_pull_deg": "elbow_bend",
    "head_height": "head",
    "head_ahead_of_shoulder": "head",
    "body_line_angle": "body_line",
    "hip_below_shoulder_line": "body_line",
}
# The families one of the twelve measurements speaks for. A per-cycle feature of such a
# family never becomes an observation, also when the measurement itself is unavailable in a
# clip: what the measurement could not stand behind, a rougher value of the same movement
# cannot either. The remaining features are the timings between the events of a pull and the
# reach, which no measurement covers.
MEASURED_FAMILIES = frozenset(FAMILY.get(k, k) for k in METRICS)


def family_of(feature: str) -> str:
    return FAMILY.get(feature, feature)


def _arm_cycles(profile: dict) -> list[dict]:
    """The counted arm's cycles in order, as the result lists them: a cycle's number is its
    place in this list, the numbering the motion profile and the frames use."""
    strokes = profile.get("stroke_cycles") or {}
    arm = strokes.get("counted_arm") or (profile.get("motion") or {}).get("arm_followed")
    listed = [c for c in strokes.get("cycles") or [] if c.get("arm") == arm]
    return sorted(listed, key=lambda c: c.get("start_s") or 0.0)


def compare_metric(key: str, profile: dict) -> AdviceComparison | None:
    """One of the twelve measurements, cycle by cycle, from the values the result stores for
    it (`Metric.samples`). None when the measurement has no value per cycle, is unavailable,
    or gave fewer than two cycles. Its reliability in this clip travels with it."""
    if key not in METRICS:
        return None
    metric = next((m for m in profile.get("metrics") or [] if m.get("key") == key), None)
    if metric is None or metric.get("status") == "unavailable":
        return None
    unit, kind, _, with_arm = METRICS[key]
    cycles = _arm_cycles(profile)
    values: list[AdviceComparisonValue] = []
    for n, sample in enumerate(metric.get("per_cycle") or [], 1):
        start, end = sample.get("cycle_start_s"), sample.get("cycle_end_s")
        number = next(
            (
                k
                for k, c in enumerate(cycles, 1)
                if start is not None and abs((c.get("start_s") or 0.0) - start) <= 0.021
            ),
            n,
        )
        values.append(
            AdviceComparisonValue(
                cycle=number, value=round(float(sample["value"]), 2), start_s=start, end_s=end
            )
        )
    if len(values) < 2 or len({v.cycle for v in values}) != len(values):
        return None
    motion = profile.get("motion") or {}
    out = AdviceComparison(
        feature=key,
        label=str(metric.get("label") or key),
        unit=unit,
        kind=kind,
        arm=str(metric.get("arm_side") or (motion.get("arm_followed") if with_arm else "") or ""),
        values=values,
        typical=round(float(median([v.value for v in values])), 2),
        metric_key=key,
        status=str(metric.get("status") or ""),
        domain=domains.METRIC_DOMAIN.get(key, ""),
    )
    rows = [{"cycle": k, "trusted": c.get("trusted")} for k, c in enumerate(cycles, 1)]
    _flag_and_say(out, profile, rows, None, "for one full cycle" if key == "cycle_duration" else "")
    if out.flagged_cycle is not None and out.status == "limited":
        why = str(metric.get("why_limited_or_unavailable") or "").strip()
        out.caveats.append(
            "This measurement is marked limited in this clip" + (f": {why}" if why else ".")
        )
    return out


def comparison_for(refs: list[str], profile: dict) -> AdviceComparison | None:
    """The comparison behind a statement: the first thing it cites that can be compared
    cycle by cycle. One of the twelve measurements is compared from its own stored values;
    anything else from the motion profile's per-cycle features."""
    for ref in refs:
        key = ref.replace("[", ".").replace("]", "").split(".")[-1]
        if key == "stroke_rate":
            key = "cycle_duration"
        found = compare_metric(key, profile) if key in METRICS else None
        if found is None:
            feature = ALIASES.get(key, key)
            found = compare(feature, profile) if feature in FEATURES else None
        if found is not None:
            return found
    return None


def all_metric_comparisons(profile: dict) -> dict:
    """The cycle-by-cycle comparison of every measurement that has one, for the interpreter."""
    out = {}
    for key in METRICS:
        c = compare_metric(key, profile)
        if c is None:
            continue
        out[key] = {
            "domain": c.domain,
            "status": c.status,
            "values_by_cycle": [{"cycle": v.cycle, "value": v.value} for v in c.values],
            "typical": c.typical,
            "cycle_that_stands_out": c.flagged_cycle,
            "its_value": c.flagged_value,
            "difference_from_typical": c.difference,
            "reasons_to_doubt_it": c.caveats,
        }
    return out


# ---------- observations: a measured difference shown without a recommendation ----------

# How a feature is named in an observation's title, and whether the title names the arm.
NOUNS: dict[str, tuple[str, bool]] = {
    "front_phase_s": ("reach-to-catch time", True),
    "catch_to_mid_pull_s": ("catch-to-mid-pull time", True),
    "mid_pull_to_exit_s": ("time from mid-pull to the end of the followed pull", True),
    "cycle_duration_s": ("stroke cycle time", False),
    "elbow_angle_at_mid_pull_deg": ("elbow angle at mid-pull", True),
    "min_elbow_angle_in_cycle_deg": ("smallest elbow angle in the pull", True),
    "wrist_deepest_below_shoulder": ("hand depth in the pull", True),
    "wrist_furthest_ahead_of_shoulder": ("reach ahead of the shoulder", True),
    "head_ahead_of_shoulder": ("head position ahead of the shoulders", False),
    "hip_below_shoulder_line": ("hip position against the shoulder line", False),
}
# What a difference in one direction could mean for the movement. Only where the meaning
# follows from the definition of the value; a possibility, never a finding.
COULD_MEAN: dict[tuple[str, bool], str] = {
    ("front_phase_s", True): "the arm stayed extended longer before it began to pull",
    ("front_phase_s", False): "the arm began to pull sooner after reaching forward",
    ("cycle_duration_s", True): "that stroke cycle was slower than the others",
    ("cycle_duration_s", False): "that stroke cycle was quicker than the others",
    ("cycle_duration", True): "that stroke cycle was slower than the others",
    ("cycle_duration", False): "that stroke cycle was quicker than the others",
}
# An observation is shown only when one cycle differs from the others at least this many
# times as much as the others differ among themselves (or than the measurement's own
# uncertainty, whichever is larger). A choice about what is worth a swimmer's attention,
# made here and nowhere else: it is not a threshold for a fault, and nothing is diagnosed
# from it. Smaller differences stay in the measurements. There is no limit on how many
# observations a clip may have: one per underlying measurement that passes.
NOTED_MIN_RATIO = 2.0
NO_CHANGE = "No technique change is recommended from this measurement alone."


def _strength(c: AdviceComparison, profile: dict) -> float:
    """How far the flagged value is from the others, in units of how much they vary."""
    rest = [v.value for v in c.values if not v.flagged]
    scale = max(max(rest) - min(rest), _floor(c.kind, profile), 1e-9)
    return abs(c.difference or 0.0) / scale


def candidates(profile: dict) -> list[tuple[float, AdviceComparison]]:
    """Every comparison in which one cycle stands out clearly enough to be an observation,
    strongest first, one per underlying measurement. Where one of the twelve measurements
    and a per-cycle feature describe the same movement, the measurement is the one kept."""
    best: dict[str, tuple[int, float, AdviceComparison]] = {}
    found = [(1, compare_metric(k, profile)) for k in METRICS]
    found += [
        (0, compare(f, profile))
        for f in FEATURES
        if f in NOUNS and family_of(f) not in MEASURED_FAMILIES
    ]
    for is_metric, c in found:
        if c is None or c.flagged_cycle is None:
            continue
        strength = _strength(c, profile)
        if strength < NOTED_MIN_RATIO:
            continue
        family = family_of(c.feature)
        if family not in best or (is_metric, strength) > best[family][:2]:
            best[family] = (is_metric, strength, c)
    return sorted(
        ((s, c) for _, s, c in best.values()), key=lambda item: (-item[0], item[1].feature)
    )


def noted(profile: dict, exclude: set[str] | frozenset[str] = frozenset()) -> list[AdviceNoted]:
    """The measured differences to show as observations: every cycle value that stands out
    clearly, strongest first, one per underlying measurement. `exclude` are the families a
    kept suggestion already shows. Empty when no cycle stands out clearly enough, which is
    the usual case for a steady swimmer: nothing is made up to fill the page."""
    out = []
    for _, c in candidates(profile):
        if family_of(c.feature) in exclude:
            continue
        if c.metric_key:
            _, _, noun, with_arm = METRICS[c.metric_key]
        else:
            noun, with_arm = NOUNS[c.feature]
        more = (c.difference or 0.0) > 0
        word = (
            ("longer" if more else "shorter")
            if c.kind == "elapsed"
            else ("larger" if more else "smaller")
        )
        who = f"{c.arm}-arm " if (with_arm and c.arm) else ""
        possibility = COULD_MEAN.get((c.feature, more), "")
        could = (
            f"It could mean {possibility} in cycle {c.flagged_cycle}."
            if possibility
            else "It is a difference between your own stroke cycles, in one cycle."
        )
        if c.caveats:
            could += " Tracking uncertainty means it is not confirmed that you moved differently."
        else:
            could += " One cycle does not show a habit."
        out.append(
            AdviceNoted(
                id=f"n{len(out) + 1}",
                title=f"One {who}{noun} was measured {word} than the others",
                comparison=c,
                could_mean=could,
                conclusion=NO_CHANGE,
                domain=c.domain,
                metric_key=c.metric_key,
            )
        )
    return out
