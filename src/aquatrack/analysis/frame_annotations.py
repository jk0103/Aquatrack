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

from aquatrack.analysis import claim_evidence, joint_checks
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
    FrameHighlight,
    FrameJoint,
    FrameSkeleton,
    JointCheckRecord,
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


def pose_points(
    view: PoseView, i: int, side: str, names: list[str]
) -> tuple[dict[str, FrameJoint], dict[str, joint_checks.Check]]:
    """The pose model's points among `names` in analysed frame `i` that pass every check
    (joint_checks), and the check of each one asked for."""
    arm_ok = side == view.camera_arm and bool(
        view.supported.get(side, np.zeros(0, bool))[i : i + 1].any()
    )
    asked = [n for n in names if n not in ("hand", "foot")]  # not used for these marks
    checks = joint_checks.check_pose(view, i, side, asked)
    out: dict[str, FrameJoint] = {}
    for name in asked:
        if checks[name].status != "usable":
            continue
        k = HEAD_POINT if name == "head" else SIDE_JOINTS[side][name]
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
        for n in ("knee", "ankle"):
            if out.pop(n, None) is not None:
                checks[n] = joint_checks.Check(
                    n, "suspect", ["the leg it belongs to is not leg-shaped"]
                )
    return out, checks


AGREE = 0.25  # of the trunk: two candidates for one point this close are the same point


def skeleton_for(
    view: PoseView,
    frame_index: int,
    finding,
    annotation: AdviceAnnotation | None,
) -> FrameSkeleton | None:
    """The points drawn on one frame of a seen finding. Each candidate (the pose model's, the
    coaching model's) is checked on its own (joint_checks); where both exist and disagree,
    the one with the better support is drawn, and neither when that cannot be told; a limb is
    drawn from one source; every line is checked before it is drawn. Every decision is kept
    in `checks`. None when fewer than two points and no line or area are left."""
    side = side_of(finding, annotation, view.camera_arm)
    chains = chains_of(finding)
    wanted = [n for n in ORDER if any(n in CHAINS[c] for c in chains)]
    generated = {p.name: p for p in (annotation.points if annotation else [])}
    names = [n for n in ORDER if n in wanted or n in generated]
    i = _index(view, frame_index)
    found, pose_checks = pose_points(view, i, side, names) if i is not None else ({}, {})
    ref = joint_checks.reference(view)
    roots = {n: np.array(j.at) * ref.size for n, j in found.items() if n in ("shoulder", "hip")}
    gen_checks = joint_checks.check_generated(
        view, i, side, {n: (p.x, p.y) for n, p in generated.items()}, roots
    )
    log: list[JointCheckRecord] = []

    def record(name: str, source: str, status: str, reasons: list[str]) -> None:
        log.append(JointCheckRecord(name=name, source=source, status=status, reasons=reasons))

    for c in pose_checks.values():
        record(c.name, "pose_estimator", c.status, c.reasons)
    for c in gen_checks.values():
        record(c.name, "gpt_generated", c.status, c.reasons)
    chosen: dict[str, FrameJoint] = {}
    for name in names:
        pose = found.get(name)
        gen = generated.get(name)
        gen_ok = gen is not None and gen_checks[name].status == "usable"
        if pose is not None and gen is not None:
            apart = (
                float(np.linalg.norm((np.array(pose.at) - np.array((gen.x, gen.y))) * ref.size))
                / ref.trunk
            )
            if apart <= AGREE:
                chosen[name] = pose
            elif gen_ok:
                # Both pass on their own and disagree: neither can be preferred.
                record(
                    name,
                    "conflict",
                    "suppressed",
                    [f"the two candidates are {apart:.2f} trunk lengths apart and both pass"],
                )
            else:
                chosen[name] = pose
                record(
                    name,
                    "conflict",
                    "pose_estimator",
                    [f"{apart:.2f} trunk lengths apart; the coaching model's point failed"],
                )
        elif pose is not None:
            chosen[name] = pose
        elif gen_ok:
            chosen[name] = FrameJoint(
                name=name, at=(gen.x, gen.y), verified=False, source="gpt_generated", note=gen.note
            )
    for limb in LIMBS:
        # One limb from one source where the coaching model marked it (mixing them point by
        # point drew a zigzag arm on the pool clip): where the pose model lacks a point of a
        # limb the coaching model marked with two usable points or more, the limb is the
        # coaching model's. A single gap (one point, or a hand or foot the pose model never
        # gives) may be filled; every line is checked below before it is drawn.
        main = limb[:2]
        usable_gen = [n for n in limb if n in generated and gen_checks[n].status == "usable"]
        missing = [n for n in main if n in names and n not in found]
        if missing and len([n for n in usable_gen if n in main]) >= 2:
            for n in limb:
                if n in usable_gen:
                    g = generated[n]
                    chosen[n] = FrameJoint(
                        name=n, at=(g.x, g.y), verified=False, source="gpt_generated", note=g.note
                    )
                    record(
                        n,
                        "limb",
                        "gpt_generated",
                        [
                            f"the limb is drawn from the coaching model: the pose model has no "
                            f"usable {', '.join(missing)}"
                        ],
                    )
                elif chosen.pop(n, None) is not None:
                    record(n, "limb", "suppressed", ["the limb is drawn from the other source"])
        # A hand or a foot is drawn only on the end of its own limb.
        end, base = limb[2], limb[1]
        if end in chosen and base not in chosen:
            chosen.pop(end)
            record(end, "limb", "suppressed", [f"no {base} to attach it to"])
    joints = [chosen[n] for n in names if n in chosen]
    regions: list[AnnotationRegion] = list(annotation.regions) if annotation else []
    if len(joints) < MIN_DRAWN and not regions:
        return None if not log else FrameSkeleton(side=side, source="", checks=log)
    if len(joints) < MIN_DRAWN:
        joints = []
    at = {j.name: np.array(j.at) * ref.size for j in joints}
    segments = []
    pairs = list(LINKS)
    for c in annotation.connections if annotation else []:
        a, _, b = c.partition("-")
        if (a, b) not in pairs and (b, a) not in pairs:
            pairs.append((a, b))
    for a, b in pairs:
        if a in at and b in at:
            if joint_checks.segment_ok(a, b, at[a], at[b], ref):
                segments.append(f"{a}-{b}")
            else:
                record(
                    f"{a}-{b}", "line", "suppressed", ["not a plausible length for that segment"]
                )
    source = drawn_source(joints, regions)
    return FrameSkeleton(
        side=side, joints=joints, segments=segments, source=source, regions=regions, checks=log
    )


def drawn_source(joints: list[FrameJoint], regions: list[AnnotationRegion]) -> str:
    """The label of a drawing, from what is drawn on it (frames 1.7): every point drawn and
    every line or area. The candidates considered and set aside are in the checks, not here."""
    pose = any(j.source == "pose_estimator" for j in joints)
    model = any(j.source == "gpt_generated" for j in joints) or bool(regions)
    if pose and model:
        return "hybrid"
    if pose:
        return "pose_estimator"
    if any(j.source == "gpt_generated" for j in joints):
        return "gpt_generated"
    return "region_only" if regions else ""


def swimmer_box(view: PoseView, frame_index: int, crop: list[float]) -> tuple[list[float], str]:
    """Where the swimmer is in a frame, 0-1 of the picture: the box of the pose model's own
    points there ("pose_box"), else the cut-out the coaching model was shown when it was cut
    around the swimmer ("crop"), else nothing."""
    i = _index(view, frame_index)
    if i is not None:
        body = list(range(17))
        pts = view.xy[i, body]
        ok = view.observed[i, body] & np.isfinite(pts).all(axis=1)
        if ok.sum() >= 4:
            (x0, y0), (x1, y1) = pts[ok].min(axis=0), pts[ok].max(axis=0)
            dx, dy = (x1 - x0) * 0.08, (y1 - y0) * 0.25 + 0.02
            box = [max(x0 - dx, 0.0), max(y0 - dy, 0.0), min(x1 + dx, 1.0), min(y1 + dy, 1.0)]
            return [round(float(v), 4) for v in box], "pose_box"
    if len(crop) == 4 and (crop[2] - crop[0] < 0.98 or crop[3] - crop[1] < 0.98):
        return [round(float(v), 4) for v in crop], "crop"
    return [], ""


# Where along the swimmer (0 the head end, 1 the feet) each part lies, loosely: a wide band,
# never a point.
BANDS = {"head": (0.0, 0.3), "arm": (0.0, 0.6), "body": (0.1, 0.8), "legs": (0.45, 1.0)}


def highlight_for(view: PoseView, frame_index: int, finding, crop: list[float]):
    """The widest honest spatial hint when no point can be drawn: the band of the swimmer
    the finding is about (when the swimmer's direction is known), else the whole swimmer;
    None when the swimmer cannot be found in the frame. Never a body point."""
    box, basis = swimmer_box(view, frame_index, crop)
    if not box:
        return None
    i = _index(view, frame_index)
    head_left = None
    if i is not None:
        side = view.camera_arm or "left"
        ks, kh = SIDE_JOINTS[side]["shoulder"], SIDE_JOINTS[side]["hip"]
        if usable_point(view, i, ks) and usable_point(view, i, kh):
            head_left = bool(view.xy[i, ks, 0] < view.xy[i, kh, 0])
    chains = chains_of(finding)
    if head_left is None or len(chains) > 1 and "legs" in chains and "arm" in chains:
        return FrameHighlight(kind="swimmer", box=box, part="", basis=basis)
    lo, hi = BANDS[chains[0]]
    x0, y0, x1, y1 = box
    w = x1 - x0
    a, b = (x0 + lo * w, x0 + hi * w) if head_left else (x1 - hi * w, x1 - lo * w)
    return FrameHighlight(
        kind="region", box=[round(a, 4), y0, round(b, 4), y1], part=chains[0], basis=basis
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
    highlight: "FrameHighlight | None" = None,
) -> FrameCallout | None:
    """The callout of one frame and what it points at: a drawn point, a marked line, a band
    of the swimmer, the swimmer as a whole, or nothing (when the swimmer could not be found,
    the callout stands on its own and points nowhere)."""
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
            points_to="joint",
        )
    if skeleton and skeleton.regions:
        pts = skeleton.regions[0].points
        x = sum(p.x for p in pts) / len(pts)
        y = sum(p.y for p in pts) / len(pts)
        return FrameCallout(
            text=text, to=(round(x, 4), round(y, 4)), source=source, points_to="line"
        )
    if highlight is not None:
        x0, y0, x1, y1 = highlight.box
        return FrameCallout(
            text=text,
            to=(round((x0 + x1) / 2, 4), round((y0 + y1) / 2, 4)),
            source=source,
            points_to=highlight.kind,
        )
    x0, y0, x1, y1 = (focus + [0.0, 0.0, 1.0, 1.0])[:4] if len(focus) == 4 else (0, 0, 1, 1)
    return FrameCallout(
        text=text,
        to=(round((x0 + x1) / 2, 4), round((y0 + y1) / 2, 4)),
        source=source,
        points_to="none",
    )
