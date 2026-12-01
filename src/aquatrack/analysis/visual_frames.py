"""The pictures a model is shown of one swim (advice 1.7): a time-ordered sample of the
original video frames, chosen by code.

    stroke cycles + pose (where the swimmer is) -> a plan of frames (which, why, in what order)
        -> the frames themselves, cut out around the swimmer and scaled down, as JPEGs

What is sent is the picture as filmed: nothing is drawn on it. Three kinds of frames:

  * sequences: for a few stroke cycles spread over the swim, frames through the recovery and
    reach and, closer together, through the catch and the pull. A movement can only be
    judged from frames that follow each other, so these are consecutive in time.
  * a kick burst: a handful of frames a fraction of a second apart, because the kick is
    faster than the stroke.
  * overviews: the whole picture at a few moments, so that the surroundings (the surface,
    other swimmers, the lane) are seen at least once.

Every frame keeps its video frame number and its time. The model refers to frames by their
id ("F07"); the checks accept only ids that were sent (analysis/advice.py).

The number of frames and their size are a budget, not a constant: see `Budget` and
docs/VISION_COACHING.md for what they cost.
"""

import math
import os
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from aquatrack.analysis.problem_frames import PoseView

VISUAL_VERSION = "1.0"
DEFAULT_MAX_IMAGES = 36
HARD_MAX_IMAGES = 96  # whatever the environment says
DEFAULT_MAX_SIDE = 768  # pixels, of the longer side of each picture sent
DEFAULT_DETAIL = "high"
JPEG_QUALITY = 82
SEQUENCE_CYCLES = 3  # stroke cycles shown as sequences
RECOVERY_STEPS = 5  # frames from the start of a cycle to the reach
KICK_FRAMES = 5
KICK_STEP_S = 1 / 15
OVERVIEWS = 4
BODY = slice(0, 17)  # the body's own points among the 133
CROP_ASPECT = 16 / 9


@dataclass(frozen=True)
class Budget:
    """How many pictures are sent and how large. `max_images` 0 switches the pictures off."""

    max_images: int = DEFAULT_MAX_IMAGES
    max_side: int = DEFAULT_MAX_SIDE
    detail: str = DEFAULT_DETAIL

    @classmethod
    def from_env(cls) -> "Budget":
        def number(name: str, default: int) -> int:
            try:
                return int(os.environ.get(name) or default)
            except ValueError:
                return default

        if os.environ.get("AQUATRACK_ADVICE_VISION", "on").strip().lower() in ("off", "0", "no"):
            return cls(max_images=0)
        detail = os.environ.get("AQUATRACK_ADVICE_IMAGE_DETAIL") or DEFAULT_DETAIL
        return cls(
            max_images=max(
                0, min(number("AQUATRACK_ADVICE_MAX_IMAGES", DEFAULT_MAX_IMAGES), HARD_MAX_IMAGES)
            ),
            max_side=max(256, min(number("AQUATRACK_ADVICE_IMAGE_SIDE", DEFAULT_MAX_SIDE), 2048)),
            detail=detail if detail in ("low", "high", "auto", "original") else DEFAULT_DETAIL,
        )


@dataclass
class Planned:
    """One frame of the plan: which analysed frame, and why it was chosen."""

    i: int  # index into the analysed frames of the pose
    kind: str  # "sequence" | "kick" | "overview"
    sequence: str  # "C2" (cycle 2), "K" (kick burst), "O" (overviews)
    cycle: int | None = None
    phase: str = ""  # what the code knows about the moment; "" when nothing


@dataclass
class VisualFrame:
    id: str  # "F01"..., in time order
    frame_index: int  # video frame number
    t_s: float
    kind: str
    sequence: str
    cycle: int | None
    phase: str
    crop: tuple[float, float, float, float]  # x0, y0, x1, y1 as 0-1 of the picture
    width: int = 0
    height: int = 0
    jpeg: bytes = b""

    def ref(self) -> dict:
        """What is stored and told to the model about this frame (never the picture)."""
        return {
            "id": self.id,
            "frame_index": self.frame_index,
            "t_s": round(self.t_s, 3),
            "kind": self.kind,
            "sequence": self.sequence,
            "cycle": self.cycle,
            "phase": self.phase,
            "crop": [round(v, 4) for v in self.crop],
        }


@dataclass
class VisualPackage:
    frames: list[VisualFrame] = field(default_factory=list)
    budget: Budget = field(default_factory=Budget)
    note: str = ""  # why there are no pictures, when there are none

    def refs(self) -> list[dict]:
        return [f.ref() for f in self.frames]

    def estimated_tokens(self, multiplier: float = 1.2) -> int:
        """Input tokens the pictures cost with 32-pixel patches (OpenAI's documented rule for
        the gpt-6 family; the multiplier is the one documented for gpt-6-astra)."""
        return sum(
            math.ceil(math.ceil(f.width / 32) * math.ceil(f.height / 32) * multiplier)
            for f in self.frames
        )


def _nearest(view: PoseView, t: float) -> int:
    return int(np.argmin(np.abs(view.timestamps_s - t)))


def plan(view: PoseView, motion: dict, clip: dict, budget: Budget) -> list[Planned]:
    """Which frames to show, in time order, within the budget. Deterministic."""
    n = len(view.timestamps_s)
    if n == 0 or budget.max_images <= 0:
        return []
    start = float(clip.get("swim_start_s") or view.timestamps_s[0])
    end = float(clip.get("swim_end_s") or view.timestamps_s[-1])
    cycles = [c for c in (motion.get("cycles") or []) if c.get("trusted")] or list(
        motion.get("cycles") or []
    )
    picked: dict[int, Planned] = {}

    def add(t: float, kind: str, sequence: str, cycle=None, phase: str = "") -> None:
        i = _nearest(view, t)
        if i not in picked or (phase and not picked[i].phase):
            picked[i] = Planned(i, kind, sequence, cycle, phase)

    # Sequences come first in the budget: they are what movement can be read from.
    room = budget.max_images
    kick = min(KICK_FRAMES, max(0, room // 6))
    overviews = min(OVERVIEWS, max(1, room // 8))
    # Several cycles matter more than many frames of one: with a small budget each
    # sequence gets fewer frames of the recovery before a cycle is given up.
    events = 4  # reach, catch, mid-pull, end of the pull
    target = min(SEQUENCE_CYCLES, len(cycles))
    available = max(0, room - kick - overviews)
    while target > 1 and available // target < events + 1:
        target -= 1
    wanted = target if target and available >= events + 1 else 0
    steps = max(1, min(RECOVERY_STEPS, available // max(wanted, 1) - events))
    if wanted:
        which = sorted({round(k * (len(cycles) - 1) / max(wanted - 1, 1)) for k in range(wanted)})
        for k in which:
            c = cycles[k]
            number, name = c.get("cycle"), f"C{c.get('cycle')}"
            ev = c.get("events_of_closing_pull") or {}
            t0, t1 = float(c["start_s"]), float(c["end_s"])
            reach = ev.get("reach_s")
            until = float(reach) if reach is not None and t0 < reach < t1 else t1
            # from the mid-pull that starts the cycle through the push, the exit, the
            # recovery over the water (not seen from below) and the entry, to the reach
            for s in range(steps):
                t = t0 + (until - t0) * s / steps
                add(t, "sequence", name, number, "mid-pull" if s == 0 else "")
            for key, phase in (
                ("reach_s", "reach"),
                ("catch_begins_s", "catch"),
                ("wrist_mid_pull_s", "mid-pull"),
                ("pull_followed_until_s", "end of the pull that was followed"),
            ):
                if ev.get(key) is not None:
                    add(float(ev[key]), "sequence", name, number, phase)
    # The kick: frames close together, where no sequence already is, mid-swim.
    if kick:
        centre = (start + end) / 2
        for k in range(kick):
            add(centre + (k - kick // 2) * KICK_STEP_S, "kick", "K")
    # Overviews, and whatever is left of the budget, spread over the swim.
    left = max(0, budget.max_images - len(picked))
    spread = max(overviews, left) if left else 0
    for k in range(spread):
        t = start + (end - start) * (k + 0.5) / spread
        i = _nearest(view, t)
        if i not in picked and len(picked) < budget.max_images:
            picked[i] = Planned(
                i, "overview" if k % max(spread // overviews, 1) == 0 else "spread", "O"
            )
    out = sorted(picked.values(), key=lambda p: p.i)
    if len(out) > budget.max_images:  # never over the budget: thin the spread, then the rest
        keep = [p for p in out if p.kind != "spread"][: budget.max_images]
        out = sorted(keep, key=lambda p: p.i)
    return out


def _crop(view: PoseView, i: int, whole: bool) -> tuple[float, float, float, float]:
    """The part of the picture shown: all of it, or a window around the swimmer wide enough
    to keep the water around them (and the surface above, when it is in the picture)."""
    if whole:
        return (0.0, 0.0, 1.0, 1.0)
    pts = view.xy[i, BODY]
    # the pose model's own points that the cleanup kept (`confidence` here is on another
    # scale than the raw scores, so it is not what decides)
    ok = view.observed[i, BODY] & ~np.isnan(pts[:, 0])
    if ok.sum() < 4:
        return (0.0, 0.0, 1.0, 1.0)
    x0, y0 = pts[ok].min(axis=0)
    x1, y1 = pts[ok].max(axis=0)
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    aspect = CROP_ASPECT * (view.height / view.width if view.width and view.height else 9 / 16)
    # Wide enough for hands and feet beyond the wrists and ankles, and never a tight box:
    # the water around the swimmer (and the surface above) is part of what is judged.
    # (at least 0.7 of the picture: an arm that the tracker lost at full reach is not
    # among the points, and a tighter window cut it off on the pool clip)
    w = min(1.0, max((x1 - x0) * 1.45, 0.7))
    h = min(1.0, max((y1 - y0) * 2.2, w / aspect if aspect else w))
    w = min(1.0, max(w, h * aspect))
    left = min(max(cx - w / 2, 0.0), 1.0 - w)
    top = min(max(cy - h * 0.55, 0.0), 1.0 - h)  # a little more above than below
    return (float(left), float(top), float(left + w), float(top + h))


def build(
    view: PoseView,
    motion: dict,
    clip: dict,
    video_path: str | Path | None,
    budget: Budget | None = None,
) -> VisualPackage:
    """The pictures of one swim. An unreadable video or frame gives fewer pictures, or none
    with the reason: the advice then rests on the measurements alone."""
    budget = budget or Budget.from_env()
    package = VisualPackage(budget=budget)
    if budget.max_images <= 0:
        package.note = "pictures are switched off"
        return package
    if video_path is None:
        package.note = "the video was not at hand"
        return package
    chosen = plan(view, motion, clip, budget)
    if not chosen:
        package.note = "no frame of the swim could be chosen"
        return package
    import cv2

    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        package.note = "the video could not be opened"
        return package
    try:
        for p in chosen:
            index = int(view.frame_indices[p.i])
            cap.set(cv2.CAP_PROP_POS_FRAMES, index)
            ok, img = cap.read()
            if not ok or img is None:
                continue  # a frame that cannot be read is left out, never replaced
            h, w = img.shape[:2]
            crop = _crop(view, p.i, whole=p.kind == "overview")
            x0, y0, x1, y1 = (
                round(crop[0] * w),
                round(crop[1] * h),
                round(crop[2] * w),
                round(crop[3] * h),
            )
            part = img[y0:y1, x0:x1]
            if part.size == 0:
                part, crop = img, (0.0, 0.0, 1.0, 1.0)
            ph, pw = part.shape[:2]
            scale = budget.max_side / max(ph, pw)
            if scale < 1:
                part = cv2.resize(
                    part,
                    (max(1, round(pw * scale)), max(1, round(ph * scale))),
                    interpolation=cv2.INTER_AREA,
                )
            ok, buf = cv2.imencode(".jpg", part, [cv2.IMWRITE_JPEG_QUALITY, JPEG_QUALITY])
            if not ok:
                continue
            package.frames.append(
                VisualFrame(
                    id="",
                    frame_index=index,
                    t_s=float(view.timestamps_s[p.i]),
                    kind=p.kind,
                    sequence=p.sequence,
                    cycle=p.cycle,
                    phase=p.phase,
                    crop=crop,
                    width=part.shape[1],
                    height=part.shape[0],
                    jpeg=buf.tobytes(),
                )
            )
    finally:
        cap.release()
    for k, f in enumerate(package.frames, 1):
        f.id = f"F{k:02d}"
    if not package.frames:
        package.note = "no frame of the video could be read"
    return package


def describe(frame: VisualFrame) -> str:
    """The line of text that goes with a picture."""
    parts = [frame.id, f"t={frame.t_s:.2f} s"]
    if frame.cycle is not None:
        parts.append(f"stroke cycle {frame.cycle}")
    if frame.phase:
        parts.append(f"moment found by the tracking: {frame.phase}")
    parts.append(
        {
            "sequence": f"sequence {frame.sequence}: consecutive frames of one cycle",
            "kick": "kick burst K: frames 1/15 s apart",
            "overview": "the whole picture",
            "spread": "between the sequences",
        }.get(frame.kind, frame.kind)
    )
    if frame.kind != "overview" and frame.crop != (0.0, 0.0, 1.0, 1.0):
        parts.append("cut out around the swimmer")
    return " | ".join(parts)
