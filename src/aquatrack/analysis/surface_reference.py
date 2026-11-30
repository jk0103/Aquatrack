"""A level reference at the swimmer's own position, from the pool's lane-parallel lines.

Why. `horizon.py` takes the picture's long straight lines and uses the median of their
angles as "level". That is right for a camera that looks square onto the lane. When the
camera turns to follow the swimmer, lines that run along the pool are no longer parallel in
the picture: they meet in a vanishing point, those above the camera (the lane rope, which
floats on the water surface) tilting one way and those below it (the lines on the floor)
the other. Their median then moves with the mix of lines that happen to be found, and the
"level" wanders (16 degrees through one pool clip, 2026-12-01) although nothing rolled.

What is done here. Per sampled frame the long line segments are found as before, and one
point is fitted through which they all pass (the vanishing point of the lane direction; at
infinity when they are parallel). A line along the pool at the swimmer's position points
from the swimmer to that point: that direction is level there, in the plane parallel to the
water surface, whatever the camera's roll and turn. It is accepted only when the segments
agree on one point, come from lines far enough apart to fix it, and the result is steady
over time; otherwise there is no reference from this module and the caller keeps what it
had.

What it is not. The water surface itself (the mirror seen from below, broken by ripples) is
not detected: no line is taken to be the surface. The reference rests on the lane rope and
the floor lines being parallel to the pool, which holds in a pool and nowhere else. It is
an experimental reference, reported beside the existing measurement and never in its place
(contracts.SurfaceReference).
"""

from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np

from aquatrack.analysis.pose.cleanup import CleanPose

SAMPLE_S = 0.25
MAX_LINE_TILT_DEG = 40  # of a segment against the picture's horizontal
MIN_LINE_LENGTH = 0.22  # of the picture's width
MIN_SEGMENTS = 3
MIN_SPREAD = 0.12  # of the picture's height, between the highest and the lowest segment
MAX_RESIDUAL_DEG = 2.5  # how far a segment may point away from the fitted point
MAX_STEP_DEG = 6.0  # between neighbouring samples, after smoothing
MAX_GAP_S = 1.0  # a reference is carried between two samples no further apart than this
MIN_CYCLE_COVERAGE = 0.8  # of a stroke cycle's frames must have a reference and a body line
MIN_CYCLES = 2
SMOOTH_SAMPLES = 5


@dataclass
class Segment:
    x1: float
    y1: float
    x2: float
    y2: float

    @property
    def length(self) -> float:
        return float(np.hypot(self.x2 - self.x1, self.y2 - self.y1))

    @property
    def angle(self) -> float:
        a = np.arctan2(self.y2 - self.y1, self.x2 - self.x1)
        return float((a + np.pi / 2) % np.pi - np.pi / 2)


def segments(frame_bgr: np.ndarray) -> tuple[list[Segment], float]:
    """Long near-horizontal line segments, in the coordinates of the picture as given, and
    the scale they were found at (for nothing but tests)."""
    height, width = frame_bgr.shape[:2]
    scale = 960 / width if width > 960 else 1.0
    gray = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2GRAY)
    if scale != 1.0:
        gray = cv2.resize(gray, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    edges = cv2.Canny(cv2.GaussianBlur(gray, (5, 5), 0), 50, 150)
    w = gray.shape[1]
    found = cv2.HoughLinesP(
        edges, 1, np.pi / 720, threshold=60, minLineLength=MIN_LINE_LENGTH * w, maxLineGap=0.04 * w
    )
    if found is None:
        return [], scale
    out = []
    for x1, y1, x2, y2 in found.reshape(-1, 4).astype(float) / scale:
        s = Segment(x1, y1, x2, y2)
        if abs(np.degrees(s.angle)) <= MAX_LINE_TILT_DEG:
            out.append(s)
    return out, scale


def vanishing_point(found: list[Segment], height: float) -> np.ndarray | None:
    """The point (homogeneous, so it may lie at infinity) that the segments' lines pass
    through, or None when they do not agree on one or cannot fix it."""
    if len(found) < MIN_SEGMENTS:
        return None
    mids = np.array([(s.y1 + s.y2) / 2 for s in found])
    if np.ptp(mids) < MIN_SPREAD * height:
        return None  # one line, or lines so close that any point fits
    lines, weights = [], []
    for s in found:
        line = np.cross([s.x1, s.y1, 1.0], [s.x2, s.y2, 1.0])
        lines.append(line / np.hypot(line[0], line[1]))
        weights.append(s.length)
    lines, weights = np.array(lines), np.array(weights)
    scale = np.array([1.0, 1.0, 1.0 / height])  # condition the fit
    keep = np.ones(len(found), bool)
    for _ in range(3):  # drop segments that are not lines along the pool, refit
        m = (lines[keep] * scale * weights[keep, None]).T @ (lines[keep] * scale)
        v = np.linalg.eigh(m)[1][:, 0] * scale
        off = np.array([_miss(s, v) for s in found])
        again = off <= MAX_RESIDUAL_DEG
        if again.sum() < MIN_SEGMENTS or np.ptp(mids[again]) < MIN_SPREAD * height:
            return None
        if (again == keep).all():
            break
        keep = again
    return v


def _miss(s: Segment, v: np.ndarray) -> float:
    """Degrees between the segment and the direction from its middle to the point."""
    return abs(np.degrees(_wrap(direction((s.x1 + s.x2) / 2, (s.y1 + s.y2) / 2, v) - s.angle)))


def _wrap(a: float) -> float:
    return float((a + np.pi / 2) % np.pi - np.pi / 2)


def direction(x: float, y: float, v: np.ndarray) -> float:
    """Angle (radians, y down, in -90..90 degrees) of the line from (x, y) to the point."""
    return _wrap(np.arctan2(v[1] - y * v[2], v[0] - x * v[2]))


@dataclass
class Reference:
    """Per analysed frame: the angle of "level" at the swimmer, in the oriented frame the
    technique angles use (mirrored like the points), NaN where there is none."""

    angles: np.ndarray  # (n,) radians
    sampled: int = 0
    found: int = 0
    wander_deg: float = 0.0  # spread of the reference over the frames that have one
    why_not: str = ""


def reference(pose: CleanPose, frames: np.ndarray, video_path: str | Path | None) -> Reference:
    """The reference for the analysed frames `frames` (indices into the pose). Frames
    without one stay NaN: nothing is carried over a gap longer than MAX_GAP_S."""
    n = len(pose)
    none = np.full(n, np.nan)
    if video_path is None:
        return Reference(none, why_not="the video was not at hand")
    every = max(1, round(SAMPLE_S * pose.fps))
    picks = frames[::every]
    if len(picks) < 4:
        return Reference(none, len(picks), why_not="too few frames of the swim")
    hips = pose.image_points()[:, [11, 12], :2].mean(axis=1) * [pose.width, pose.height]
    cap = cv2.VideoCapture(str(video_path))
    at, got = [], []
    try:
        for i in picks:
            if np.isnan(hips[i]).any():
                continue
            cap.set(cv2.CAP_PROP_POS_FRAMES, int(pose.frame_indices[i]))
            ok, frame = cap.read()
            if not ok:
                continue
            found, _ = segments(frame)
            v = vanishing_point(found, frame.shape[0])
            if v is None:
                continue
            angle = direction(hips[i][0], hips[i][1], v)
            at.append(int(i))
            got.append(-angle if pose.flipped else angle)
    finally:
        cap.release()
    if len(got) < 4:
        return Reference(
            none, len(picks), len(got), why_not="the pool's lines did not agree on a direction"
        )
    return from_samples(n, np.array(at), np.array(got), len(picks), pose.fps)


def from_samples(n: int, at: np.ndarray, got: np.ndarray, sampled: int, fps: float) -> Reference:
    """Runs of samples no further apart than MAX_GAP_S are smoothed (a rolling median: one
    frame's lines are noisy) and filled in between; a sample that jumps away from its
    neighbours is dropped, since level does not jump."""
    angles = np.full(n, np.nan)
    gap = MAX_GAP_S * fps
    kept: list[float] = []
    start = 0
    for k in range(1, len(at) + 1):
        if k < len(at) and at[k] - at[k - 1] <= gap:
            continue
        run_at, run = at[start:k], got[start:k]
        start = k
        if len(run) < 2:
            continue
        half = SMOOTH_SAMPLES // 2
        padded = np.pad(run, half, mode="edge")
        smooth = np.median(np.lib.stride_tricks.sliding_window_view(padded, 2 * half + 1), axis=1)
        steady = np.abs(np.degrees(run - smooth)) <= MAX_STEP_DEG
        if steady.sum() < 2:
            continue
        lo, hi = run_at[steady][0], run_at[steady][-1]
        angles[lo : hi + 1] = np.interp(np.arange(lo, hi + 1), run_at[steady], smooth[steady])
        kept += list(smooth[steady])
    if not kept:
        return Reference(angles, sampled, len(got), why_not="the reference was not steady")
    return Reference(angles, sampled, len(got), float(np.degrees(np.ptp(kept))))


def body_line(pose: CleanPose, ref: Reference, cycles: list) -> list[tuple[object, float, int]]:
    """Per stroke cycle with enough of a reference: the angle of the line through the
    shoulders, hips and ankles against "level" at the swimmer (degrees, positive when the
    head end is higher than the feet), as the median over the cycle's frames, with the
    frame that shows it. The same line and sign as `body_line_angle`; only the reference
    differs."""
    xy = pose.xy
    shoulders, hips = pose.shoulder_center(), pose.hip_center()
    left, right = xy[:, 15, :2], xy[:, 16, :2]
    one = np.where(np.isnan(left).any(axis=1)[:, None], right, left)
    both = ~np.isnan(left).any(axis=1) & ~np.isnan(right).any(axis=1)
    ankle = np.where(both[:, None], (left + right) / 2, one)
    usable = ~(
        np.isnan(shoulders).any(axis=1)
        | np.isnan(hips).any(axis=1)
        | np.isnan(ankle).any(axis=1)
        | np.isnan(ref.angles)
    )
    out = []
    for c in cycles:
        f = np.arange(c.start, c.end + 1)
        f = f[(f >= 0) & (f < len(pose))]
        good = f[usable[f]]
        if len(f) == 0 or len(good) < MIN_CYCLE_COVERAGE * len(f) or len(good) < 3:
            continue
        angles = []
        for k in good:
            pts = np.stack([shoulders[k], hips[k], ankle[k]])
            pts = pts - pts.mean(axis=0)
            d = np.linalg.svd(pts)[2][0]
            if d @ (shoulders[k] - ankle[k]) < 0:
                d = -d
            h = ref.angles[k]
            travel = np.array([np.cos(h), np.sin(h)])
            down = np.array([-np.sin(h), np.cos(h)])
            angles.append(np.degrees(np.arctan2(-d @ down, d @ travel)))
        angles = np.array(angles)
        middle = int(good[np.argmin(np.abs(angles - np.median(angles)))])
        out.append((c, float(np.median(angles)), middle))
    return out
