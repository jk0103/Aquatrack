"""Still frames from the swimmer's own video for the suggestions of an Advice document.

A finding the coaching model saw is shown on the frames it cited (frames 1.4), marked since
frames 1.5 with the pose model's points where usable and the coaching model's own points where
not (analysis/frame_annotations.py). For a measured suggestion the model chooses no frame and
no coordinate: it cites
values of the motion profile (`evidence_refs`, checked when the advice was built); code here
turns the first citation it knows how to show into moments of the stroke that the analysis
itself timed (reach, catch begins, hand under the shoulder, the cycle's own mid-pull), picks
the cycles whose values differ most, and reads the joints from that frame's own pose. The
times a suggestion names are only used to prefer the cycles they fall in.

What is drawn is what the pose model placed in that frame: the few joints the suggestion is
about, the lines between them, an angle as pictured, and the path a joint took. Nothing
ideal, corrected or interpolated is drawn. A joint the analysis does not stand behind (the
arm outside a followed underwater pull, the far arm, the legs) is marked unverified and the
frames are labelled "estimated" or "exploratory". A suggestion whose citation cannot be shown
in a still frame, or for which no frame passes the checks, gets no frames and says why; the
suggestion's text is unaffected.

Rules: docs/ADVICE_FRAMES.md.
"""

import re
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from aquatrack.analysis import advice_evidence, frame_annotations, joint_checks, motion_profile
from aquatrack.analysis.problem_frames import (
    MAX_SHIFT,
    PARTS,
    FrameReader,
    PoseView,
    joint_index,
    skeleton,
    view_of,
    write_thumb,
)
from aquatrack.contracts import (
    Advice,
    AdviceFrames,
    AdviceSuggestion,
    AnalysisResult,
    FrameArrow,
    ProblemFrame,
    RawPose,
    SuggestionFrames,
)

MAX_FRAMES_PER_SUGGESTION = 3
TIME_MATCH_S = 0.13  # a cited time this close to a cycle's event names that cycle
MOMENT_TRAIL_S = 0.32  # for a single moment: the joint's path over this long before it


@dataclass(frozen=True)
class Spec:
    """How one cited value is shown. `events`: one event of the cycle (a moment) or two (an
    interval, shown as its first and last frame). `label`: text for the last event's frame;
    {v} is the cycle's own value of the feature, {a} the angle pictured, {n} the cycle."""

    part: str  # arm | body | head | leg
    events: tuple[str, ...]
    labels: tuple[str, ...]
    shows: str
    angle_at: str = ""
    trail_of: str = ""
    extremes: str = "value"  # cycles are compared by their "value" or, for legs, "none"
    plain: tuple[str, ...] = ()  # the labels when the number they would state is missing
    # What the cycle's value is, in words that say what kind of number it is ("0.83 s after
    # reach"): shown beside the frame's video time so the two cannot be confused.
    measure: str = ""


ARM_PATH = "wrist"
SPECS: dict[str, Spec] = {
    "front_phase_s": Spec(
        "arm",
        ("reach", "catch"),
        ("Reach: the interval starts here", "Catch {v:.2f} s after reach"),
        "The moment of full reach and the moment the catch begins, in the cycles where the "
        "time between them differed most.",
        trail_of=ARM_PATH,
        plain=("Full reach", "Catch begins"),
        measure="{v:.2f} s after reach",
    ),
    "catch_to_mid_pull_s": Spec(
        "arm",
        ("catch", "mid"),
        ("Catch: the interval starts here", "Under the shoulder {v:.2f} s later"),
        "From the start of the catch to the hand passing under the shoulder, in the cycles "
        "where that took the most and the least time.",
        angle_at="elbow",
        trail_of=ARM_PATH,
        plain=("Catch begins", "Hand under the shoulder"),
        measure="{v:.2f} s after the catch began",
    ),
    "mid_pull_to_exit_s": Spec(
        "arm",
        ("open_mid", "open_exit"),
        ("Hand under the shoulder", "Pull followed {v:.2f} s further"),
        "From the hand passing under the shoulder to where the pull could still be followed.",
        angle_at="elbow",
        trail_of=ARM_PATH,
        plain=("Hand under the shoulder", "End of the followed pull"),
    ),
    "elbow_angle_at_mid_pull_deg": Spec(
        "arm",
        ("start",),
        ("Elbow {a:.0f}° at mid-pull",),
        "The arm at the same moment of different cycles: the upper arm pointing straight down.",
        angle_at="elbow",
        trail_of=ARM_PATH,
        plain=("Arm at mid-pull",),
    ),
    "min_elbow_angle_in_cycle_deg": Spec(
        "arm",
        ("min_elbow",),
        ("Most bent elbow: {a:.0f}°",),
        "The frame of each cycle where the elbow was bent most during the followed pull.",
        angle_at="elbow",
        trail_of=ARM_PATH,
        plain=("Most bent elbow",),
    ),
    "wrist_deepest_below_shoulder": Spec(
        "arm",
        ("mid",),
        ("Hand under the shoulder",),
        "The hand passing under the shoulder, the deepest part of the pull, in different cycles.",
        angle_at="elbow",
        trail_of=ARM_PATH,
    ),
    "wrist_furthest_ahead_of_shoulder": Spec(
        "arm",
        ("reach",),
        ("Full reach",),
        "The hand at its furthest forward before the pull, in different cycles.",
    ),
    # A whole stroke cycle runs from one mid-pull to the next: its two ends are shown, so
    # that the frames picture the cycle time and not some part of the stroke within it.
    "cycle_duration_s": Spec(
        "arm",
        ("start", "end"),
        ("Mid-pull: the cycle starts here", "Next mid-pull {v:.2f} s later"),
        "One whole stroke cycle, from one mid-pull to the next, in the cycles that took the "
        "longest and the shortest time. This is the time of the whole cycle, not of one "
        "part of the stroke.",
        trail_of=ARM_PATH,
        plain=("Mid-pull: start of cycle {n}", "Next mid-pull: end of cycle {n}"),
        measure="{v:.2f} s for the whole cycle",
    ),
    "hip_below_shoulder_line": Spec(
        "body",
        ("start",),
        ("Body line, cycle {n}",),
        "The line from shoulder to hip (and ankle, where it is seen) at the same moment of "
        "different cycles.",
    ),
    "head_ahead_of_shoulder": Spec(
        "head",
        ("start",),
        ("Head and trunk, cycle {n}",),
        "The head against the line of the trunk at the same moment of different cycles.",
    ),
    # The measurements themselves (advice 1.5): pictured at the moment they are read, with
    # the cycle's own stored value named beside the frame, never drawn as a number of ours.
    "body_line_angle": Spec(
        "body",
        ("start",),
        ("Body line, cycle {n}",),
        "The line from shoulder to hip to ankle at the same moment of different cycles.",
    ),
    "leg_line_angle": Spec(
        "body",
        ("start",),
        ("Legs against the trunk, cycle {n}",),
        "Where the hip-to-ankle line lies against the line of the trunk, at the same moment "
        "of different cycles. This is the position of the legs, not the kick.",
    ),
    "head_height": Spec(
        "head",
        ("start",),
        ("Head and trunk, cycle {n}",),
        "The head against the line of the trunk at the same moment of different cycles.",
    ),
    "catch_forearm_angle": Spec(
        "arm",
        ("catch",),
        ("Forearm at the catch",),
        "The arm at the moment the catch begins, in different cycles.",
        trail_of=ARM_PATH,
    ),
    "knee_angle_range_deg": Spec(
        "leg",
        ("knee_min", "knee_max"),
        ("Knee {a:.0f}° as pictured", "Knee {a:.0f}° as pictured"),
        "The most and the least bent knee the pose model drew in one cycle. Leg positions are "
        "not a verified measurement.",
        angle_at="knee",
        extremes="none",
        plain=("Knee as pictured", "Knee as pictured"),
    ),
}
# Metric keys and other profile fields that are shown the same way as a feature above.
ALIASES = {
    "cycle_duration": "cycle_duration_s",
    "stroke_rate": "cycle_duration_s",
    "rhythm_variation": "cycle_duration_s",
    "cycle_count": "cycle_duration_s",
    "pull_depth": "wrist_deepest_below_shoulder",
    "pull_path_variation": "wrist_deepest_below_shoulder",
    "elbow_angle_min": "min_elbow_angle_in_cycle_deg",
    "body_line_vs_picture_horizontal_deg": "hip_below_shoulder_line",
    "ankle_below_hip_line": "knee_angle_range_deg",
}
# What a citation is worth as a picture: a timing rhythm says least, so it is used last.
LAST_RESORT = ("cycle_duration_s",)


def feature_of(suggestion: AdviceSuggestion) -> str:
    """The value that is shown in the frames: the one the finding's own numbers are of
    (its comparison), else the first cited value that can be shown; "" when none can.

    Before frames 1.4 a rhythm citation was a last resort, so a finding about whole-cycle
    times was pictured by another value it happened to cite second (seen 2026-12-01: cycle
    times of cycles 2 and 7 stated, catch-to-mid-pull frames of cycles 1 and 6 shown)."""
    if suggestion.comparison is not None:
        own = ALIASES.get(suggestion.comparison.feature, suggestion.comparison.feature)
        if own in SPECS:
            return own
    found = []
    for ref in suggestion.evidence_refs:
        key = ref.rsplit(".", 1)[-1]
        key = ALIASES.get(key, key)
        if key in SPECS and key not in found:
            found.append(key)
    found.sort(key=lambda k: k in LAST_RESORT)
    return found[0] if found else ""


# ---------- the cycles and their events, as frame numbers of the pose ----------


@dataclass
class Cycle:
    number: int  # 1-based, as the motion profile numbers them
    start: int
    end: int
    trusted: bool
    events: dict[str, int]
    values: dict[str, float | None]


def cycles_of(strokes, motion: dict, arm: str) -> list[Cycle]:
    """The followed arm's cycles in the order the motion profile lists them, each with the
    frames of its events and its own value of every per-cycle feature."""
    pulls = strokes.pulls.get(arm, [])
    by_reach = {p.reach: n for n, p in enumerate(pulls)}
    series = motion.get("cycle_to_cycle") or {}
    out = []
    # Every cycle of the arm: a measurement is compared over all of them, and the cycle
    # that stands out may be a later one than the profile's motion paths cover.
    listed = [c for c in strokes.cycles if c.arm == arm]
    for n, c in enumerate(listed):
        events = {"start": int(c.start), "end": int(c.end)}
        if c.reach in by_reach:
            k = by_reach[c.reach]
            closing = pulls[k]
            events |= {
                "reach": int(closing.reach),
                "catch": int(closing.start),
                "mid": int(round(closing.mid)),
            }
            if k > 0:
                events |= {
                    "open_mid": int(round(pulls[k - 1].mid)),
                    "open_exit": int(pulls[k - 1].exit),
                }
        values = {}
        for key, s in series.items():
            per = (s or {}).get("per_cycle") or []
            values[key] = per[n] if n < len(per) else None
        out.append(Cycle(n + 1, int(c.start), int(c.end), bool(c.trusted), events, values))
    return out


# ---------- choosing ----------


def _joint_extreme(view: PoseView, cycle: Cycle, side: str, part: str, lowest: bool) -> int | None:
    """The frame of a cycle where the pictured angle of `part` is smallest (or largest),
    among frames whose joints are usable."""
    best, at = None, None
    for i in range(cycle.start, min(cycle.end, len(view.timestamps_s))):
        sk = skeleton(view, i, side, part, angle_at=PARTS[part][1])
        if sk is None or sk.angle_deg is None:
            continue
        if part == "arm" and not all(j.verified for j in sk.joints):
            continue  # the most bent elbow is only read inside a followed pull
        if best is None or (sk.angle_deg < best if lowest else sk.angle_deg > best):
            best, at = sk.angle_deg, i
    return at


def _event_frame(view: PoseView, cycle: Cycle, event: str, side: str) -> int | None:
    if event == "min_elbow":
        return _joint_extreme(view, cycle, side, "arm", lowest=True)
    if event == "knee_min":
        return _joint_extreme(view, cycle, side, "leg", lowest=True)
    if event == "knee_max":
        return _joint_extreme(view, cycle, side, "leg", lowest=False)
    return cycle.events.get(event)


def _numbers_stand(spec: Spec, step: int, sk) -> bool:
    """A frame whose label states an arm angle must have that arm verified: an angle is not
    read from points the analysis does not stand behind. (Leg angles are only ever shown as
    exploratory, "as pictured".)"""
    if spec.part != "arm" or "{a" not in spec.labels[step]:
        return True
    return all(j.verified for j in sk.joints)


def _checks_pass(view: PoseView, i: int, side: str, sk) -> bool:
    """Frames 1.6: none of the drawn points is suspect by the anatomy and time checks."""
    names = [j.name for j in sk.joints]
    return all(c.status == "usable" for c in joint_checks.check_pose(view, i, side, names).values())


def _frame(
    view: PoseView,
    spec: Spec,
    cycle: Cycle,
    feature: str,
    side: str,
    step: int,
    suggestion: AdviceSuggestion,
) -> ProblemFrame | None:
    """One frame for event number `step` of the spec in this cycle, or None when the joints
    it is about cannot be used at that moment (2 frames either side may stand in)."""
    at = _event_frame(view, cycle, spec.events[step], side)
    if at is None:
        return None
    first = _event_frame(view, cycle, spec.events[0], side) if step else None
    fps = 1.0 / max(float(np.median(np.diff(view.timestamps_s))), 1e-6)
    sk, i = None, at
    for d in (0, 1, -1, 2, -2)[: 2 * MAX_SHIFT + 1]:
        i = at + d
        if not 0 <= i < len(view.timestamps_s):
            continue
        trail_from = first if first is not None else i - round(MOMENT_TRAIL_S * fps)
        sk = skeleton(
            view,
            i,
            side,
            spec.part,
            angle_at=spec.angle_at,
            trail_of=spec.trail_of,
            trail_from=max(int(trail_from), 0) if spec.trail_of else None,
        )
        if sk is not None and _numbers_stand(spec, step, sk) and _checks_pass(view, i, side, sk):
            break
        sk = None
    if sk is None:
        return None
    value = cycle.values.get(feature)
    template = spec.labels[step]
    if ("{v" in template and value is None) or ("{a" in template and sk.angle_deg is None):
        template = spec.plain[step] if step < len(spec.plain) else "This moment"
    label = template.format(v=value or 0.0, a=sk.angle_deg or 0.0, n=cycle.number)
    target = spec.angle_at or (spec.trail_of or PARTS[spec.part][-1])
    point = next((j for j in sk.joints if j.name == target), sk.joints[-1])
    x, y = point.at
    dy = -0.2 if y > 0.32 else 0.2
    lx = min(max(x + (-0.08 if x > 0.5 else 0.08), 0.14), 0.86)
    conf = float(min(view.confidence[i, joint_index(side, j.name)] for j in sk.joints))
    return ProblemFrame(
        item_id=suggestion.id,
        t_s=round(float(view.timestamps_s[i]), 3),
        frame_index=int(view.frame_indices[i]),
        cycle_index=cycle.number,
        cycle_start_s=round(float(view.timestamps_s[cycle.start]), 3),
        cycle_end_s=round(float(view.timestamps_s[min(cycle.end, len(view.timestamps_s) - 1)]), 3),
        width=view.width,
        height=view.height,
        arrows=[
            FrameArrow(
                joint=f"{side} {point.name}",
                to=(x, y),
                label_at=(round(lx, 4), round(min(max(y + dy, 0.08), 0.92), 4)),
                label=" ".join(label.split()[:6]),
            )
        ],
        joint_confidence=round(conf, 3),
        skeleton=sk,
        caption=label if label.startswith("Cycle") else f"Cycle {cycle.number}: {label}",
        role=("start", "end")[step] if len(spec.events) == 2 else "",
    )


def _cited(cycle: Cycle, spec: Spec, view: PoseView, times: list[float]) -> bool:
    """Whether one of the times the suggestion names is at one of the moments this spec
    would show for this cycle. (Any event would not do: the pull that closes one cycle is
    within a few frames of the start of the next.)"""
    marks = [
        float(view.timestamps_s[cycle.events[e]])
        for e in spec.events
        if e in cycle.events and cycle.events[e] < len(view.timestamps_s)
    ]
    if not marks:  # a moment found inside the cycle (most bent elbow): anywhere in it
        lo = float(view.timestamps_s[cycle.start])
        hi = float(view.timestamps_s[min(cycle.end, len(view.timestamps_s) - 1)])
        return any(lo <= t < hi for t in times)
    return any(abs(t - m) <= TIME_MATCH_S for t in times for m in marks)


def frames_for(
    suggestion: AdviceSuggestion, view: PoseView, cycles: list[Cycle], side: str
) -> SuggestionFrames:
    """The frames of one suggestion: chosen by code from the value it cites."""
    feature = feature_of(suggestion)
    out = SuggestionFrames(suggestion_id=suggestion.id, feature=feature)
    if not feature:
        out.empty_reason = "no_frame_rule"
        return out
    spec = SPECS[feature]
    out.shows = spec.shows
    comparison = suggestion.comparison
    if comparison is not None and ALIASES.get(comparison.feature, comparison.feature) != feature:
        comparison = None  # the frames picture another value than the one compared
    flagged = comparison.flagged_cycle if comparison else None
    compared = {v.cycle: v.value for v in comparison.values} if comparison else {}

    def val(c: Cycle) -> float | None:
        """The cycle's value of what is pictured: the comparison's own where there is one
        (the same number the finding states), else the motion profile's series."""
        return compared[c.number] if c.number in compared else c.values.get(feature)

    usable = [c for c in cycles if c.trusted]
    if not usable:
        out.empty_reason = "no_cycles"
        return out

    def build(cycle: Cycle, steps: tuple[int, ...]) -> list[ProblemFrame]:
        made = [_frame(view, spec, cycle, feature, side, s, suggestion) for s in steps]
        # An interval is its two ends: one of them alone would show nothing.
        return [] if any(f is None for f in made) else made

    every = tuple(range(len(spec.events)))
    last = (len(spec.events) - 1,)
    frames: list[ProblemFrame] = []
    if spec.extremes == "none":
        # One cycle's own extremes (the legs): the first cycle that has them.
        for cycle in usable:
            frames = build(cycle, every)
            if frames:
                break
    else:
        # Cycles the suggestion's own times fall in are preferred, when there are enough.
        named = [c for c in usable if _cited(c, spec, view, suggestion.times_s)]
        pool = named if len(named) >= 2 else usable
        valued = [c for c in pool if val(c) is not None]
        ranked = sorted(valued or pool, key=lambda c: (val(c) or 0.0, c.number))
        if flagged is not None and any(c.number == flagged for c in usable):
            # The comparison the card states: the cycle that stands out in full, then the
            # cycle closest to the typical value, so the frames show the same two numbers.
            out_cycle = next(c for c in usable if c.number == flagged)
            others = [c for c in usable if c.number != flagged and val(c) is not None]
            others.sort(key=lambda c: (abs(val(c) - comparison.typical), c.number))
            order = [out_cycle, *others[:1]]
            ranked = [*reversed(others), out_cycle]
        else:
            # The cycle with the largest value in full, then the smallest for comparison; a
            # third (the middle one) only for single moments, where there is room for it.
            order = [ranked[-1], ranked[0]] if len(ranked) > 1 else ranked[:1]
            if len(spec.events) == 1 and len(ranked) > 2:
                order.append(ranked[len(ranked) // 2])
        tried: set[int] = set()
        for n, cycle in enumerate(order + [c for c in reversed(ranked) if c not in order]):
            if cycle.number in tried or len(frames) >= MAX_FRAMES_PER_SUGGESTION:
                continue
            tried.add(cycle.number)
            got = build(cycle, every if not frames else last)
            if not got and n < len(order):
                continue
            frames += got[: MAX_FRAMES_PER_SUGGESTION - len(frames)]
            if len({f.cycle_index for f in frames}) >= (3 if len(spec.events) == 1 else 2):
                break
    frames.sort(key=lambda f: f.t_s)
    out.frames = frames[:MAX_FRAMES_PER_SUGGESTION]
    if not out.frames:
        out.empty_reason = "no_trusted_frame"
        return out
    _say_what_is_measured(out, spec, feature, cycles, comparison)
    if spec.part == "leg" or suggestion.evidence_basis == "exploratory":
        out.evidence = "exploratory"
    elif not all(j.verified for f in out.frames if f.skeleton for j in f.skeleton.joints):
        out.evidence = "estimated"
    return out


def _say_what_is_measured(out, spec: Spec, feature: str, cycles, comparison) -> None:
    """Tie each frame to the cycle's own value and, when the suggestion carries a
    comparison of this value, to the typical one: the same numbers the coaching card states.
    Only the frame that pictures the value (the last of an interval) says it."""
    by_number = {c.number: c for c in cycles}
    compared = {v.cycle: v.value for v in comparison.values} if comparison else {}

    def said(f) -> str:  # the frame's own label, which names the moment as well as the value
        label = f.arrows[0].label if f.arrows else f.measure
        return label[:1].lower() + label[1:]

    def text(f) -> str:
        # An interval's label already names its value; a single moment's does not.
        return said(f) if spec.measure else f.measure[:1].lower() + f.measure[1:]

    def named(f) -> str:
        # "Cycle 3: ..." once, also where the label itself begins with the cycle.
        said_ = text(f)
        return (
            said_[:1].upper() + said_[1:]
            if said_.lower().startswith("cycle ")
            else (f"Cycle {f.cycle_index}: {said_}")
        )

    for f in out.frames:
        if f.role == "start":
            continue
        cycle = by_number.get(f.cycle_index)
        value = compared.get(f.cycle_index, cycle.values.get(feature) if cycle else None)
        if value is None:
            continue
        if spec.measure:
            f.measure = spec.measure.format(v=value)
        elif comparison is not None:
            # A measurement with no phrase of its own: its label and the cycle's value.
            f.measure = f"{comparison.label}: {advice_evidence.fmt(value, comparison.unit)}"
        else:
            continue
        if comparison is None:
            continue
        typical = advice_evidence.fmt(comparison.typical, comparison.unit)
        if comparison.flagged_cycle == f.cycle_index:
            f.stands_out = True
            up = (comparison.difference or 0) > 0
            more = (
                ("longer" if up else "shorter")
                if comparison.kind == "elapsed"
                else ("more" if up else "less")
            )
            gap = advice_evidence.fmt(abs(comparison.difference or 0), comparison.unit)
            f.caption = f"{named(f)}, {gap} {more} than the typical {typical}"
        else:
            f.caption = f"{named(f)} (typical {typical})"
    if comparison is None or comparison.flagged_cycle is None:
        return
    shown = sorted({f.cycle_index for f in out.frames if f.cycle_index})
    others = [n for n in shown if n != comparison.flagged_cycle]
    if comparison.flagged_cycle not in shown:
        # Never let other cycles stand in silently for the one the numbers are about.
        out.shows = (
            f"Cycle {comparison.flagged_cycle}, the one that stands out, could not be "
            "pictured: its joints were not followed clearly at the moments that matter. "
            f"Shown instead: {', '.join(f'cycle {n}' for n in shown)}, for comparison only."
        )
        return
    if len(spec.events) == 2:
        out.shows = (
            f"Cycle {comparison.flagged_cycle}, the one that stands out: the start and the "
            "end of the measured interval."
            + (
                f" Cycle {others[0]}, close to the typical value: the end of its interval, "
                "for comparison."
                if others
                else ""
            )
        )
    else:
        out.shows = (
            f"Cycle {comparison.flagged_cycle} is the one that stands out"
            + (f"; cycle {others[0]} is close to the typical value" if others else "")
            + ". The same moment of each cycle is shown."
        )


def select(advice: Advice, result: AnalysisResult, view: PoseView, strokes, motion: dict):
    """Frames for every finding of an advice document (no images yet): each suggestion and
    each observation gets its own group, filed under its id, with its technique domain. A
    finding with nothing to show keeps its group, with the reason."""
    side = str(motion.get("arm_followed") or view.timing_arm or "")
    out = AdviceFrames(video_id=advice.video_id, analysis_id=advice.analysis_id)
    cycles = cycles_of(strokes, motion, side) if side in ("left", "right") else []
    findings = [(s, "recommendation", s) for s in advice.suggestions]
    # A measured difference has frames of its own, with or without a suggestion: the same
    # rules, the same cycles the comparison names.
    findings += [(_as_cited(n), "observation", n) for n in advice.noted]
    sent = {f.id: f for f in (advice.visual.frames if advice.visual else [])}
    for cited, kind, finding in findings:
        if getattr(finding, "evidence_source", "measured") != "measured" and finding.visual_frames:
            # Seen by the model: the frames it cited, marked with the pose model's points
            # where it has usable ones and the coaching model's own where it does not
            # (frames 1.5). No value is put on them.
            group = _seen_frames(finding, sent, view)
        elif side in ("left", "right"):
            group = frames_for(cited, view, cycles, side)
        else:
            group = SuggestionFrames(suggestion_id=cited.id, empty_reason="no_cycles")
        group.kind = kind
        group.domain = finding.domain
        group.metric_key = (
            finding.comparison.metric_key if getattr(finding, "comparison", None) else ""
        )
        for f in group.frames:
            f.frame_id = f"{group.suggestion_id}-{f.frame_index}"
        out.suggestions.append(group)
    return out


MAX_SEEN_FRAMES = 6  # of the frames a finding cites; the first, the last and those between
FRAME_RANGE = re.compile(r"\bF(\d{2,3})\s*[–-]\s*F?(\d{2,3})\b|\bF(\d{2,3})\b")


def named_frames(text: str, known: list[str]) -> list[str]:
    """The frame ids a sentence names, ranges ("F08–F10") written out, in order."""
    width = len(known[0]) - 1 if known else 2
    out: list[str] = []
    for start, end, single in FRAME_RANGE.findall(text or ""):
        span = range(int(start), int(end) + 1) if start else [int(single)]
        for n in span:
            fid = f"F{n:0{width}d}"
            if fid not in out:
                out.append(fid)
    return out


def _spread(frames: list, room: int) -> list:
    """Up to `room` of these, in time order, the first, the last and those between."""
    frames = sorted(frames, key=lambda f: f.t_s)
    if room <= 0:
        return []
    if len(frames) <= room:
        return frames
    if room == 1:
        return frames[:1]
    step = (len(frames) - 1) / (room - 1)
    return [frames[round(k * step)] for k in range(room)]


SEEN_SHOWS = {
    "pose_estimator": "Frames in which this was seen, marked where the pose model placed the body.",
    "gpt_generated": "Frames in which this was seen, marked where the coaching model located "
    "the body.",
    "hybrid": "Frames in which this was seen, marked from the pose model and the coaching "
    "model together.",
    "highlight": "Frames in which this was seen. No body point could be placed reliably: the "
    "part of the swimmer it is about is outlined.",
    "": "Frames of your video in which this was seen.",
}


def _seen_frames(finding, sent: dict, view: PoseView) -> SuggestionFrames:
    out = SuggestionFrames(suggestion_id=finding.id, feature="", evidence="visual")
    marks = {a.frame: a for a in getattr(finding, "annotations", []) or []}
    cited = [sent[i] for i in finding.visual_frames if i in sent]
    # The frames the model marked (its clearest, at most three asked for) are always shown;
    # then the frames the text itself names ("In F08–F10 …"), which are the ones the claim
    # is about (seen 2026-12-01: six of eleven cited frames were shown and four of those
    # were not the named ones); the others only fill what room is left.
    chosen = [f for f in cited if f.id in marks][:MAX_SEEN_FRAMES]
    named = [sent[i] for i in named_frames(finding.noticed, list(sent)) if i in sent]
    named = [f for f in named if f in cited and f not in chosen]
    chosen += _spread(named, MAX_SEEN_FRAMES - len(chosen))
    rest = [f for f in cited if f not in chosen]
    chosen += _spread(rest, MAX_SEEN_FRAMES - len(chosen))
    cited = sorted(chosen, key=lambda f: f.t_s)
    kinds = set()
    for f in cited:
        where = f"stroke cycle {f.cycle}" if f.cycle is not None else ""
        mark = marks.get(f.id)
        sk = frame_annotations.skeleton_for(view, f.frame_index, finding, mark)
        drawn = sk is not None and (len(sk.joints) >= 2 or bool(sk.regions))
        # Neither source gave points that pass the checks: a band of the swimmer instead
        # (frames 1.6), never a made-up body point.
        highlight = (
            None
            if drawn
            else frame_annotations.highlight_for(view, f.frame_index, finding, list(f.crop))
        )
        callout = frame_annotations.callout_for(
            finding, f.id, f.cycle, sk if drawn else None, mark, list(f.crop), highlight
        )
        if drawn:
            kinds.add(sk.source)
        elif highlight is not None:
            kinds.add("highlight")
        out.frames.append(
            ProblemFrame(
                item_id=finding.id,
                t_s=f.t_s,
                frame_index=f.frame_index,
                cycle_index=f.cycle or 0,
                caption=", ".join(x for x in (where, f.phase) if x),
                plain=not drawn and highlight is None and callout is None,
                focus=list(f.crop),
                skeleton=sk,
                callout=callout,
                highlight=highlight,
            )
        )
    marked = kinds - {"highlight"}
    whole = (
        "hybrid"
        if len(marked) > 1 or "hybrid" in marked
        else next(iter(marked), "highlight" if kinds else "")
    )
    out.shows = SEEN_SHOWS[whole]
    if not out.frames:
        out.empty_reason = "no_trusted_frame"
    return out


def _as_cited(note) -> AdviceSuggestion:
    """An observation in the shape the frame rules read: what it cites and its comparison."""
    return AdviceSuggestion(
        id=note.id,
        title=note.title,
        category="other",
        noticed=note.comparison.summary,
        why_it_may_matter="",
        try_this="",
        evidence_refs=[
            note.comparison.metric_key or f"motion.cycle_to_cycle.{note.comparison.feature}"
        ],
        comparison=note.comparison,
    )


def extract(
    advice: Advice,
    result: AnalysisResult,
    raw: RawPose,
    video_path: str | Path,
    out_dir: Path,
) -> tuple[AdviceFrames, dict[str, Path]]:
    """Choose the frames of every suggestion and write them as JPEGs into `out_dir`. Returns
    the document and {file name: path}. A frame that cannot be read is left out."""
    from aquatrack.analysis.metrics.cycles import analyze_strokes
    from aquatrack.analysis.processing import process

    processed = process(raw)
    strokes = analyze_strokes(processed.clean)
    view = view_of(processed, strokes, result)
    motion = motion_profile.build(processed.clean, strokes, result).get("motion") or {}
    chosen = select(advice, result, view, strokes, motion)
    if not any(s.frames for s in chosen.suggestions):
        return chosen, {}
    reader = FrameReader(video_path, view)
    files: dict[str, Path] = {}
    sizes: dict[str, tuple[int, int]] = {}
    thumbs: dict[str, str] = {}
    try:
        for group in chosen.suggestions:
            kept = []
            for f in group.frames:
                # The same video frame may serve two suggestions: it is stored once.
                name = f"{f.frame_index}.jpg"
                if name not in files:
                    encoded = reader.jpeg(f.frame_index)
                    if encoded is None:
                        continue
                    data, w, h = encoded
                    path = out_dir / name
                    path.write_bytes(data)
                    files[name] = path
                    sizes[name] = (w, h)
                    small = write_thumb(reader, f.frame_index, name, out_dir)
                    thumbs[name] = small
                    if small:
                        files[small] = out_dir / small
                w, h = sizes[name]
                update = {"image": name, "width": w, "height": h, "thumb": thumbs[name]}
                kept.append(f.model_copy(update=update))
            group.frames = kept
            if not kept and not group.empty_reason:
                group.empty_reason = "no_trusted_frame"
    finally:
        reader.close()
    return chosen, files
