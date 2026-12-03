"""Comparing a swimmer's own sessions: metric by metric, with the reasons when it can't be done.

Everything here reads stored `AnalysisResult`s only. No video, pose data or model is needed,
and nothing is stored: a comparison is recomputed from the analyses it names.

A session is ruled out as a whole only for reasons that affect every number (another stroke,
another filming angle, another distance, a clearly different effort, another kind of swim as
the swimmer described it, a clip in which the swimmer could not be followed). Otherwise each metric is decided on its own: one may be
comparable while another is not.

The outcome words are neutral: increased, decreased, no clearly measurable change,
insufficient evidence, not comparable. Nothing here says better or worse.
"""
# ruff: noqa: E501

import math
from dataclasses import dataclass, field

from aquatrack.analysis.interpretation import (
    CONTEXT_ONLY,
    DESCRIBE_AND_COMPARE,
    GEOMETRIC,
    PriorSession,
    _metric,
    _passed,
    _view_changing,
    change,
    compatibility,
)
from aquatrack.contracts import (
    AnalysisResult,
    CheckpointFollowUp,
    MetricComparison,
    MetricStatus,
    Progress,
    ProgressMetric,
    ProgressPoint,
    ProgressSeries,
    QualityGrade,
    SessionComparisonResult,
    SessionSummary,
)

# The analysis schema in which each metric got its current definition. Two analyses of
# different versions are compared on a metric only if both are at least this new: an older
# value was computed differently and there is no validated conversion.
DEFINED_SINCE = {
    "stroke_rate": "1.1",
    "cycle_duration": "1.1",
    "rhythm_variation": "1.1",
    # 1.2 left out cycles filmed at an angle, which changes what these are a median of.
    "body_line_angle": "1.2",
    "leg_line_angle": "1.2",
    "head_height": "1.2",
    "pull_depth": "1.2",
    "elbow_angle_min": "1.2",
    "catch_forearm_angle": "1.2",
    "pull_path_variation": "1.2",
}
RELATIVE = {"stroke_rate", "cycle_duration"}  # a percentage means something for these
ORDER = [
    "stroke_rate",
    "cycle_duration",
    "rhythm_variation",
    "body_line_angle",
    "leg_line_angle",
    "head_height",
    "pull_depth",
    "elbow_angle_min",
    "catch_forearm_angle",
    "pull_path_variation",
]
LABELS = {
    "stroke_rate": ("Stroke rate", "cycles/min"),
    "cycle_duration": ("Time per stroke cycle", "s"),
    "rhythm_variation": ("Rhythm variation", "%"),
    "body_line_angle": ("Body line angle", "deg"),
    "leg_line_angle": ("Legs against the trunk line", "deg"),
    "head_height": ("Head against the trunk line", "trunk lengths"),
    "pull_depth": ("Pull depth", "trunk lengths"),
    "elbow_angle_min": ("Elbow bend in the pull (2D)", "deg"),
    "catch_forearm_angle": ("Forearm angle at the catch (2D)", "deg"),
    "pull_path_variation": ("Pull path variation", "trunk lengths"),
}
MIN_SERIES_FOR_REPEAT = 2


@dataclass
class Session:
    """One analysed video of the swimmer, as read from the store."""

    video_id: str
    result: AnalysisResult
    analysis_id: str = ""
    recorded_at: str = ""
    synthetic: bool = False
    # What kind of swim the swimmer said it was (sprint / endurance / technique), from the
    # video record; falls back to the one stored with the analysis; "" when not given.
    swim_type: str = ""
    # Phase 10J: the Progress group from the video record's own entries (swim distance, stroke,
    # purpose), never from the analysis; "" with `missing` saying which entry is not there.
    group: str = ""
    group_label: str = ""
    missing: list[str] = field(default_factory=list)
    swim_distance_m: float | None = None

    @property
    def kind(self) -> str:
        return self.swim_type or self.result.session.swim_type


def _version(text: str) -> tuple[int, ...]:
    try:
        return tuple(int(x) for x in text.split("."))
    except ValueError:
        return (0,)


def summary(s: Session) -> SessionSummary:
    r = s.result
    rate = _metric(r, "stroke_rate")
    return SessionSummary(
        video_id=s.video_id,
        analysis_id=s.analysis_id,
        recorded_at=s.recorded_at,
        stroke=r.session.stroke,
        camera=r.session.camera,
        distance=r.session.distance,
        pool_length=r.session.pool_length,
        schema_version=r.schema_version,
        tracking_grade=r.quality.grade.value,
        view_status=r.coverage.view.status if r.coverage and r.coverage.view else "",
        stroke_rate=rate.value if rate else None,
        synthetic=s.synthetic,
        swim_type=s.kind,
        swim_distance_m=s.swim_distance_m,
        group=s.group,
        group_label=s.group_label,
        missing=list(s.missing),
    )


def session_reasons(now: AnalysisResult, before: AnalysisResult) -> list[str]:
    """Reasons that rule out every metric. The analysis version is not one of them: it is
    decided per metric."""
    if not now.metrics or not before.metrics:
        return [
            "One of the two analyses was made before technique measurements existed. Analyse that video again to compare it."
        ]
    return [
        r
        for r in compatibility(now, before)
        if not r.startswith("Measured with a different version")
    ]


SWIM_TYPE_TEXT = {
    "sprint": "a sprint or short-distance swim",
    "endurance": "an endurance or long-distance swim",
    "technique": "a technique practice",
}


def kind_reasons(now: Session, before: Session) -> list[str]:
    """Two swims the swimmer described as different kinds (a sprint and an endurance swim, say)
    are different tasks: their numbers do not share a line. A swim whose kind was not given is
    not ruled out by this; the other checks (stroke, view, distance, effort) still apply."""
    a, b = now.kind, before.kind
    if a and b and a != b:
        return [
            f"A different kind of swim ({SWIM_TYPE_TEXT.get(b, b)} then, "
            f"{SWIM_TYPE_TEXT.get(a, a)} now)."
        ]
    return []


def _one(key: str, now: Session, before: Session, blocked: list[str]) -> MetricComparison:
    label, unit = LABELS[key]
    a, b = _metric(now.result, key), _metric(before.result, key)
    out = MetricComparison(
        metric_key=key,
        label=label,
        unit=unit,
        state="not_comparable",
        previous=b.value if b else None,
        current=a.value if a else None,
        previous_status=b.status.value if b else "",
        current_status=a.status.value if a else "",
        previous_cycles=b.n_cycles if b else 0,
        current_cycles=a.n_cycles if a else 0,
    )
    if blocked:
        out.reasons = blocked
        return out
    if key in CONTEXT_ONLY:
        out.reasons = [
            "Arm measurements are shown for information only and are not compared between swims yet: the arm points are not reliable enough."
        ]
        return out
    if key not in DESCRIBE_AND_COMPARE:
        out.reasons = [
            "This number depends on how long the clip is, so it is not compared between swims."
        ]
        return out
    va, vb = now.result.schema_version, before.result.schema_version
    if va != vb and min(_version(va), _version(vb)) < _version(DEFINED_SINCE[key]):
        out.reasons = [
            f"This measurement was defined differently before analysis version {DEFINED_SINCE[key]} (the two swims were analysed with {vb} and {va}), and there is no validated way to convert it. Analysing the older video again would make them comparable."
        ]
        return out
    if key in GEOMETRIC and (_view_changing(now.result) or _view_changing(before.result)):
        out.reasons = [
            "The camera view changed during one of the clips, so positions and angles in the picture are not compared."
        ]
        return out
    if not _passed(a) or not _passed(b):
        out.state = "insufficient_evidence"
        for which, m in (("earlier", b), ("later", a)):
            if m is None or m.status is MetricStatus.UNAVAILABLE:
                out.reasons.append(
                    f"Not measured in the {which} swim"
                    + (f": {m.reason}" if m and m.reason else ".")
                )
            elif m.status is MetricStatus.LIMITED:
                out.reasons.append(f"Limited in the {which} swim: {m.reason}")
        return out
    c = change(key, now.result, PriorSession(video_id=before.video_id, result=before.result))
    if c is None:  # every reason above has been ruled out; be safe anyway
        out.state, out.reasons = "insufficient_evidence", ["The two values could not be compared."]
        return out
    out.change = round(c.now - c.before, 3)
    out.threshold = c.threshold
    if key in RELATIVE and c.before:
        out.relative_pct = round(100.0 * (c.now - c.before) / c.before, 1)
    out.state = (
        ("increased" if c.now > c.before else "decreased") if c.changed else "no_clear_change"
    )
    out.limitations = [
        "A difference shows that the number moved, not why, and not whether it is better.",
        "Each value comes from a few stroke cycles of one clip.",
    ]
    return out


def compare(now: Session, before: Session) -> SessionComparisonResult:
    """`before` against `now` (the later swim), metric by metric."""
    blocked = kind_reasons(now, before) + session_reasons(now.result, before.result)
    keys = [k for k in ORDER if _metric(now.result, k) or _metric(before.result, k)]
    metrics = [_one(k, now, before, blocked) for k in keys]
    moved = [m for m in metrics if m.state in ("increased", "decreased")]
    same = [m for m in metrics if m.state == "no_clear_change"]
    comparable = bool(moved or same)
    if blocked:
        text = "These two swims cannot be compared: " + " ".join(blocked)
    elif not comparable:
        text = "No measurement could be compared between these two swims. Each one says why."
    else:
        text = f"{len(moved)} measurement{'s' if len(moved) != 1 else ''} changed by more than the measurement can account for, {len(same)} showed no clearly measurable change, and {len(metrics) - len(moved) - len(same)} could not be compared."
    return SessionComparisonResult(
        previous=summary(before),
        current=summary(now),
        comparable=comparable,
        session_reasons=blocked,
        metrics=metrics,
        summary=text,
    )


# ---------- the compare page: two swims of one Progress group (Phase 10K) ----------

PURPOSE_NAME = {"sprint": "Sprint", "endurance": "Endurance", "technique": "Technique practice"}


def group_differences(now: Session, before: Session) -> list[str]:
    """Which of the swimmer's three entries (swim distance, stroke, purpose) differ between two
    swims that both have a group (`performance.group_key`: "<distance>|<Stroke>|<purpose>")."""
    (da, sa, pa), (db, sb, pb) = now.group.split("|"), before.group.split("|")
    out = []
    if da != db:
        out.append(f"Swim distance: {db} m then, {da} m now.")
    if sa != sb:
        out.append(f"Stroke: {sb} then, {sa} now.")
    if pa != pb:
        out.append(f"Purpose: {PURPOSE_NAME.get(pb, pb)} then, {PURPOSE_NAME.get(pa, pa)} now.")
    return out


def _in_group(key: str, now: Session, before: Session) -> MetricComparison:
    """One measurement of two swims of the same group, judged as Progress judges it: the same
    definition (`DEFINED_SINCE`), the same filming angle for a picture measurement (`_segment`),
    both followed well enough, both values that passed their checks; then the measurement's own
    change and threshold (`_one`, which has no effort rule)."""
    blocked: list[str] = []
    for which, s in (("earlier", before), ("later", now)):
        if s.result.quality.grade is QualityGrade.INSUFFICIENT:
            blocked.append(f"The swimmer could not be followed well enough in the {which} clip.")
    if not blocked and key in GEOMETRIC:
        cam_a = (now.result.session.camera or "").strip().lower()
        cam_b = (before.result.session.camera or "").strip().lower()
        if cam_a != cam_b:
            blocked.append(
                "Different filming angles: a position or angle in the picture is not compared."
            )
    return _one(key, now, before, blocked)


def compare_in_group(now: Session, before: Session) -> SessionComparisonResult:
    """`before` against `now` (the later swim) on the compare page (Phase 10K). Two swims of one
    Progress group (the swimmer's swim distance, stroke and purpose, `performance.group_key`, as
    the video records name them now) are never ruled out as a whole: no clip distance, camera or
    stroke-rate rule. Each measurement says whether it can be compared and why not. Swims of
    different groups, or one missing an entry, are shown side by side with what differs or is
    missing, and nothing is compared. The checkpoint follow-up keeps `compare`."""
    keys = [k for k in ORDER if _metric(now.result, k) or _metric(before.result, k)]
    if not now.group or not before.group:
        missing = []
        for which, s in (("earlier", before), ("later", now)):
            if s.missing:
                missing.append(f"The {which} swim: {', '.join(m.lower() for m in s.missing)}.")
        state, reasons = "incomplete", missing or ["A swim's details are not complete."]
        text = "One of these swims is missing a detail, so it is in no group yet and nothing is compared. Add it, then compare again."
    elif now.group != before.group:
        state, reasons = "different", group_differences(now, before)
        text = "These two swims are in different groups, so nothing is compared: " + " ".join(
            reasons
        )
    else:
        state, reasons, text = "same", [], ""
    if state != "same":
        metrics = [_one(k, now, before, [f"Not compared: {r}" for r in reasons]) for k in keys]
    else:
        metrics = [_in_group(k, now, before) for k in keys]
    moved = [m for m in metrics if m.state in ("increased", "decreased")]
    same = [m for m in metrics if m.state == "no_clear_change"]
    comparable = bool(moved or same)
    if state == "same":
        if not metrics:
            text = "These two swims are in the same group, but neither has technique measurements to compare."
        elif not comparable:
            text = "These two swims are in the same group, but no measurement can be compared between them yet. Each one says why."
        else:
            text = f"{len(moved)} measurement{'s' if len(moved) != 1 else ''} changed by more than the measurement can account for, {len(same)} showed no clearly measurable change, and {len(metrics) - len(moved) - len(same)} could not be compared."
    return SessionComparisonResult(
        previous=summary(before),
        current=summary(now),
        comparable=comparable,
        session_reasons=reasons,
        metrics=metrics,
        summary=text,
        group_state=state,
        group_label=now.group_label if state == "same" else "",
        group_differences=reasons if state != "same" else [],
    )


# ---------- checkpoints followed up by a later video ----------


def follow_up(checkpoints: list[dict], source: Session, now: Session) -> list[CheckpointFollowUp]:
    """What `now` says about the checkpoints stored with an earlier video's feedback."""
    comparison = compare(now, source)
    by_key = {m.metric_key: m for m in comparison.metrics}
    out = []
    for cp in checkpoints:
        cid, title = str(cp.get("id", "")), str(cp.get("title", ""))
        base = dict(
            checkpoint_id=cid,
            title=title,
            source_video_id=source.video_id,
            created_at=str(cp.get("created_at", "")),
        )
        r = now.result
        if cid == "cp.side_view":
            ok = (
                r.quality.grade is not QualityGrade.INSUFFICIENT
                and not _view_changing(r)
                and bool(r.coverage and r.coverage.camera_side.arm)
            )
            out.append(
                CheckpointFollowUp(
                    **base,
                    state="comparable_measurement_available" if ok else "cannot_evaluate",
                    explanation="This video was filmed side-on with a steady view, so its position and angle measurements can be used."
                    if ok
                    else "This video does not give a steady side view either, so the checkpoint is still open.",
                )
            )
            continue
        if cid == "cp.longer_clip":
            m = _metric(r, "cycle_duration")
            n = m.n_cycles if m else 0
            ok = n >= 6
            out.append(
                CheckpointFollowUp(
                    **base,
                    state="comparable_measurement_available" if ok else "cannot_evaluate",
                    explanation=f"This video has {n} full cycles of one arm"
                    + (
                        ", enough to look at rhythm."
                        if ok
                        else "; at least 6 are needed, so the checkpoint is still open."
                    ),
                )
            )
            continue
        keys = [k for k in cp.get("metric_keys", []) if k in by_key]
        found = [by_key[k] for k in keys]
        moved = [m for m in found if m.state in ("increased", "decreased")]
        same = [m for m in found if m.state == "no_clear_change"]
        if comparison.session_reasons:
            state, why = (
                "cannot_evaluate",
                "This video cannot be compared with the one the checkpoint came from: "
                + " ".join(comparison.session_reasons),
            )
        elif moved:
            state = "measurable_change_observed"
            why = (
                "; ".join(
                    f"{m.label.lower()} {m.state} from {m.previous:g} to {m.current:g} {m.unit}".strip()
                    for m in moved
                )
                + ". That is more than the measurement can account for. It says the number moved, not that it is better or worse."
            )
        elif same:
            state, why = (
                "no_clear_measurable_change",
                "The matching measurements differ by less than the measurement can tell apart.",
            )
        else:
            state, why = (
                "cannot_evaluate",
                "The measurements this checkpoint needs could not be compared: "
                + " ".join(dict.fromkeys(r for m in found for r in m.reasons))
                if found
                else "This video has none of the measurements the checkpoint needs.",
            )
        out.append(CheckpointFollowUp(**base, state=state, explanation=why, metrics=found))
    return out


# ---------- progress across all sessions ----------

LIMITED_NOTE = "Limited: shown for reference, not part of the line or the change."
VIEW_NOTE = (
    "The camera view changed during this clip, so this picture measurement is for reference only."
)
ANGLE_NOTE = "Filmed from different angles: picture measurements from another angle are shown but not joined or compared."
VERSION_NOTE = "Some values were measured before this measurement got its current definition: they are shown but not joined or compared."


def _finite(v: float | None) -> bool:
    return v is not None and math.isfinite(v)


def _segment(key: str, s: Session) -> str:
    """Values of one measurement that may share a line: the same definition of it and, for a
    picture measurement, the same filming angle. Nothing else (Phase 10J)."""
    since = _version(DEFINED_SINCE.get(key, "0"))
    part = "" if _version(s.result.schema_version) >= since else f"v{s.result.schema_version}"
    if key in GEOMETRIC:
        part += f"|{(s.result.session.camera or '').strip().lower()}"
    return part


def _metric_series(key: str, group: list[Session]) -> ProgressMetric | None:
    label, unit = LABELS[key]
    points, reference = [], []
    for s in group:
        if s.result.quality.grade is QualityGrade.INSUFFICIENT:
            continue  # the swimmer could not be followed: the swim is listed, adds no value
        m = _metric(s.result, key)
        if m is None or not _finite(m.value):
            continue  # not measured: no point, nothing filled in
        point = dict(
            video_id=s.video_id,
            recorded_at=s.recorded_at,
            value=m.value,
            low=m.low,
            high=m.high,
            cycles=m.n_cycles,
            segment=_segment(key, s),
        )
        if _passed(m) and not (key in GEOMETRIC and _view_changing(s.result)):
            points.append(ProgressPoint(**point))
        elif m.status is MetricStatus.LIMITED or _passed(m):
            why = VIEW_NOTE if _passed(m) else (m.reason or LIMITED_NOTE)
            reference.append(ProgressPoint(**point, status="limited", reason=why))
    if not points and not reference:
        return None
    by_id = {s.video_id: s for s in group}
    overall = None
    if points:
        # The change, first to last, within the latest segment only: points of another angle
        # or definition are never compared with these.
        latest = [p for p in points if p.segment == points[-1].segment]
        if len(latest) >= 2:
            overall = _one(key, by_id[latest[-1].video_id], by_id[latest[0].video_id], [])
    segments = {p.segment for p in points + reference}
    notes = []
    if len(segments) > 1:
        cameras = {seg.split("|")[-1] for seg in segments} if key in GEOMETRIC else set()
        notes.append(ANGLE_NOTE if len(cameras) > 1 else VERSION_NOTE)
    return ProgressMetric(
        metric_key=key,
        label=label,
        unit=unit,
        points=points,
        overall=overall,
        reference_points=reference,
        notes=notes,
    )


def build_progress(sessions: list[Session], videos: int) -> Progress:
    """Group the swimmer's analysed sessions by their swim distance, stroke and purpose, as the
    swimmer entered them (Phase 10J), oldest first. Nothing else separates sessions: not the
    stroke rate, the filming angle, the tracking grade or the analysis version. Within a group
    each measurement keeps its own checks: only values that passed them make the line, limited
    values are reference points, and values that cannot be compared (another angle for a
    picture measurement, another definition) are never joined. Nothing is interpolated."""
    ordered = sorted(sessions, key=lambda s: s.recorded_at)
    by_group: dict[str, list[Session]] = {}
    left_out: list[Session] = []
    reasons: dict[str, list[str]] = {}
    for s in ordered:
        if not s.group:
            left_out.append(s)
            reasons[s.video_id] = list(s.missing) or ["The swim's details are not complete."]
            continue
        by_group.setdefault(s.group, []).append(s)
    groups = list(by_group.values())

    series = []
    for group in groups:
        first = group[0]
        metrics = [
            m
            for key in ORDER
            if key in DESCRIBE_AND_COMPARE and (m := _metric_series(key, group)) is not None
        ]
        cameras = {(s.result.session.camera or "").strip() for s in group}
        series.append(
            ProgressSeries(
                key=first.group,
                label=first.group_label,
                stroke=first.result.session.stroke,
                camera=cameras.pop() if len(cameras) == 1 else "",
                distance=f"{first.swim_distance_m:g} m" if first.swim_distance_m else "",
                distance_m=first.swim_distance_m,
                swim_type=first.kind,
                sessions=[summary(s) for s in group],
                metrics=metrics,
            )
        )

    repeated = []
    usable = [s for s in ordered if s.result.metrics]
    changing = sum(_view_changing(s.result) for s in usable)
    if changing >= MIN_SERIES_FOR_REPEAT:
        repeated.append(
            f"The camera view changed during {changing} of your {len(usable)} analysed videos, which keeps body position from being compared. Filming side-on with a steady view would help."
        )
    short = sum(
        1
        for s in usable
        if (m := _metric(s.result, "cycle_duration")) and m.value is not None and m.n_cycles < 6
    )
    if short >= MIN_SERIES_FOR_REPEAT:
        repeated.append(
            f"{short} of your analysed videos have fewer than 6 stroke cycles of one arm, too few to look at rhythm. Longer clips would help."
        )
    weak = sum(s.result.quality.grade is QualityGrade.INSUFFICIENT for s in ordered)
    if weak >= MIN_SERIES_FOR_REPEAT:
        repeated.append(
            f"In {weak} videos the swimmer could not be followed well enough to measure anything."
        )

    baseline = not any(len(g) >= 2 for g in groups)
    if not ordered:
        note = "No analysed videos yet."
    elif baseline:
        note = "One swim so far in each group. A group is your swim distance, stroke and purpose: another swim of the same three continues its line."
    else:
        note = "A group is your swim distance, stroke and purpose. Only values that passed their checks make the line; a change means a number moved by more than the measurement can account for, not that it is better."
    return Progress(
        videos=videos,
        analyzed=len(ordered),
        baseline=baseline,
        series=series,
        not_in_any_series=[summary(s) for s in left_out],
        not_included_reasons=reasons,
        repeated_limitations=repeated,
        note=note,
    )
