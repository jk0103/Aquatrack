"""Can a drawn body point be trusted as that body part, in that frame? (frames 1.6)

The pose model's confidence alone is not enough (seen 2026-12-02 on the pool clip: a wrist
point with full confidence lay where the elbow was, next to an elbow point ahead of the
shoulder). Each point to be drawn on a frame of a seen finding is classified here as

- "usable": it passes every check below;
- "suspect": it exists but a check fails (each failure is named in `reasons`);
- "unavailable": there is no point (the model gave none, the cleanup dropped it, it is not
  confident enough or outside the picture).

Three kinds of check, all relative to this swimmer in this clip (no ideal human proportions;
this is 2-D underwater footage, where perspective, body roll and refraction change how long a
limb looks):

1. Anatomy: each segment's length against the same segment's median over the clip's usable
   frames. Foreshortening only shortens, so a segment may look much shorter, but not far
   longer, than usual (a segment collapsed to almost nothing is one point drawn twice); a
   wrist nearer the shoulder than the elbow while the forearm looks too long is a wrist/elbow
   mix-up. Left and right points lying on top of each other are not a fault: side-on, the far
   limb is often right behind the near one (seen on the pool clip: knees in 47% of frames).
2. Time: the point in body-relative coordinates (origin the same side's shoulder or hip, scale
   the clip's median trunk length, so the camera's own movement drops out) against its
   neighbouring frames. A point that jumps away and comes back (a one-frame excursion) is
   suspect; a fast movement that keeps going is not. A point that lands where the other side's
   same joint just was, far from its own, may be a left/right swap.
3. Confidence and visibility: the pose model's own point, kept by the cleanup, confident,
   inside the picture (`problem_frames.usable_point`).

Points the coaching model placed (advice 1.9) are checked with the same anatomy and time
references (`check_generated`), but they have no confidence to read: they are checked for
where they lie on the body, how they connect, and how they sit against the pose model's own
track in the neighbouring frames.

These are engineering checks against this clip's own data, not a measure of accuracy: a
"usable" point is one nothing here argues against. Nothing in this module feeds a
measurement; it only decides what is drawn.
"""

from dataclasses import dataclass, field

import numpy as np

from aquatrack.analysis.problem_frames import (
    HEAD_POINT,
    SIDE_JOINTS,
    PoseView,
    usable_point,
)

SEGMENTS = (
    ("shoulder", "elbow"),
    ("elbow", "wrist"),
    ("shoulder", "hip"),
    ("hip", "knee"),
    ("knee", "ankle"),
)
# The point a too-long segment puts in doubt: the far end (the trunk's ends are roots).
DISTAL = {
    ("shoulder", "elbow"): "elbow",
    ("elbow", "wrist"): "wrist",
    ("hip", "knee"): "knee",
    ("knee", "ankle"): "ankle",
}
# Engineering bounds against the clip's own median length of the segment. Perspective and body
# roll shorten a segment a lot (an arm pointing at the camera), so the lower bound is loose;
# nothing makes a limb look much longer than usual, so the upper one is tighter.
MAX_LENGTH = 1.7
MIN_LENGTH = 0.25
JUMP = 0.6  # of the trunk, from one analysed frame to the next, in body-relative coordinates
RETURN = 0.5  # a jump is an excursion when the frames on either side are this close, relative
NEIGHBOURS = 2  # frames either side looked at


def _index(side: str, name: str) -> int:
    return HEAD_POINT if name == "head" else SIDE_JOINTS[side][name]


@dataclass
class Check:
    name: str
    status: str  # "usable" | "suspect" | "unavailable"
    reasons: list[str] = field(default_factory=list)


@dataclass
class Reference:
    """This clip's own sizes: the median length of each segment over the frames where both
    ends are usable (either side), and of the trunk."""

    lengths: dict[tuple[str, str], float]
    trunk: float
    size: np.ndarray  # picture width and height, so lengths are in pixels both ways

    def length(self, a: str, b: str) -> float | None:
        return self.lengths.get((a, b)) or self.lengths.get((b, a))


_REFS: dict[int, Reference] = {}


def reference(view: PoseView) -> Reference:
    key = id(view)
    if key in _REFS:
        return _REFS[key]
    size = np.array([view.width or 1, view.height or 1], dtype=float)
    lengths: dict[tuple[str, str], float] = {}
    n = len(view.timestamps_s)
    for a, b in SEGMENTS:
        found = []
        for side in ("left", "right"):
            ka, kb = _index(side, a), _index(side, b)
            for i in range(n):
                if usable_point(view, i, ka) and usable_point(view, i, kb):
                    found.append(float(np.linalg.norm((view.xy[i, ka] - view.xy[i, kb]) * size)))
        if len(found) >= 10:
            lengths[(a, b)] = float(np.median(found))
    trunk = lengths.get(("shoulder", "hip")) or float(max(size) * 0.2)
    ref = Reference(lengths=lengths, trunk=trunk, size=size)
    if len(_REFS) > 8:
        _REFS.clear()
    _REFS[key] = ref
    return ref


def _px(view: PoseView, i: int, k: int, size: np.ndarray) -> np.ndarray:
    return view.xy[i, k] * size


def body_point(view: PoseView, i: int, side: str, at_px: np.ndarray, ref: Reference, root: str):
    """A point in body-relative coordinates: from the same side's `root` (shoulder or hip),
    in units of the clip's trunk length. None when the root is not usable in that frame."""
    k = _index(side, root)
    if not usable_point(view, i, k):
        return None
    return (at_px - _px(view, i, k, ref.size)) / ref.trunk


def _root(view: PoseView, frames: list[int], side: str, name: str) -> str | None:
    """One origin for every frame compared (the camera's movement drops out only when the
    same body point is subtracted in each): the shoulder, else the hip; never the point
    itself."""
    for root in ("shoulder", "hip"):
        if root == name:
            continue
        k = _index(side, root)
        if all(usable_point(view, j, k) for j in frames):
            return root
    return None


def _anatomy(view, i, side, name, at_px, ref, points: dict[str, np.ndarray]) -> list[str]:
    reasons = []
    for a, b in SEGMENTS:
        if name not in (a, b):
            continue
        other = b if name == a else a
        if other not in points:
            continue
        usual = ref.length(a, b)
        if not usual:
            continue
        r = float(np.linalg.norm(at_px - points[other])) / usual
        if r > MAX_LENGTH and DISTAL.get((a, b)) == name:
            reasons.append(f"{a}-{b} {r:.1f}× its usual length in this clip")
        elif r < MIN_LENGTH and DISTAL.get((a, b)) == name:
            reasons.append(f"{a}-{b} collapsed to {r:.2f}× its usual length")
    if name == "wrist" and {"shoulder", "elbow"} <= set(points):
        s, e = points["shoulder"], points["elbow"]
        usual = ref.length("elbow", "wrist")
        if (
            usual
            and np.linalg.norm(at_px - s) < np.linalg.norm(e - s)
            and np.linalg.norm(at_px - e) > 1.3 * usual
        ):
            reasons.append("nearer the shoulder than the elbow with a stretched forearm")
    return reasons


def _neighbours(view, i, side, name, ref):
    """The nearest frames before and after `i` where this joint is usable, and the origin
    usable in all three: {-1: (step, position), 1: (step, position)}, root. Positions are
    body-relative."""
    k = _index(side, name)
    found = {}
    for d in (-1, 1):
        for step in range(1, NEIGHBOURS + 1):
            j = i + d * step
            if 0 <= j < len(view.timestamps_s) and usable_point(view, j, k):
                found[d] = (step, j)
                break
    root = _root(view, [i, *(j for _, j in found.values())], side, name)
    if root is None:
        return {}, None
    out = {
        d: (step, body_point(view, j, side, _px(view, j, k, ref.size), ref, root))
        for d, (step, j) in found.items()
    }
    return out, root


def _time(view, i, side, name, at_px, ref) -> list[str]:
    near, root = _neighbours(view, i, side, name, ref)
    if root is None:
        return []
    here = body_point(view, i, side, at_px, ref, root)
    reasons = []
    if -1 in near and 1 in near:
        (sb, before), (sa, after) = near[-1], near[1]
        away = min(np.linalg.norm(here - before) / sb, np.linalg.norm(here - after) / sa)
        across = np.linalg.norm(before - after) / (sb + sa)
        if away > JUMP and across < RETURN * away:
            reasons.append("jumps away from its neighbouring frames and back")
    if name not in ("head", "shoulder", "hip") and -1 in near:
        step, before = near[-1]
        other = "right" if side == "left" else "left"
        k2 = _index(other, name)
        j = i - step
        if usable_point(view, j, k2):
            theirs = body_point(view, j, side, _px(view, j, k2, ref.size), ref, root)
            own = np.linalg.norm(here - before) / step
            if theirs is not None and own > JUMP and np.linalg.norm(here - theirs) < 0.5 * own:
                reasons.append(
                    f"lands where the {other} {name} just was: a possible left/right swap"
                )
    return reasons


def check_pose(view: PoseView, i: int, side: str, names: list[str]) -> dict[str, Check]:
    """The pose model's points `names` of one side in analysed frame `i`, classified."""
    ref = reference(view)
    present: dict[str, np.ndarray] = {}
    out: dict[str, Check] = {}
    for name in names:
        k = _index(side, name)
        if usable_point(view, i, k):
            present[name] = _px(view, i, k, ref.size)
        else:
            out[name] = Check(name, "unavailable", ["no confident point from the pose model"])
    for name, at in present.items():
        reasons = _anatomy(view, i, side, name, at, ref, present)
        reasons += _time(view, i, side, name, at, ref)
        out[name] = Check(name, "suspect" if reasons else "usable", reasons)
    return out


# Where a body point can lie along the body (0 at the shoulder, 1 at the hip, in the
# direction from shoulder to hip): loose bounds that only catch a point on the wrong end.
ALONG = {"head": (-1.2, 0.5), "knee": (0.6, 3.0), "ankle": (0.9, 4.0), "foot": (0.9, 4.5)}


def _along(view, i, side, at_px, ref) -> float | None:
    ks, kh = _index(side, "shoulder"), _index(side, "hip")
    if not (usable_point(view, i, ks) and usable_point(view, i, kh)):
        return None
    s, h = _px(view, i, ks, ref.size), _px(view, i, kh, ref.size)
    axis = h - s
    norm = float(np.linalg.norm(axis))
    if norm == 0:
        return None
    return float((at_px - s) @ axis / norm**2)


def check_generated(
    view: PoseView,
    i: int | None,
    side: str,
    points: dict[str, tuple[float, float]],
    roots: dict[str, np.ndarray] | None = None,
) -> dict[str, Check]:
    """The coaching model's points (0-1 of the picture) for one frame, classified. `roots`:
    usable pose points (pixels) the generated points will be joined to (shoulder, hip)."""
    ref = reference(view)
    px = {n: np.array(p, dtype=float) * ref.size for n, p in points.items()}
    joined = {**(roots or {}), **px}
    out: dict[str, Check] = {}
    for name, at in px.items():
        reasons = []
        anatomy_names = {n: p for n, p in joined.items() if n != "hand" and n != "foot"}
        if name in ("hand", "foot"):
            base = "wrist" if name == "hand" else "ankle"
            usual = ref.length("elbow", "wrist") if name == "hand" else ref.length("knee", "ankle")
            if base in joined and usual and np.linalg.norm(at - joined[base]) > usual:
                reasons.append(f"further from the {base} than a {name} can be")
        else:
            reasons += _anatomy(view, i, side, name, at, ref, anatomy_names)
        if i is not None:
            along = _along(view, i, side, at, ref)
            lo, hi = ALONG.get(name, (-np.inf, np.inf))
            if along is not None and not lo <= along <= hi:
                reasons.append(f"on the wrong part of the body for a {name}")
            if name not in ("hand", "foot"):
                reasons += _against_track(view, i, side, name, at, ref)
        out[name] = Check(name, "suspect" if reasons else "usable", reasons)
    return out


TRACK = 0.9  # of the trunk: how far a generated point may lie from the pose model's track


def _against_track(view, i, side, name, at_px, ref) -> list[str]:
    """A generated point against the pose model's own usable points of the same joint in the
    neighbouring frames (not this frame's): far from where they put it on both sides."""
    near, root = _neighbours(view, i, side, name, ref)
    if root is None or not (-1 in near and 1 in near):
        return []
    here = body_point(view, i, side, at_px, ref, root)
    (sb, before), (sa, after) = near[-1], near[1]
    expected = before + (after - before) * sb / (sb + sa)
    spread = float(np.linalg.norm(after - before))
    if np.linalg.norm(here - expected) > TRACK + spread:
        return ["far from where the pose model placed it in the neighbouring frames"]
    return []


def segment_ok(a: str, b: str, pa: np.ndarray, pb: np.ndarray, ref: Reference) -> bool:
    """Whether a line between two drawn points is a plausible body segment."""
    usual = ref.length(a, b)
    if not usual:
        return True
    r = float(np.linalg.norm(pa - pb)) / usual
    return MIN_LENGTH <= r <= MAX_LENGTH
