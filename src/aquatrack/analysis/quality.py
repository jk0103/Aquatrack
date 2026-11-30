"""Quality report for a processed pose: what was seen, what was estimated, what was lost.

The grade comes only from the measured data below, never from the kind of video. Known
limits of a filming angle or stroke are reported separately as `filming_limitations`.

The grade is about tracking only: was one swimmer followed, and were the joints placed. It
says nothing about whether the stroke cycles were all found or whether a given metric can be
trusted; those are separate levels in `AnalysisCoverage` (see `pipeline`).
"""

import numpy as np

from aquatrack.analysis.metrics.cycles import SECTION_MAX_GAP_S
from aquatrack.analysis.pose.wholebody import LEFT_FOOT, LEFT_HAND, RIGHT_FOOT, RIGHT_HAND
from aquatrack.contracts import (
    BoxSource,
    JointState,
    ProcessedPose,
    QualityGrade,
    QualityReport,
    RawPose,
    SessionInfo,
    TrackingQuality,
)

BODY_JOINTS = [
    "nose", "left_eye", "right_eye", "left_ear", "right_ear",
    "left_shoulder", "right_shoulder", "left_elbow", "right_elbow",
    "left_wrist", "right_wrist", "left_hip", "right_hip",
    "left_knee", "right_knee", "left_ankle", "right_ankle",
]  # fmt: skip
LIMBS = list(range(5, 17))
TRUNK = [5, 6, 11, 12]
PARTS = {
    "head": [0, 1, 2, 3, 4],
    "trunk": TRUNK,
    "arms": [7, 8, 9, 10],
    "legs": [13, 14, 15, 16],
    "hands": [*LEFT_HAND, *RIGHT_HAND],
    "feet": [*LEFT_FOOT, *RIGHT_FOOT],
}

# A frame has a valid pose when the trunk is anchored and most limb joints are usable.
VALID_MIN_TRUNK = 3  # of 4 shoulder and hip points
VALID_MIN_LIMBS = 8  # of 12 limb joints

# Grade criteria (engineering baseline, see docs/POSE_PROCESSING.md). All must hold for GOOD.
GOOD_MIN_VALID_PCT = 80.0
GOOD_MIN_TRUNK_PCT = 80.0
GOOD_MIN_ARMS_PCT = 60.0
GOOD_MAX_OTHER_SWIMMER_PCT = 5.0
# Any of these makes the grade INSUFFICIENT.
INSUFFICIENT_MAX_VALID_PCT = 40.0
INSUFFICIENT_MIN_VALID_S = 2.0


# The detector's box is taken to be cut by the picture when it ends this close to the left or
# right edge, as a share of the picture's width. A tolerance for where the detector draws the
# edge of a body that runs out of the picture, not a quality threshold: on the clip where
# this was found (2026-11-30, a swimmer leaving the frame while the model went on drawing her
# limbs with high scores) 22% to 66% of frames are cut for any tolerance from 1 px to 2%,
# against none at all on three of the four reference clips.
EDGE_TOLERANCE = 0.01


def out_of_picture(raw: RawPose) -> np.ndarray:
    """(frames,) bool: the swimmer's box reaches the left or right edge of the picture.

    A swimmer lies along the picture, so a box cut at the side means the head and arms or
    the legs are partly outside it. The pose model still returns every joint there, often
    with a high score: a score is not visibility. Top and bottom are left alone: an arm
    recovering through the surface at the top of an underwater picture is normal."""
    if not raw.has_boxes:
        return np.zeros(len(raw), dtype=bool)
    width = raw.meta.width
    with np.errstate(invalid="ignore"):
        cut = (raw.boxes[:, 0] <= EDGE_TOLERANCE * width) | (
            raw.boxes[:, 2] >= (1 - EDGE_TOLERANCE) * width
        )
    return cut & np.isfinite(raw.boxes).all(axis=1)


def subject_uncertain(raw: RawPose, pose: ProcessedPose) -> bool:
    """Did the box move between people while more than one was in the picture? Then the
    frames followed need not all show the same swimmer, whichever of them was kept."""
    return len(pose.meta.segments) > 1 and bool((raw.candidates >= 2).any())


def _pct(mask: np.ndarray) -> float:
    return round(100.0 * float(mask.mean()), 1) if mask.size else 0.0


def filming_limitations(session: SessionInfo) -> list[str]:
    notes = []
    camera, stroke = session.camera.lower(), session.stroke.lower()
    if camera.startswith("underwater") or camera == "":
        notes.append(
            "Side view: the arm and leg farther from the camera are often hidden behind the body."
        )
        notes.append("Body rotation cannot be measured from a side view.")
    else:
        notes.append(
            f"The {session.camera} view has not been validated yet. Above the surface, splash "
            "and the waterline often hide most of the body."
        )
    if stroke and stroke != "freestyle":
        notes.append("Stroke timing has only been checked on freestyle so far.")
    return notes


def swim_window(raw: RawPose, pose: ProcessedPose) -> tuple[int, int] | None:
    """First and last analysed frame of the longest stretch in which the detector has the
    target swimmer in the picture, bridging gaps up to `SECTION_MAX_GAP_S`.

    Deliberately taken from the detector's boxes and not from where the pose came out
    usable: a frame in which the swimmer was found but the pose failed is inside the window
    and counts against the tracking, so the window cannot be made to look good by leaving
    out its own failures. What it leaves out is the part of a clip with nobody to follow
    (a camera starting above the water, the pool before the swimmer arrives) and frames of
    other people. A swimmer the detector misses for longer than the gap splits the window:
    that part is then not judged, which the whole-clip figures still show."""
    from aquatrack.analysis.processing import frame_boxes

    seen = np.isfinite(frame_boxes(raw)).all(axis=1)
    for s in pose.meta.segments:
        if not s.accepted:
            seen[s.start : s.end + 1] = False
    frames = np.nonzero(seen)[0]
    if len(frames) == 0:
        return None
    fps = pose.meta.fps
    max_gap = max(1, round(SECTION_MAX_GAP_S * fps)) if fps else 1
    breaks = np.nonzero(np.diff(frames) > max_gap)[0]
    starts = np.concatenate([[0], breaks + 1])
    ends = np.concatenate([breaks, [len(frames) - 1]])
    longest = int(np.argmax(frames[ends] - frames[starts]))
    return int(frames[starts[longest]]), int(frames[ends[longest]])


def changes_between(pose: ProcessedPose, first: int, last: int) -> int:
    """Places where the box moved from one run of frames to another with both runs touching
    the frames `first` to `last`: the run left ends at or after `first` and the run entered
    starts at or before `last`. A run that begins long after the previous one ended (the
    swimmer coming into an empty picture) is not a change near those frames."""
    runs = pose.meta.segments
    return sum(
        before.end >= first and after.start <= last
        for before, after in zip(runs[:-1], runs[1:], strict=True)
    )


def build_quality_report(
    raw: RawPose,
    pose: ProcessedPose,
    reliable_cycles: int,
    session: SessionInfo,
    total_frames: int,
    cycles: tuple[int, int] | None = None,
) -> QualityReport:
    """`cycles` is the frames from the first to the last stroke cycle found. The grade is
    judged on the swim window (`swim_window`): frames before the swimmer comes into the
    picture or after they leave it are not tracking failures, and what happens in them
    cannot touch a measurement. Everything inside the window counts as before. With nobody
    detected the whole clip is judged."""
    n = len(pose)
    window = swim_window(raw, pose)
    usable = np.isin(pose.state, (JointState.OBSERVED, JointState.INTERPOLATED))
    limb_state = pose.state[:, LIMBS]
    valid = (usable[:, TRUNK].sum(axis=1) >= VALID_MIN_TRUNK) & (
        usable[:, LIMBS].sum(axis=1) >= VALID_MIN_LIMBS
    )
    # A frame where part of the swimmer is outside the picture is not a whole pose, however
    # confidently the missing part was drawn.
    cut = out_of_picture(raw)
    valid &= ~cut
    fps = pose.meta.fps

    longest, run = 0, 0
    for ok in valid:
        run = 0 if ok else run + 1
        longest = max(longest, run)

    other = np.zeros(n, dtype=bool)
    for s in pose.meta.segments:
        if not s.accepted:
            other[s.start : s.end + 1] = True
    recorded = raw.has_boxes
    tracking = TrackingQuality(
        recorded=recorded,
        identity_breaks=max(0, len(pose.meta.segments) - 1),
        other_swimmer_pct=_pct(other),
    )
    if recorded:
        tracking.detected_pct = _pct(raw.box_source == BoxSource.DETECTED)
        tracking.carried_pct = _pct(raw.box_source == BoxSource.CARRIED)
        tracking.no_box_pct = _pct(raw.box_source == BoxSource.NONE)
        tracking.multiple_people_pct = _pct(raw.candidates >= 2)
        tracking.cut_off_pct = _pct(cut)
        tracking.subject_uncertain = subject_uncertain(raw, pose)

    valid_pct = _pct(valid)
    parts = {name: _pct(usable[:, idx]) for name, idx in PARTS.items()}

    # What the grade is judged on: the swim window when there is one.
    lo, hi = window if window else (0, n - 1)
    swim = slice(lo, hi + 1)
    judged_valid = _pct(valid[swim])
    judged_parts = {name: _pct(usable[swim][:, idx]) for name, idx in PARTS.items()}
    judged_other = _pct(other[swim])
    valid_seconds = float(valid[swim].sum()) / fps if fps else 0.0
    several = recorded and bool((raw.candidates >= 2).any())
    # A change of person inside the window, or within one bridged gap of its ends (the
    # window itself bridges gaps of that length, so the swim may reach that far).
    reach = max(1, round(SECTION_MAX_GAP_S * fps)) if fps else 1
    near = changes_between(pose, lo - reach, hi + reach) if several else 0
    inside = changes_between(pose, cycles[0], cycles[1]) if (several and cycles) else 0
    if window:
        tracking.swim_valid_pose_pct = judged_valid
        tracking.swim_cut_off_pct = _pct(cut[swim])
        tracking.swim_other_swimmer_pct = judged_other
        tracking.person_changes_near_swim = near
        tracking.person_changes_in_cycles = inside
    where = "of the swim's frames" if window and (lo > 0 or hi < n - 1) else "of frames"

    reasons: list[str] = []
    if judged_valid < INSUFFICIENT_MAX_VALID_PCT:
        reasons.append(
            f"Only {judged_valid:.0f}% {where} have a usable pose "
            f"(under {INSUFFICIENT_MAX_VALID_PCT:.0f}%)."
        )
    if valid_seconds < INSUFFICIENT_MIN_VALID_S:
        reasons.append(
            f"Only {valid_seconds:.1f} s of usable pose (under {INSUFFICIENT_MIN_VALID_S:.0f} s)."
        )
    if reasons:
        grade = QualityGrade.INSUFFICIENT
    else:
        checks = [
            (
                judged_valid >= GOOD_MIN_VALID_PCT,
                f"{judged_valid:.0f}% {where} have a usable pose",
            ),
            (
                judged_parts["trunk"] >= GOOD_MIN_TRUNK_PCT,
                f"shoulders and hips placed {judged_parts['trunk']:.0f}%",
            ),
            (
                judged_parts["arms"] >= GOOD_MIN_ARMS_PCT,
                f"elbows and wrists placed {judged_parts['arms']:.0f}%",
            ),
            (
                judged_other <= GOOD_MAX_OTHER_SWIMMER_PCT,
                f"{judged_other:.0f}% {where} followed someone else",
            ),
        ]
        if near:
            checks.append(
                (
                    False,
                    f"the box moved between people {near} time{'s' if near != 1 else ''} "
                    "during the swim or right at its ends with more than one person in the "
                    "picture, so it is not certain one swimmer was followed throughout"
                    + (
                        ""
                        if inside or not cycles
                        else " (none of them inside the stroke cycles that were measured)"
                    ),
                )
            )
        failed = [text for ok, text in checks if not ok]
        grade = QualityGrade.LIMITED if failed else QualityGrade.GOOD
        reasons = (
            [f"Below the bar for a good clip: {text}." for text in failed]
            if failed
            else [f"Meets every criterion: {'; '.join(text for _, text in checks)}."]
        )

    away = tracking.identity_breaks - near
    if several and away > 0:
        reasons.append(
            f"The box also moved between people {away} time{'s' if away != 1 else ''} away "
            "from the swim (before the swimmer came into the picture or after they left "
            "it): that does not touch the measurements."
        )
    if cut[swim].any():
        reasons.append(
            f"In {_pct(cut[swim]):.0f}% {where} the swimmer reached the left or right edge of the "
            "picture, so part of the body was outside it: those frames are not counted as a "
            "usable pose and nothing is measured in them."
        )

    return QualityReport(
        total_frames=total_frames,
        analyzed_frames=n,
        frames_with_swimmer=int(np.isfinite(raw.keypoints[:, 0, 0]).sum()),
        valid_pose_frames=int(valid.sum()),
        valid_pose_pct=valid_pct,
        swim_valid_pose_pct=tracking.swim_valid_pose_pct,
        observed_pct=_pct(limb_state == JointState.OBSERVED),
        interpolated_pct=_pct(limb_state == JointState.INTERPOLATED),
        rejected_pct=_pct(limb_state == JointState.REJECTED),
        missing_pct=_pct(limb_state == JointState.MISSING),
        per_joint_coverage={name: _pct(usable[:, i]) for i, name in enumerate(BODY_JOINTS)},
        body_part_coverage=parts,
        longest_missing_s=round(longest / fps, 2) if fps else 0.0,
        tracking=tracking,
        reliable_stroke_cycles=reliable_cycles,
        grade=grade,
        grade_reasons=reasons,
        filming_limitations=filming_limitations(session),
    )
