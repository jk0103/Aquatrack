"""How a coaching claim and the evidence shown with it relate (advice 1.8).

A suggestion the model saw in the frames may also name measurements. Up to advice 1.7 the
first one named that has values by cycle became the card's headline comparison, with its
outlier cycle highlighted, whatever the claim was about. On the first real answer with
frames (2026-12-01) that put "cycle 6: 179.0°" at the top of a card about cycles 1 and 3,
and called a whole-cycle leg measurement confirmation of a bend at the hips at the reach.

This module decides, by code and from what is stored, three things the page then shows:

1. **How each named measurement relates to the claim** (`link`): "direct" when it measures
   the same body part at the same moment of the stroke the claim is about; "context" when
   it is about the same part but another moment or a whole-cycle summary; "unrelated"
   otherwise. Only a direct link can make a finding "seen and measured".
2. **Which cycles the claim is about** (`claim_cycles`): the cycles of the frames it cites
   and the cycles its text names. A comparison is the headline only when it is a direct
   measurement and covers those cycles; its outlier is emphasised only when the claim is
   about that cycle. Otherwise it is kept, marked supplementary.
3. **How sure it is** (`assessment`), kept as four separate things: how visible the area
   was (the model's own report), how strong the visual evidence is (frames and cycles, by
   code), how reliable the measurement is (the analysis's own status), and how certain the
   interpretation is ("likely" / "possible", by code). An automatic rule cannot replace a
   coach looking at the swim; it can only stop the page from sounding surer than this.

Nothing here changes a measurement, and nothing is written into the model's sentences.
"""

import re
from dataclasses import dataclass

# ---------- what each measurement is about ----------

# parts: body parts; moments: the moment of the stroke it is read at. "whole_cycle": a
# median over a cycle's frames; "swim": over the whole swim.
SCOPE: dict[str, tuple[frozenset[str], frozenset[str]]] = {}


def _scope(keys: str, parts: str, moments: str) -> None:
    for k in keys.split():
        SCOPE[k] = (frozenset(parts.split()), frozenset(moments.split()))


# the twelve measurements
_scope("stroke_rate cycle_duration cycle_duration_s", "timing", "whole_cycle")
_scope("cycle_count rhythm_variation cycle_time_change", "timing", "swim")
_scope("body_line_angle body_line_vs_picture_horizontal_deg", "trunk hips legs", "whole_cycle")
_scope("leg_line_angle ankle_below_hip_line knee_angle_range_deg", "legs hips", "whole_cycle")
_scope("head_height head_ahead_of_shoulder", "head", "whole_cycle")
_scope("hip_below_shoulder_line", "trunk hips", "whole_cycle")
_scope("pull_depth wrist_deepest_below_shoulder", "arm", "pull deepest")
_scope("elbow_angle_min min_elbow_angle_in_cycle_deg", "arm", "pull most_bent")
_scope("catch_forearm_angle", "arm", "catch")
_scope("pull_path_variation", "arm", "pull")
# per-cycle features of the motion profile
_scope("front_phase_s", "arm timing", "reach catch")
_scope("catch_to_mid_pull_s", "arm timing", "catch mid_pull")
_scope("mid_pull_to_exit_s", "arm timing", "mid_pull push")
_scope("exit_to_next_reach_s", "arm timing", "recovery")
_scope("elbow_angle_at_mid_pull_deg", "arm", "mid_pull")
_scope("wrist_furthest_ahead_of_shoulder", "arm", "reach")

LABEL = {
    "stroke_rate": "stroke rate",
    "cycle_duration": "time per stroke cycle",
    "cycle_duration_s": "time per stroke cycle",
    "cycle_count": "stroke cycles counted",
    "rhythm_variation": "rhythm variation",
    "cycle_time_change": "cycle time, start to end",
    "body_line_angle": "body line angle (over the whole cycle)",
    "body_line_vs_picture_horizontal_deg": "body line against the picture",
    "leg_line_angle": "legs against the trunk line (over the whole cycle)",
    "ankle_below_hip_line": "ankles below the hip line",
    "knee_angle_range_deg": "knee bend range",
    "head_height": "head against the trunk line (over the whole cycle)",
    "head_ahead_of_shoulder": "head ahead of the shoulder",
    "hip_below_shoulder_line": "hips below the shoulder line",
    "pull_depth": "pull depth (deepest point of the pull)",
    "wrist_deepest_below_shoulder": "pull depth (deepest point of the pull)",
    "elbow_angle_min": "elbow bend in the pull (its most bent moment)",
    "min_elbow_angle_in_cycle_deg": "elbow bend in the pull (its most bent moment)",
    "catch_forearm_angle": "forearm angle at the catch",
    "pull_path_variation": "pull path variation",
    "front_phase_s": "reach to catch",
    "catch_to_mid_pull_s": "catch to mid-pull",
    "mid_pull_to_exit_s": "mid-pull to the end of the pull",
    "exit_to_next_reach_s": "end of the pull to the next reach",
    "elbow_angle_at_mid_pull_deg": "elbow bend at mid-pull",
    "wrist_furthest_ahead_of_shoulder": "reach ahead of the shoulder",
}

WHY = {
    "direct": "It measures this body part at the moment described.",
    "context": "Related, but it does not measure the moment described: shown as context, "
    "not as confirmation.",
    "unrelated": "It is about another part of the stroke.",
}

PART_WORDS = {
    "arm": r"arm|elbow|forearm|hand|wrist|fingertip|catch|pull",
    "head": r"head|face|chin|neck|goggle",
    "trunk": r"trunk|torso|body line|body|pelvis|waist|ribs|core|chest|back",
    "hips": r"hips?",
    "legs": r"legs?|knees?|foot|feet|ankles?|heels?|kick|toes",
    "timing": r"rhythm|tempo|timing|beat|cycle time|sooner|later|longer|shorter|wait",
}
MOMENT_WORDS = {
    "reach": r"reach|extension|extended|out front|in front|glide",
    "catch": r"catch",
    "mid_pull": r"under the shoulder|mid-?pull|passes under",
    "push": r"push|finish|toward the hip|exit",
    "recovery": r"recovery|entry|enters",
}
# Claims about shape or position that a single side view can get wrong (perspective,
# refraction, a limb turned toward the camera, the camera turning).
GEOMETRY = re.compile(
    r"\b(straight|bend|bends|bent|angle|line|level|align|aligned|alignment|low|lower|high|"
    r"higher|drop|drops|sink|sinks|lift|lifted|lifts|flat|deep|shallow|cross|crosses)\b",
    re.I,
)
# What the model itself wrote about the limits of what it saw.
AMBIGUOUS = re.compile(
    r"can look|cannot (separate|tell|judge)|hard to|obscur|hidden|partly|not clear|"
    r"unclear|ambigu|may be the|could be the",
    re.I,
)
CYCLES_IN_TEXT = re.compile(r"\bcycles?\s+((?:\d+(?!\.\d|\d)(?:\s*(?:,|and|&|or)\s*)?)+)", re.I)
NUMBER = re.compile(r"\d+")


def _found(words: dict[str, str], text: str) -> set[str]:
    return {k for k, pattern in words.items() if re.search(rf"\b(?:{pattern})\b", text, re.I)}


def claim_parts(item: dict) -> set[str]:
    """The body parts a claim is about: from its body part and its title (not from the
    longer text, which mentions everything it looked at)."""
    return _found(PART_WORDS, f"{item.get('body_part', '')} {item.get('title', '')}")


def claim_moments(item: dict) -> set[str]:
    """The moments of the stroke the claim's title names; empty when it is about the whole
    stroke or a position held throughout."""
    return _found(MOMENT_WORDS, str(item.get("title", "")))


def key_of(ref: str) -> str:
    """The measurement a reference names, by its last known part."""
    for part in reversed(ref.replace("[", ".").replace("]", "").split(".")):
        if part in SCOPE:
            return part
    return ""


def link(key: str, parts: set[str], moments: set[str]) -> str:
    """How one measurement relates to a claim: "direct", "context" or "unrelated"."""
    if key not in SCOPE:
        return "unrelated"
    m_parts, m_moments = SCOPE[key]
    if not parts & m_parts:
        return "unrelated"
    if m_moments & {"whole_cycle", "swim"}:
        # a summary over a cycle or the swim says nothing about one moment of it
        return "context" if moments else "direct"
    if not moments:
        return "direct"
    return "direct" if moments & m_moments else "context"


def claim_cycles(item: dict, frames: dict[str, dict]) -> list[int]:
    """The stroke cycles a claim is about. What its text names comes first: the cycles it
    names and the cycles of the frames it names ("In F08–F10 and F23–F25 …"). Only when
    the text names neither are all the frames it cites counted (seen 2026-12-01: a claim
    about cycles 1 and 3 also cited frames of cycle 6). Kick-burst and whole-picture
    frames belong to no cycle."""
    from aquatrack.analysis.advice_frames import named_frames

    text = " ".join(str(item.get(k, "")) for k in ("title", "noticed"))
    found: set = set()
    for group in CYCLES_IN_TEXT.findall(text):
        found |= {int(n) for n in NUMBER.findall(group)}
    found |= {frames[f]["cycle"] for f in named_frames(text, list(frames)) if f in frames}
    if not {c for c in found if isinstance(c, int)}:
        found = {frames[f]["cycle"] for f in item.get("frames") or [] if f in frames}
    return sorted(c for c in found if isinstance(c, int))


@dataclass
class Placement:
    """Where a comparison goes on the card."""

    role: str  # "primary" | "supplementary" | ""
    focus: list[int]  # the comparison's cycles to emphasise
    emphasise_outlier: bool  # whether its outlier cycle is the claim's


def place(comparison, relation: str, cycles: list[int], pattern: str) -> Placement:
    """A comparison is the card's headline only when it measures what the claim is about,
    in the cycles the claim is about. Its outlier is emphasised only when the claim is
    about that cycle."""
    if comparison is None:
        return Placement("", [], False)
    have = [v.cycle for v in comparison.values]
    focus = [c for c in have if c in cycles]
    outlier = comparison.flagged_cycle
    if relation != "direct" or not focus:
        return Placement("supplementary", [], False)
    if pattern == "between_cycles" and outlier is not None and outlier not in cycles:
        return Placement("supplementary", [], False)
    return Placement("primary", focus, outlier is not None and outlier in cycles)


def assess(
    item: dict,
    frames: dict[str, dict],
    order: dict[str, int],
    visibility: str,
    links: list[dict],
    metric_status: dict[str, str],
    camera_moved: bool,
    far_side: bool,
) -> dict:
    """The four things kept apart, and why the interpretation is only "possible"."""
    cited = [frames[f] for f in item.get("frames") or [] if f in frames]
    groups = {(f.get("sequence"), f.get("cycle")) for f in cited}
    cycles = {f.get("cycle") for f in cited if f.get("cycle") is not None}
    if len(cited) >= 3 and len(cycles) >= 2:
        strength = "strong"
    elif len(cited) >= 2 and (len(groups) >= 2 or item.get("pattern") == "movement"):
        # a movement is read from frames that follow each other, also within one cycle
        strength = "moderate"
    else:
        strength = "weak"
    direct = [x for x in links if x["relation"] == "direct"]
    if not direct:
        measured = "none"
    elif all(metric_status.get(x["key"]) == "reliable" for x in direct):
        # only one of the twelve measurements has a reliability of its own; a per-cycle
        # value of the motion profile is not vouched for as one
        measured = "direct_reliable"
    else:
        measured = "direct_limited"
    doubts: list[str] = []
    if strength == "weak":
        doubts.append(
            "Seen in one frame only: a single picture can mislead."
            if len(cited) <= 1
            else "Seen at one moment of the swim only: whether it repeats is not shown."
        )
    if visibility in ("partial", "not_visible"):
        doubts.append("This part of the body was only partly visible in the frames.")
    text = " ".join(str(item.get(k, "")) for k in ("title", "noticed"))
    geometric = bool(GEOMETRY.search(f"{item.get('title', '')}"))
    if geometric and measured != "direct_reliable":
        doubts.append(
            "A shape or position judged from one side-on underwater view: perspective, "
            "refraction or a limb turned toward the camera can change how it looks."
        )
    if (
        camera_moved
        and geometric
        and claim_parts(item) & {"trunk", "hips", "legs"}
        and measured != "direct_reliable"
    ):
        doubts.append("The camera turned during the clip, which changes how level the body looks.")
    if item.get("measurement_agreement") == "disagrees":
        doubts.append(
            "What was seen and what was measured point different ways: one of them may be "
            "the tracking, the camera angle or the water."
        )
    if far_side:
        doubts.append("It concerns the side of the body away from the camera, partly hidden.")
    if AMBIGUOUS.search(f"{item.get('limitations', '')} {text}"):
        doubts.append("The description itself says part of it is hard to see.")
    interpretation = "possible" if doubts else "likely"
    return {
        "visibility": visibility or "unknown",
        "visual_strength": strength,
        "measurement": measured,
        "interpretation": interpretation,
        "doubts": doubts,
        "note": note(strength, cycles, interpretation, measured, doubts),
    }


def note(strength: str, cycles: set, interpretation: str, measured: str, doubts: list[str]) -> str:
    """One plain sentence on how sure the finding is, written by code."""
    n = len(cycles)
    seen = {
        "strong": f"Seen in {n} stroke cycles",
        "moderate": "Seen in more than one frame",
        "weak": "Seen in one frame or moment only",
    }[strength]
    if interpretation == "likely":
        if measured == "direct_reliable":
            return f"{seen}, and a measurement of the same moment agrees."
        return f"{seen}, clearly visible."
    if measured == "direct_reliable":
        return f"{seen}; worth checking on your next video."
    return f"{seen}; treat it as something to check, not as a confirmed fault."
