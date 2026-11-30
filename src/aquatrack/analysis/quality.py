"""Quality report for a processed pose: what was seen, what was estimated, what was lost.

The grade comes only from the measured data below, never from the kind of video. Known
limits of a filming angle or stroke are reported separately as `filming_limitations`.

The grade is about tracking only: was one swimmer followed, and were the joints placed. It
says nothing about whether the stroke cycles were all found or whether a given metric can be
trusted; those are separate levels in `AnalysisCoverage` (see `pipeline`).
"""

import numpy as np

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


def build_quality_report(
    raw: RawPose,
    pose: ProcessedPose,
    reliable_cycles: int,
    session: SessionInfo,
    total_frames: int,
) -> QualityReport:
    n = len(pose)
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
    valid_seconds = float(valid.sum()) / fps if fps else 0.0

    reasons: list[str] = []
    if valid_pct < INSUFFICIENT_MAX_VALID_PCT:
        reasons.append(
            f"Only {valid_pct:.0f}% of frames have a usable pose "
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
            (valid_pct >= GOOD_MIN_VALID_PCT, f"{valid_pct:.0f}% of frames have a usable pose"),
            (
                parts["trunk"] >= GOOD_MIN_TRUNK_PCT,
                f"shoulders and hips placed {parts['trunk']:.0f}%",
            ),
            (parts["arms"] >= GOOD_MIN_ARMS_PCT, f"elbows and wrists placed {parts['arms']:.0f}%"),
            (
                tracking.other_swimmer_pct <= GOOD_MAX_OTHER_SWIMMER_PCT,
                f"{tracking.other_swimmer_pct:.0f}% of frames followed someone else",
            ),
        ]
        if tracking.subject_uncertain:
            checks.append(
                (
                    False,
                    f"the box moved between people {tracking.identity_breaks} "
                    f"time{'s' if tracking.identity_breaks != 1 else ''} with more than one "
                    "person in the picture, so it is not certain one swimmer was followed",
                )
            )
        failed = [text for ok, text in checks if not ok]
        grade = QualityGrade.LIMITED if failed else QualityGrade.GOOD
        reasons = (
            [f"Below the bar for a good clip: {text}." for text in failed]
            if failed
            else [f"Meets every criterion: {'; '.join(text for _, text in checks)}."]
        )

    if cut.any():
        reasons.append(
            f"In {_pct(cut):.0f}% of frames the swimmer reached the left or right edge of the "
            "picture, so part of the body was outside it: those frames are not counted as a "
            "usable pose and nothing is measured in them."
        )

    return QualityReport(
        total_frames=total_frames,
        analyzed_frames=n,
        frames_with_swimmer=int(np.isfinite(raw.keypoints[:, 0, 0]).sum()),
        valid_pose_frames=int(valid.sum()),
        valid_pose_pct=valid_pct,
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
