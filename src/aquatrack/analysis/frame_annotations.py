"""The marks drawn on a frame of a finding the coaching model saw (frames 1.5).

A finding the model saw in the frames is shown on those frames, marked so that the swimmer
can see which body part and which moment it is about. Every frame gets the best marks there
are for it:

- the pose model's own points where it placed usable ones (its point, kept by the cleanup,
  confident enough, inside the picture; the legs only where they look like legs);
- the coaching model's points (`AdviceSuggestion.annotations`, checked in advice.py) for the
  body points the pose model has no usable point for;
- both, point by point, when each has some ("hybrid").

Every drawn point names its source (`FrameJoint.source`) and the skeleton says which of the
three it is (`FrameSkeleton.source`). Both kinds are drawn alike: the source is kept for
correctness and review, not to rank one below the other. No angle, distance or other number
is computed from what is drawn here: the numbers stay the analysis's.

Each frame also gets one short callout: the coaching model's own for that frame when it gave
one that passed the checks, else a sentence of the finding's own stored text (the one that
names this frame, or its title). Rules: docs/ADVICE_FRAMES.md, section "Annotated frames".
"""

import re

import numpy as np

from aquatrack.analysis import claim_evidence
from aquatrack.analysis.problem_frames import (
    HEAD_POINT,
    SIDE_JOINTS,
    PoseView,
    _leg_plausible,
    usable_point,
)
from aquatrack.contracts import (
    AdviceAnnotation,
    AnnotationRegion,
    FrameCallout,
    FrameJoint,
    FrameSkeleton,
)

# Body order: the order points are listed and joined in.
ORDER = ("head", "shoulder", "elbow", "wrist", "hand", "hip", "knee", "ankle", "foot")
LINKS = (
    ("head", "shoulder"),
    ("shoulder", "elbow"),
    ("elbow", "wrist"),
    ("wrist", "hand"),
    ("shoulder", "hip"),
    ("hip", "knee"),
    ("knee", "ankle"),
    ("ankle", "foot"),
)
CHAINS = {
    "arm": ("shoulder", "elbow", "wrist"),
    "legs": ("hip", "knee", "ankle"),
    "body": ("head", "shoulder", "hip", "knee", "ankle"),
    "head": ("head", "shoulder", "hip"),
}
# Where a callout points, by what the finding is about (the first point that is drawn).
ANCHORS = {
    "arm": ("elbow", "wrist", "hand", "shoulder"),
    "legs": ("knee", "ankle", "foot", "hip"),
    "body": ("hip", "shoulder", "knee"),
    "head": ("head", "shoulder"),
}
# The parts of a limb beyond its root (shoulder or hip): drawn from one source each.
LIMBS = (("elbow", "wrist", "hand"), ("knee", "ankle", "foot"))
MAX_CALLOUT_WORDS = 24
MIN_DRAWN = 2  # a single point is not a posture


def chains_of(finding) -> list[str]:
    """Which parts of the body a finding is about, from its body part, title and domain."""
    parts = claim_evidence.claim_parts(
        {"body_part": getattr(finding, "body_part", ""), "title": getattr(finding, "title", "")}
    )
    domain = getattr(finding, "domain", "")
    out = []
    if "head" in parts:
        out.append("head")
    if "arm" in parts or (domain in ("arm_technique", "stroke_rhythm") and not out):
        out.append("arm")
    if parts & {"trunk", "hips"} or (domain == "body_position" and "head" not in out):
        out.append("body")
    if "legs" in parts or domain == "kick_leg_position":
        out.append("legs")
    return out or ["arm"]


def side_of(finding, annotation: AdviceAnnotation | None, camera_arm: str | None) -> str:
    """The side the marks are on: the model's mark's own, else the side the finding names,
    else the side facing the camera."""
    if annotation is not None and annotation.side in ("left", "right"):
        return annotation.side
    text = f"{getattr(finding, 'body_part', '')} {getattr(finding, 'title', '')}".lower()
    for side in ("left", "right"):
        if re.search(rf"\b{side}\b", text):
            return side
    return camera_arm if camera_arm in ("left", "right") else "left"


def _index(view: PoseView, frame_index: int) -> int | None:
    if len(view.frame_indices) == 0:
        return None
    i = int(np.argmin(np.abs(np.asarray(view.frame_indices) - frame_index)))
    return i if int(view.frame_indices[i]) == frame_index else None


def pose_points(view: PoseView, i: int, side: str, names: list[str]) -> dict[str, FrameJoint]:
    """The pose model's usable points among `names` in analysed frame `i`."""
    arm_ok = side == view.camera_arm and bool(
        view.supported.get(side, np.zeros(0, bool))[i : i + 1].any()
    )
    out: dict[str, FrameJoint] = {}
    for name in names:
        if name in ("hand", "foot"):
            continue  # the pose model's hand and foot points are not used for these marks
        k = HEAD_POINT if name == "head" else SIDE_JOINTS[side][name]
        if not usable_point(view, i, k):
            continue
        out[name] = FrameJoint(
            name=name,
            at=(round(float(view.xy[i, k, 0]), 4), round(float(view.xy[i, k, 1]), 4)),
            verified=(arm_ok if name in ("elbow", "wrist") else name not in ("knee", "ankle")),
            source="pose_estimator",
        )
    legs = [SIDE_JOINTS[side][n] for n in ("hip", "knee", "ankle")]
    if {"knee", "ankle"} & set(out) and not (
        {"hip", "knee", "ankle"} <= set(out) and _leg_plausible(view, i, side, legs)
    ):
        # A drawing that is plainly not a leg is not drawn as one.
        out.pop("knee", None)
        out.pop("ankle", None)
    return out


def skeleton_for(
    view: PoseView,
    frame_index: int,
    finding,
    annotation: AdviceAnnotation | None,
) -> FrameSkeleton | None:
    """The points drawn on one frame of a seen finding: the pose model's where usable, the
    coaching model's for the rest. None when fewer than two points can be drawn and the
    coaching model marked no line or area."""
    side = side_of(finding, annotation, view.camera_arm)
    chains = chains_of(finding)
    wanted = [n for n in ORDER if any(n in CHAINS[c] for c in chains)]
    generated = {p.name: p for p in (annotation.points if annotation else [])}
    names = [n for n in ORDER if n in wanted or n in generated]
    i = _index(view, frame_index)
    found = pose_points(view, i, side, names) if i is not None else {}
    for limb in LIMBS:
        # One limb is drawn from one source: where the pose model misses a point of a limb
        # that the coaching model marked (two points or more), the whole limb is the coaching
        # model's. Mixing them point by point drew zigzag arms (seen 2026-12-02 on the pool
        # clip: the pose model's "wrist" lay where the elbow was, its elbow behind the
        # shoulder). The trunk (head, shoulder, hip) keeps the pose model's usable points.
        marked = [n for n in limb if n in generated]
        missing = [n for n in limb if n in names and n not in found]
        if missing and len(marked) >= 2:
            for n in limb:
                found.pop(n, None)
    joints: list[FrameJoint] = []
    for name in names:
        if name in found:
            joints.append(found[name])
        elif name in generated:
            p = generated[name]
            joints.append(
                FrameJoint(
                    name=name, at=(p.x, p.y), verified=False, source="gpt_generated", note=p.note
                )
            )
    regions: list[AnnotationRegion] = list(annotation.regions) if annotation else []
    if len(joints) < MIN_DRAWN and not regions:
        return None
    if len(joints) < MIN_DRAWN:
        joints = []
    present = {j.name for j in joints}
    segments = [f"{a}-{b}" for a, b in LINKS if a in present and b in present]
    # The model's own joins, where they connect points that are drawn and differ from the
    # usual ones ("shoulder-hip-ankle" lines of the body are drawn as hip-ankle when asked).
    for c in annotation.connections if annotation else []:
        a, _, b = c.partition("-")
        if a in present and b in present and c not in segments and f"{b}-{a}" not in segments:
            segments.append(c)
    sources = {j.source for j in joints} | ({"gpt_generated"} if regions else set())
    source = (
        "hybrid"
        if len(sources) > 1
        else ("gpt_generated" if sources == {"gpt_generated"} else "pose_estimator")
    )
    return FrameSkeleton(
        side=side, joints=joints, segments=segments, source=source, regions=regions
    )


PLACE = re.compile(
    r"\b(?:under|below|beneath|above|over|ahead of|in front of|past|behind|toward|towards|"
    r"to|near|beside|level with|in line with)\s+the\s+\w+"
)
MEASURED = re.compile(r"\d+\.\d+|\d+\s*(?:°|degrees?|%)")
FRAME_REF = re.compile(r"\bF(\d{2,3})(?:\s*[–-]\s*F?(\d{2,3}))?\b")
SENTENCE = re.compile(r"(?<=[.!?])\s+")


def _names_frame(sentence: str, frame_id: str) -> bool:
    n = int(frame_id[1:])
    for a, b in FRAME_REF.findall(sentence):
        lo, hi = int(a), int(b or a)
        if lo <= n <= hi:
            return True
    return False


def _tidy(sentence: str) -> str:
    """A sentence of the finding without its frame ids, which the stage shows on its own."""
    s = re.sub(r"\s*\((?:[^()]*\bF\d{2,3}\b[^()]*)\)", "", sentence)  # "(F08–F10)"
    s = re.sub(r"^(?:In|At|From|Across|Through)\s+(?:frames?\s+)?F\d{2,3}[^,]*,\s*", "", s)
    s = re.sub(
        r"\s*(?:in|at|across|through)\s+(?:frames?\s+)?F\d{2,3}(?:\s*[–-]\s*F?\d{2,3})?"
        r"(?:\s*(?:,|and)\s*F?\d{2,3}(?:\s*[–-]\s*F?\d{2,3})?)*",
        "",
        s,
    )
    s = re.sub(r"\bF\d{2,3}\b", "", s)
    s = re.sub(r"\s{2,}", " ", s).strip(" ,;")
    return s[:1].upper() + s[1:] if s else ""


def callout_text(finding, frame_id: str, cycle: int | None, annotation) -> tuple[str, str]:
    """(text, source) of the callout on one frame: the model's own for this frame, else the
    sentence of the finding that names this frame (or its cycle), else its title."""
    if annotation is not None and annotation.callout:
        return annotation.callout, "model"
    sentences = [s.strip() for s in SENTENCE.split(getattr(finding, "noticed", "") or "")]
    named = [s for s in sentences if _names_frame(s, frame_id)]
    if not named and cycle:
        named = [
            s
            for s in sentences
            if re.search(rf"\bcycles?\s+(?:\d+\s*(?:,|and|to)\s*)*{cycle}\b", s, re.I)
        ]
    for s in named:
        text = _tidy(s)
        # A sentence of values belongs to the card, not on the picture.
        if text and len(text.split()) <= MAX_CALLOUT_WORDS and not MEASURED.search(text):
            return text, "finding"
    return getattr(finding, "title", "") or "", "finding"


def callout_for(
    finding,
    frame_id: str,
    cycle: int | None,
    skeleton: FrameSkeleton | None,
    annotation: AdviceAnnotation | None,
    focus: list[float],
) -> FrameCallout | None:
    text, source = callout_text(finding, frame_id, cycle, annotation)
    if not text:
        return None
    chains = chains_of(finding)
    joints = {j.name: j for j in (skeleton.joints if skeleton else [])}
    words = f"{getattr(finding, 'title', '')} {text}".lower()
    # "under the shoulder", "toward the hip": a place the part moves past, not the part
    words = PLACE.sub(" ", words)
    # The finding's own anchor points, in order (the elbow before the shoulder for an arm),
    # those its words name first.
    order = [n for c in chains for n in ANCHORS[c] if n in joints]
    order += [n for n in ORDER if n in joints and n not in order]
    named = [n for n in order if re.search(rf"\b{n}s?\b", words)]
    preferred = named + [n for n in order if n not in named]
    if preferred:
        j = joints[preferred[0]]
        side = skeleton.side if skeleton else ""
        return FrameCallout(
            text=text,
            to=j.at,
            joint=f"{side} {j.name}".strip() if j.name != "head" else "head",
            source=source,
        )
    if skeleton and skeleton.regions:
        pts = skeleton.regions[0].points
        x = sum(p.x for p in pts) / len(pts)
        y = sum(p.y for p in pts) / len(pts)
        return FrameCallout(text=text, to=(round(x, 4), round(y, 4)), source=source)
    x0, y0, x1, y1 = (focus + [0.0, 0.0, 1.0, 1.0])[:4] if len(focus) == 4 else (0, 0, 1, 1)
    return FrameCallout(
        text=text, to=(round((x0 + x1) / 2, 4), round((y0 + y1) / 2, 4)), source=source
    )
