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
        "Head against the trunk line",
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


def _fmt(value: float, unit: str) -> str:
    if unit == "°":
        return f"{value:.0f}°"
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
        feature=feature, label=label, unit=unit, kind=kind, arm=arm, values=values, typical=typical
    )
    # Below the profile's own stated uncertainty a difference is not one: a few video frames
    # for a time, the 90th-percentile angle noise, two point errors for a distance.
    noise = motion.get("uncertainty") or {}
    angles = noise.get("angle_noise_deg_typical_and_90th_percentile") or [0.0, 0.0]
    floor = {
        "elapsed": MIN_FRAMES * float(noise.get("timing_resolution_s") or 0.0),
        "angle": float(angles[-1]),
        "distance": 2 * float(noise.get("point_noise_trunk_lengths") or 0.0),
    }[kind]
    if len(values) >= 3:
        far = max(values, key=lambda v: abs(v.value - typical))
        rest = [v.value for v in values if v is not far]
        rest_typical = round(float(median(rest)), 2)
        difference = round(far.value - rest_typical, 2)
        # Stands out: further from the others' typical value than the others are spread.
        if abs(difference) > (max(rest) - min(rest)) and abs(difference) > floor:
            far.flagged = True
            out.typical = rest_typical
            out.flagged_cycle, out.flagged_value, out.difference = far.cycle, far.value, difference
            out.caveats = _caveats(far.cycle, rows, events)
    who = f"the {arm} arm" if arm else "the arm"
    count = len(values)
    if out.flagged_cycle is None:
        lo, hi = _fmt(min(numbers), unit), _fmt(max(numbers), unit)
        out.summary = (
            f"Across the {count} measured stroke cycles {label.lower()} was {lo} to {hi} "
            f"(typical {_fmt(typical, unit)}). No single cycle stands out from the others."
        )
        return out
    rest = [v.value for v in values if not v.flagged]
    lo, hi = _fmt(min(rest), unit), _fmt(max(rest), unit)
    span = lo if lo == hi else f"{lo} to {hi}"
    more = (
        ("longer" if out.difference > 0 else "shorter")
        if kind == "elapsed"
        else ("more" if out.difference > 0 else "less")
    )
    if kind == "elapsed":
        out.summary = (
            f"In {count - 1} of the {count} measured stroke cycles {who} took {span} {phrase}. "
            f"In cycle {out.flagged_cycle} it took {_fmt(out.flagged_value, unit)}: "
            f"{_fmt(abs(out.difference), unit)} {more} than the typical "
            f"{_fmt(out.typical, unit)}."
        )
    else:
        out.summary = (
            f"In {count - 1} of the {count} measured stroke cycles {label.lower()} was {span}. "
            f"In cycle {out.flagged_cycle} it was {_fmt(out.flagged_value, unit)}: "
            f"{_fmt(abs(out.difference), unit)} {more} than the typical "
            f"{_fmt(out.typical, unit)}."
        )
    return out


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
    "head_ahead_of_shoulder": ("head position against the trunk line", False),
    "hip_below_shoulder_line": ("hip position against the shoulder line", False),
}
# What a difference in one direction could mean for the movement. Only where the meaning
# follows from the definition of the value; a possibility, never a finding.
COULD_MEAN: dict[tuple[str, bool], str] = {
    ("front_phase_s", True): "the arm stayed extended longer before it began to pull",
    ("front_phase_s", False): "the arm began to pull sooner after reaching forward",
    ("cycle_duration_s", True): "that stroke cycle was slower than the others",
    ("cycle_duration_s", False): "that stroke cycle was quicker than the others",
}
# An observation is shown only when one cycle differs from the others at least this many
# times as much as the others differ among themselves (or than the measurement's own
# uncertainty, whichever is larger). A choice about what is worth a swimmer's attention,
# made here and nowhere else: it is not a threshold for a fault, and nothing is diagnosed
# from it. Smaller differences stay in the measurements.
NOTED_MIN_RATIO = 2.0
MAX_NOTED = 1
NO_CHANGE = "No technique change is recommended from this measurement alone."


def _strength(c: AdviceComparison, profile: dict) -> float:
    """How far the flagged value is from the others, in units of how much they vary."""
    rest = [v.value for v in c.values if not v.flagged]
    noise = (profile.get("motion") or {}).get("uncertainty") or {}
    angles = noise.get("angle_noise_deg_typical_and_90th_percentile") or [0.0, 0.0]
    floor = {
        "elapsed": MIN_FRAMES * float(noise.get("timing_resolution_s") or 0.0),
        "angle": float(angles[-1]),
        "distance": 2 * float(noise.get("point_noise_trunk_lengths") or 0.0),
    }[c.kind]
    scale = max(max(rest) - min(rest), floor, 1e-9)
    return abs(c.difference or 0.0) / scale


def noted(profile: dict, exclude: set[str] | frozenset[str] = frozenset()) -> list[AdviceNoted]:
    """The measured differences to show as observations: the cycle values that stand out
    most clearly, strongest first, at most `MAX_NOTED`. `exclude` are the features a kept
    suggestion already shows. Empty when no cycle stands out clearly enough, which is the
    usual case for a steady swimmer: nothing is made up to fill the page."""
    found = []
    for feature in FEATURES:
        if feature in exclude or feature not in NOUNS:
            continue
        c = compare(feature, profile)
        if c is None or c.flagged_cycle is None:
            continue
        strength = _strength(c, profile)
        if strength >= NOTED_MIN_RATIO:
            found.append((strength, feature, c))
    found.sort(key=lambda item: (-item[0], item[1]))
    out = []
    for n, (_, feature, c) in enumerate(found[:MAX_NOTED], 1):
        noun, with_arm = NOUNS[feature]
        more = (c.difference or 0.0) > 0
        word = (
            ("longer" if more else "shorter")
            if c.kind == "elapsed"
            else ("larger" if more else "smaller")
        )
        who = f"{c.arm}-arm " if (with_arm and c.arm) else ""
        possibility = COULD_MEAN.get((feature, more), "")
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
                id=f"n{n}",
                title=f"One {who}{noun} was measured {word} than the others",
                comparison=c,
                could_mean=could,
                conclusion=NO_CHANGE,
            )
        )
    return out
