"""Hybrid advice: a model looks at frames of the swim and at what was measured,
deterministic code checks what it says.

    AnalysisResult + cleaned pose -> motion profile (motion_profile.py, deterministic)
    video + pose                  -> a time-ordered sample of frames (visual_frames.py)
        -> one model call: what is seen, what the numbers add, things to try (this file)
        -> checks: every piece of the answer is verified, what was measured against the
           profile and what was seen against the frames that were sent; pieces that fail
           are dropped one by one, the rest is kept
        -> Advice document (contracts.Advice), stored once per set of inputs

Since advice 1.7 (owner's direction, 2026-12-01) what the model sees in the frames is
evidence of its own: a finding may rest on what was seen, on what was measured, or on both,
and says which. A missing or limited measurement does not silence something that is visible.
The Python analysis stays the authority for every number: the model may not add, change or
estimate one. Its confidence is recorded and counts for nothing in the checks.

Off unless AQUATRACK_ADVICE_PROVIDER=openai and OPENAI_API_KEY are set in the backend's
environment (each analysed video then makes one billed call). Without it, or when the call
fails or nothing passes the checks, the Advice document has source "deterministic" and the
app shows the existing Feedback. Sent: the profile and, unless AQUATRACK_ADVICE_VISION=off,
frames of the video cut out around the swimmer (pictures of the person; no name, e-mail or
free-text note, and never the video file). Requests use `store=False`.

Evidence for this design, and its limits: docs/ADVICE.md.
"""

import json
import logging
import os
import re
import threading
from datetime import UTC, datetime
from typing import Protocol

from aquatrack import __version__
from aquatrack.analysis import advice_evidence, claim_evidence, domains, motion_profile
from aquatrack.contracts import (
    Advice,
    AdviceAnnotation,
    AdviceAreaReview,
    AdviceAssessment,
    AdviceFinding,
    AdviceMeasurementLink,
    AdviceObservation,
    AdvicePractice,
    AdviceRejected,
    AdviceSuggestion,
    AdviceVisual,
    AnalysisResult,
    AnnotationPoint,
    AnnotationRegion,
    FramePoint,
)
from aquatrack.training import library

log = logging.getLogger("aquatrack.advice")

# -4: a suggestion names the movement and states its numbers.
# -5: four technique domains; as many suggestions as the evidence supports, none required.
# 2026.12-1: the model is shown frames of the swim and coaches from what it sees; the
# measurements support, refine or challenge that.
# 2026.12-2: a measurement is named as support only when it measures the same body part at
# the same moment; what is seen in pictures is worded as it appears, with a cue to check.
# 2026.12-3: for what it saw, the model marks the body points on the frames it cites, with a
# short callout per frame, so the finding can be drawn where the pose model has no point.
# 2026.12-4: each suggestion also has a short headline, a one-sentence observation and the
# one cue to try, written for the swimmer; the longer fields stay as the detailed analysis.
PROMPT_VERSION = "2026.12-4"
DEFAULT_MODEL = "gpt-6.2-astra"
DEFAULT_REASONING = "high"
DEFAULT_MAX_OUTPUT_TOKENS = 40000  # includes reasoning tokens
DEFAULT_TIMEOUT_S = 600  # a request with pictures and high reasoning effort takes longer
DEFAULT_MAX_CALLS_PER_DAY = 100
MIN_CYCLES_FOR_PATTERN = 2
MIN_USABLE_SHARE = 0.6  # of frames, for the joints a suggestion is about
# Below this many trusted cycles of the followed arm a pattern is a small sample: it is kept
# but marked tentative. Engineering choice (the rhythm rule needs 6; a trend needs at least 4).
MIN_CYCLES_FOR_FIRM = 4
# A suggestion about timing between cycles needs as many reliable cycles as the rhythm
# measurement itself (biomechanics.MIN_CYCLES). Found 2026-11-30: with two "cycles", one of
# them half a cycle, the model faithfully described a timing difference that was not there.
MIN_CYCLES_FOR_TIMING = 3
# A timing difference smaller than this many video frames is at the limit of what the stroke
# events can resolve (an event is placed to the nearest frame, at both ends of an interval).
MIN_FRAMES_FOR_TIMING = 3
TIMING_FEATURES = (
    "cycle_duration_s",
    "front_phase_s",
    "catch_to_mid_pull_s",
    "mid_pull_to_exit_s",
    "exit_to_next_reach_s",
)
CATEGORIES = ["timing", "arm_path", "body_alignment", "legs", "head", "breathing", "other"]
CATEGORY_JOINTS = {
    "arm_path": ("elbow", "wrist"),
    "legs": ("knee", "ankle"),
    "body_alignment": ("shoulder", "hip"),
}
# Free-text sections of the profile an evidence reference may point into.
PROFILE_ROOTS = ("motion", "stroke_cycles", "tracking_quality", "clip", "session")
NUMBER = re.compile(r"(?<![A-Za-z_])-?\d+(?:\.\d+)?")
UNSAFE = re.compile(r"breath[- ]?hold|hold(ing)? (your|the) breath|hypoxic|no[- ]breath", re.I)
PROMISE = re.compile(r"\b(will|guarantee[ds]?) (make you|be) (faster|quicker)|guaranteed?\b", re.I)
# What a side-on underwater picture and the pose data cannot show, stated as if observed.
# In "why it may matter" these may be named as a possibility; as an observation they may not.
NOT_OBSERVABLE = re.compile(r"\b(propulsion|propulsive|thrust|efficien(?:t|cy))\b", re.I)
IDEAL = re.compile(
    r"\b(ideal|optimal|correct|proper|should be)\b[^.]{0,40}\b(angle|degrees?|°)", re.I
)

AREAS = {
    # area the model reviews -> the technique domain it is shown under
    "body_alignment": "body_position",
    "head_position": "body_position",
    "arm_technique": "arm_technique",
    "kick_leg_position": "kick_leg_position",
    "stroke_rhythm": "stroke_rhythm",
}
EVIDENCE_SOURCES = ["visual", "measured", "both"]
PATTERNS = ["posture", "movement", "between_cycles"]
FRAME_ID = re.compile(r"\bF\d{2,3}\b")
# The body points the model may mark on a frame (advice 1.9).
POINT_NAMES = ["head", "shoulder", "elbow", "wrist", "hand", "hip", "knee", "ankle", "foot"]
MAX_ANNOTATED_FRAMES = 6  # per finding: the most a stage shows (advice_frames.MAX_SEEN_FRAMES)
MAX_CALLOUT_WORDS = 24
MAX_REGIONS = 3
# Advice 1.10: the short texts a card leads with (word limits a little above the prompt's).
SHORT_LIMITS = {"headline": 16, "observed": 32, "cue": 40}

SYSTEM = """Act as an experienced freestyle swimming coach reviewing a swimmer's actual \
underwater video, filmed from the side. You are given:
  1. Frames of the video in time order. Each has an id (F01, F02, ...), its time in the \
video, and where known the stroke cycle and the moment the tracking found (reach, catch, \
mid-pull). Frames of one "sequence" follow each other within one stroke cycle; the "kick \
burst" frames are 1/15 s apart; "the whole picture" frames show the surroundings. Most \
frames are cut out around the swimmer. Nothing is drawn on them.
  2. What a pose-estimation pipeline measured from the same clip: twelve measurements in \
four technique domains, each with its reliability, and a motion profile with values by \
stroke cycle.
Nobody has interpreted either for you.

How to work:
- First look at the frames. Go through the sequences and judge the movement you can see: \
body alignment, head position, the arm through entry, extension, catch and pull (and the \
recovery where it is visible), the position and movement of the legs, and how the whole \
stroke fits together. Then read the measurements and use them to support, refine or \
challenge what you saw.
- Coach. Identify technique corrections that would be useful to this swimmer, based on \
movement patterns that are visible in the frames, also when no measurement exists for them, \
when the measurement is limited or unavailable, and when the swimmer does the same thing in \
every stroke. A position held throughout the swim (for example legs that stay below the \
line of the body, or a head that stays lifted) is something to coach although nothing \
differs between the cycles. Do not restrict yourself to differences between the swimmer's \
own stroke cycles, and do not wait for a numerical abnormality.
- Do not invent. Every finding must rest on something that can be pointed at in the frames \
or in the measurements. Do not describe a posture problem, a movement, a phase or an action \
that the frames do not show. Do not make up a problem to fill an area. When an area looks \
fine, say what you see. When an area cannot be seen well enough, say that.
- area_review: one entry for each of body_alignment, head_position, arm_technique, \
kick_leg_position and stroke_rhythm: how well it can be seen ("clear", "partial", \
"not_visible"), what you see there in one or two plain sentences, and the frames that show \
it. This is a description, not a list of faults.
- suggestions: every distinct, useful coaching point the evidence supports, the most useful \
first; none when there is none. There is no number to reach and none to stay under. One per \
distinct movement: never two about the same thing, never a trivial or generic one. For each:
  - domain: body_position (body and head), arm_technique, kick_leg_position, stroke_rhythm.
  - body_part: the specific body part ("left arm", "head", "hips and legs").
  - title: the body part, the phase of the stroke and what is seen or what differs ("Legs \
stay below the line of the trunk through the stroke", "One left catch began later than the \
others"). Not an instruction and not a topic: no "Check your timing", "Improve your catch".
  - evidence_source: "visual" when it rests on what you see in the frames; "measured" when \
it rests on the measurements; "both" when you saw it and a measurement supports it.
  - frames: the ids of the frames that show it (required for "visual" and "both"; empty \
for "measured"). Cite only frames you were given and only frames in which it is visible.
  - pattern: "posture" (a position that is held; cite frames from different moments or \
cycles when it is repeated), "movement" (how something moves within a stroke: cite at least \
two frames that follow each other in one sequence, because a movement cannot be read from \
one picture), "between_cycles" (something that differs from one cycle to another: cite \
frames from at least two cycles).
  - noticed: what you actually observed, where (frames or stroke cycles), and with which \
measured values if any. Take numbers only from the input (measurement_comparisons_by_cycle \
or motion.comparisons_over_trusted_cycles give the values by cycle, the typical value and \
the cycle that stands out, so that you do not compute anything).
  - why_it_may_matter: what that could mean for the swimming, as a possibility. Never state \
as fact something that was neither seen nor measured (lost propulsion, a dropped elbow, a \
weak kick, poor efficiency).
  - try_this: one practical cue for that movement, saying what to keep and what not to \
overcorrect. Not a general instruction that would fit any swimmer.
  - headline, observed, cue: what the swimmer reads first, in plain swimming words, short \
and friendly. headline: the movement in one short sentence of at most 12 words, as it \
appears ("Your left arm appears nearly straight during the pull"). observed: one sentence \
of at most 25 words on what is seen, without frame ids and without repeating numbers. cue: \
the one thing to do in the water, one or two short sentences, at most 30 words ("Keep your \
long reach, then let the elbow bend as the catch begins"). No disclaimers in these three: \
the uncertainty is stated elsewhere. Do not turn a possible reading into a fault.
  - drill_id from the drill list when one fits, otherwise empty; drill_note: how to do it \
for this point.
  - check_next_time: what to look for in the next video.
  - evidence_refs: for "measured" and "both", the metric keys or paths into the input the \
point rests on (a metric key such as "leg_line_angle", or a path such as \
"motion.comparisons_over_trusted_cycles.catch_to_mid_pull_s"); empty for "visual". Use \
"both" only when the measurement measures the same body part at the same moment as what \
you saw: a value summarised over a whole cycle does not confirm something you saw at the \
reach or the catch, and a leg measurement does not confirm a bend at the hips. Otherwise \
use "visual" and, if useful, mention the measurement in "noticed" as context.
  - Wording: describe what pictures show as it appears ("appears to", "in these frames"), \
say how to check it, and do not state a hidden cause or a definite fault. Keep it short \
and practical: what you noticed, where, why it may matter, what to try.
  - measurement_agreement: "agrees" when a measurement supports what you saw, "disagrees" \
when it points the other way, "no_measurement" when there is none for it.
  - limitations: what the frames or the measurement cannot show for this point (hidden far \
arm, refraction, a single frame, a limited measurement), in one sentence; empty if none.
  - cycles_supporting: in how many stroke cycles it is seen or measured; times_s: the times \
of the frames or events you mean.
  - annotations: for "visual" and "both", mark the point on up to three of the frames you \
cite (the clearest ones), so the swimmer can see it on the picture. For each: the frame id; \
the side ("left", "right", or "" when it is not one side); the body part; the body points \
involved, named from the list, each at x and y from 0 to 1 across and down the picture as \
you were shown it (0, 0 is its top-left corner), with a few words on a point where that \
helps; the pairs of points to join ("shoulder-elbow"); a line or an area when points alone \
do not show it (a bend at the hips, the path of the hand); one callout of at most 20 words \
saying what this frame shows, worded as it appears ("The left elbow looks almost straight \
here as the hand passes under the shoulder"); and how clearly that frame shows it. Mark \
only what you can locate in that picture and leave out a point you cannot see. The marks \
show where to look: they are not measurements, and no angle or distance is read from them. \
Empty for "measured".
- Whole-cycle timing and the timing of a phase are different things. cycle_duration is the \
time from one mid-pull to the next: it says that a whole stroke cycle was shorter or longer, \
not which part of it was. Say that a particular phase (the reach, the catch, the pull) took \
longer or came sooner only when a phase measurement shows it (front_phase_s, \
catch_to_mid_pull_s, mid_pull_to_exit_s) or consecutive frames show it. Keep the cycle \
numbers as given: a frame's stroke cycle is stated with it.
- When what you see and what was measured disagree, do not silently pick one. Say so in \
"noticed", name what could explain it (the tracking, the camera angle, refraction), set \
measurement_agreement to "disagrees" and claim only what the evidence in front of you \
supports.
- Seeing has limits. From one side under water the far arm is partly hidden by the body, the \
recovery happens above the surface, water bends and mirrors what is near the surface, and \
bubbles hide detail. A single frame can mislead: do not claim a speed, an acceleration or a \
timing from still pictures unless consecutive frames show it. Do not confuse the left and \
the right arm: the input says which side faces the camera. Describe as seen only what is \
visible.
- observations and consistent: what the frames and the measurements show, and what the \
swimmer repeats well. They are never problems. Give frames for what you saw and \
evidence_refs for what was measured.
- data_quality: where the pictures or the pose data cannot be trusted and what that affects.
- Small samples: with fewer than four trusted stroke cycles a measured pattern between \
cycles is a first indication; say so. A timing difference of a frame or two is not a \
difference (see uncertainty.timing_resolution_s).
- Prefer useful, specific coaching to statements that the measurements are insufficient. \
Finding nothing to suggest is still a correct answer for a swimmer whose stroke shows \
nothing worth changing in these frames.

Hard limits:
- Every number you write must appear in the input (the measurements, or a frame's time). Do \
not estimate an angle, a distance, a duration or a rate from the pictures: describe what \
you see in words, and quote a measured value only where one exists.
- Do not assume an ideal angle or position.
- Do not reason from a metric whose status is "unavailable" as if it were measured; you may \
still describe what you see.
- Do not claim to assess propulsion, kick efficiency or breathing technique: they are not \
visible in these frames.
- No breath-holding or hypoxic work and no promises about performance."""


def _obj(**props) -> dict:
    return {
        "type": "object",
        "additionalProperties": False,
        "required": list(props),
        "properties": props,
    }


_STR = {"type": "string"}
_REFS = {"type": "array", "items": _STR}
_TIMES = {"type": "array", "items": {"type": "number"}}
_STATEMENT = _obj(statement=_STR, evidence_refs=_REFS, times_s=_TIMES, frames=_REFS)
SCHEMA = _obj(
    data_quality={"type": "array", "items": _obj(problem=_STR, affects=_STR)},
    observations={"type": "array", "items": _STATEMENT},
    consistent={"type": "array", "items": _STATEMENT},
    suggestions={
        "type": "array",
        "items": _obj(
            title=_STR,
            category={"type": "string", "enum": CATEGORIES},
            domain={"type": "string", "enum": list(domains.DOMAIN_IDS)},
            noticed=_STR,
            why_it_may_matter=_STR,
            try_this=_STR,
            drill_id=_STR,
            drill_note=_STR,
            check_next_time=_STR,
            confidence={"type": "string", "enum": ["low", "medium", "high"]},
            cycles_supporting={"type": "integer"},
            evidence_refs=_REFS,
            times_s=_TIMES,
            body_part=_STR,
            evidence_source={"type": "string", "enum": EVIDENCE_SOURCES},
            frames=_REFS,
            pattern={"type": "string", "enum": PATTERNS},
            measurement_agreement={
                "type": "string",
                "enum": ["agrees", "disagrees", "no_measurement"],
            },
            limitations=_STR,
            headline=_STR,
            observed=_STR,
            cue=_STR,
            annotations={
                "type": "array",
                "items": _obj(
                    frame=_STR,
                    side={"type": "string", "enum": ["left", "right", ""]},
                    body_part=_STR,
                    points={
                        "type": "array",
                        "items": _obj(
                            name={"type": "string", "enum": POINT_NAMES},
                            x={"type": "number"},
                            y={"type": "number"},
                            note=_STR,
                        ),
                    },
                    connections=_REFS,
                    regions={
                        "type": "array",
                        "items": _obj(
                            label=_STR,
                            kind={"type": "string", "enum": ["line", "area"]},
                            points={
                                "type": "array",
                                "items": _obj(x={"type": "number"}, y={"type": "number"}),
                            },
                        ),
                    },
                    callout=_STR,
                    certainty={"type": "string", "enum": ["clear", "likely", "unsure"]},
                ),
            },
        ),
    },
    area_review={
        "type": "array",
        "items": _obj(
            area={"type": "string", "enum": list(AREAS)},
            visibility={"type": "string", "enum": ["clear", "partial", "not_visible"]},
            seen=_STR,
            frames=_REFS,
        ),
    },
    summary=_STR,
)


class AdviceError(Exception):
    """The model could not be used for this advice. Never shown to the swimmer."""


class Interpreter(Protocol):
    model: str
    reasoning: str

    def interpret(self, payload: dict, images: list | None = None) -> tuple[dict, dict[str, int]]:
        """The model's answer (SCHEMA) and its token usage. `images`: the frames to show
        (visual_frames.VisualFrame), in the order of `payload["frames"]`."""
        ...


class OpenAIInterpreter:
    """One Responses API call per interpretation: strict JSON schema, high reasoning effort,
    no automatic retry (a failed call falls back to the deterministic advice instead of
    being repeated), `store=False`. The key is read by the SDK from the environment and is
    never logged, stored or returned."""

    def __init__(self, model: str | None = None, client=None):
        import openai  # imported here so the app runs without the package

        self._openai = openai
        if client is None:
            if not os.environ.get("OPENAI_API_KEY"):
                raise AdviceError("OPENAI_API_KEY is not set")
            client = openai.OpenAI(timeout=DEFAULT_TIMEOUT_S, max_retries=0)
        self._client = client
        self.model = model or os.environ.get("AQUATRACK_ADVICE_MODEL") or DEFAULT_MODEL
        self.reasoning = os.environ.get("AQUATRACK_ADVICE_REASONING") or DEFAULT_REASONING
        self.max_output_tokens = int(
            os.environ.get("AQUATRACK_ADVICE_MAX_OUTPUT_TOKENS") or DEFAULT_MAX_OUTPUT_TOKENS
        )
        self.max_calls_per_day = int(
            os.environ.get("AQUATRACK_ADVICE_MAX_CALLS_PER_DAY") or DEFAULT_MAX_CALLS_PER_DAY
        )
        self._day, self._calls = "", 0
        self._lock = threading.Lock()

    def request(self, payload: dict, images: list | None = None, detail: str = "high") -> dict:
        text = json.dumps(payload, separators=(",", ":"))
        if images:
            # One user turn: the measurements, then each frame with its line of text right
            # before it (id, time, cycle), in time order.
            import base64

            from aquatrack.analysis.visual_frames import describe

            content: list[dict] = [{"type": "input_text", "text": text}]
            for frame in images:
                content.append({"type": "input_text", "text": describe(frame)})
                content.append(
                    {
                        "type": "input_image",
                        "image_url": "data:image/jpeg;base64,"
                        + base64.b64encode(frame.jpeg).decode("ascii"),
                        "detail": detail,
                    }
                )
            sent: str | list = [{"role": "user", "content": content}]
        else:
            sent = text
        return {
            "model": self.model,
            "instructions": SYSTEM,
            "input": sent,
            "text": {
                "format": {
                    "type": "json_schema",
                    "name": "motion_advice",
                    "schema": SCHEMA,
                    "strict": True,
                }
            },
            "reasoning": {"effort": self.reasoning},
            "max_output_tokens": self.max_output_tokens,
            "store": False,
        }

    def interpret(self, payload: dict, images: list | None = None) -> tuple[dict, dict[str, int]]:
        openai = self._openai
        detail = os.environ.get("AQUATRACK_ADVICE_IMAGE_DETAIL") or "high"
        today = datetime.now(UTC).date().isoformat()
        with self._lock:  # a ceiling on attempts per process per day
            if today != self._day:
                self._day, self._calls = today, 0
            if self._calls >= self.max_calls_per_day:
                raise AdviceError("daily call limit reached")
            self._calls += 1
        try:
            response = self._client.responses.create(**self.request(payload, images, detail))
        except openai.APITimeoutError as e:
            raise AdviceError("timed out") from e
        except openai.RateLimitError as e:
            raise AdviceError("rate limited or out of credit") from e
        except openai.APIStatusError as e:
            raise AdviceError(f"API error {e.status_code}") from e
        except openai.APIConnectionError as e:
            raise AdviceError("network error") from e
        if response.status != "completed":
            reason = getattr(response.incomplete_details, "reason", None) or response.status
            raise AdviceError(f"incomplete: {reason}")
        try:
            answer = json.loads(response.output_text)
        except ValueError as e:
            raise AdviceError("answer was not JSON") from e
        u = response.usage
        details = getattr(u, "output_tokens_details", None)
        usage = {
            "input_tokens": int(u.input_tokens),
            "output_tokens": int(u.output_tokens),
            "reasoning_tokens": int(getattr(details, "reasoning_tokens", 0) or 0),
        }
        return answer, usage


def interpreter_from_env() -> Interpreter | None:
    """The interpreter the environment asks for, or None (advice then stays deterministic)."""
    provider = os.environ.get("AQUATRACK_ADVICE_PROVIDER", "").strip().lower()
    if provider in ("", "none", "off"):
        return None
    if provider != "openai":
        log.warning("unknown AQUATRACK_ADVICE_PROVIDER; advice stays deterministic")
        return None
    try:
        return OpenAIInterpreter()
    except (AdviceError, ImportError) as e:
        log.warning("advice model not available (%s); advice stays deterministic", e)
        return None


# ---------- the drills the model may choose from, and general practice ----------


def drill_list() -> list[dict]:
    return [
        {"drill_id": a.id, "name": a.name, "category": a.category, "purpose": a.purpose}
        for a in library.active()
        if a.category not in ("warm_up", "cool_down")
    ]


def general_practice(goals: list[str], level: str | None) -> list[AdvicePractice]:
    """Up to three library activities for the swimmer's goals (or general ones). Chosen
    without looking at the video: it does not mean a problem was found."""
    chosen, reason = [], ""
    pool = [a for a in library.active() if a.category not in ("warm_up", "cool_down")]
    pool = [a for a in pool if library.eligible(a, level, []) is None]
    for goal in goals:
        for a in pool:
            if goal in a.goals and a not in chosen:
                chosen.append(a)
    reason = "Chosen for the goals you set." if chosen else "General freestyle practice."
    for a in pool:  # fill up with general technique practice
        if len(chosen) >= 3:
            break
        if a not in chosen and a.id.startswith("tech."):
            chosen.append(a)
    return [
        AdvicePractice(
            activity_id=a.id,
            name=a.name,
            purpose=a.purpose,
            instructions=list(a.instructions),
            reason=reason + " It is not based on a problem found in this video.",
        )
        for a in chosen[:3]
    ]


# ---------- checks ----------


def _numbers(obj) -> set[float]:
    out: set[float] = set()
    for token in NUMBER.findall(json.dumps(obj)):
        v = float(token)
        for digits in (0, 1, 2, 3):
            out |= {round(v, digits), abs(round(v, digits))}
    return out


def _ungrounded(texts: list[str], allowed: set[float]) -> list[str]:
    """Numbers in the texts that are not a number of the profile. A number counts as found
    only at its own precision: "1.4" needs a measurement that rounds to 1.4, and "1.44" one
    that rounds to 1.44. Matching on the whole part alone would let any figure through."""
    bad = []
    for text in texts:
        for token in NUMBER.findall(text):
            v = float(token)
            if v not in allowed and abs(v) not in allowed:
                bad.append(token)
    return bad


COMPARISONS = "measurement_comparisons_by_cycle"
CITED_CYCLES = re.compile(r"\bcycles?\s+((?:\d+(?!\.\d|\d)(?:\s*(?:,|and|&|to|or)\s*)?)+)", re.I)


def _canonical_ref(ref: str, profile: dict, metrics: dict[str, str]) -> str:
    """A reference into `measurement_comparisons_by_cycle.<metric>` is a reference to that
    measurement: the prompt sends the model there for the values by cycle, so the path
    stands for the metric key in every check (status, cycles, domain, comparison).

    Only a path that exists does: the metric must have a comparison in this profile, a
    field named after it must be one of that comparison's, and an index into its values must
    be one of them. Anything else is left as written and is then refused as not in the data.

    Found on the first real answer to the 9T prompt (2026-12-01): these paths were refused
    as "not in the data" although the profile holds them, and a suggestion was lost."""
    parts = ref.strip().replace("[", ".").replace("]", "").split(".")
    if parts[0] != COMPARISONS or len(parts) < 2 or parts[1] not in metrics:
        return ref
    comparison = profile.get(COMPARISONS, {}).get(parts[1])
    if not isinstance(comparison, dict):
        return ref  # a measurement without values by cycle: there is nothing there to cite
    if len(parts) > 2:
        if parts[2] not in comparison:
            return ref
        inside = comparison[parts[2]]
        if len(parts) > 3 and isinstance(inside, list):
            if parts[3].isdigit():
                if int(parts[3]) >= len(inside):
                    return ref
                row = inside[int(parts[3])]
                if len(parts) > 4 and not (isinstance(row, dict) and parts[4] in row):
                    return ref
            elif not (inside and isinstance(inside[0], dict) and parts[3] in inside[0]):
                return ref
    return parts[1]


def _ref_problem(ref: str, profile: dict, metrics: dict[str, str]) -> str | None:
    key = ref.strip()
    if key in metrics:
        return f"cites {key}, which was not measured" if metrics[key] == "unavailable" else None
    parts = key.replace("[", ".").replace("]", "").split(".")
    if parts[0] == "metrics" and len(parts) > 1 and parts[1] in metrics:
        return _ref_problem(parts[1], profile, metrics)
    if parts[0] == COMPARISONS and len(parts) == 1:
        return None  # the section as a whole
    if parts[0] not in PROFILE_ROOTS:
        return f"cites {key}, which is not in the data"
    node = profile
    for part in parts[:3]:  # the section and field must exist; deeper indexes are not followed
        if isinstance(node, dict) and part in node:
            node = node[part]
        elif isinstance(node, dict):
            return f"cites {key}, which is not in the data"
        else:
            break
    return None


class Checker:
    """Checks one answer against the profile it was made from."""

    def __init__(self, profile: dict, frames: list[dict] | None = None, areas=None):
        self.profile = profile
        self.allowed = _numbers(profile)
        # The frames the model was shown, by id; what it says it saw is checked against
        # these. A frame's time is a number it may write.
        self.frames = {f["id"]: f for f in (frames or [])}
        self.order = {f["id"]: k for k, f in enumerate(frames or [])}
        for f in self.frames.values():
            self.allowed |= {round(f["t_s"], d) for d in (1, 2, 3)}
        # What the model itself reported it could see, by technique domain.
        self.visibility: dict[str, list[str]] = {}
        for a in areas or []:
            self.visibility.setdefault(AREAS.get(a.get("area", ""), ""), []).append(
                a.get("visibility", "")
            )
        self.camera_side = str(profile["motion"].get("arm_followed") or "")
        self.area_visibility = {
            a.get("area", ""): a.get("visibility", "") for a in areas or [] if a.get("area")
        }
        # The picture's level moved through the clip (the camera turning or tilting).
        self.camera_moved = any(
            "wandered" in str(m.get("why_limited_or_unavailable", "")) for m in profile["metrics"]
        )
        self.metrics = {m["key"]: m["status"] for m in profile["metrics"]}
        self.duration = float(profile["clip"]["duration_s"] or 0)
        cycles = profile["stroke_cycles"]["cycles"]
        self.trusted_cycles = sum(1 for c in cycles if c.get("trusted"))
        self.tracking = profile["motion"]["tracking_of_followed_side"]
        self.drills = {d["drill_id"]: d for d in drill_list()}
        motion = profile["motion"]
        self.followed_trusted = sum(1 for c in motion["cycles"] if c.get("trusted"))
        self.series = motion["cycle_to_cycle"]
        self.resolution = float(motion["uncertainty"]["timing_resolution_s"])
        per_arm: dict[str, int] = {}
        for c in cycles:
            if c.get("trusted"):
                per_arm[c.get("arm", "")] = per_arm.get(c.get("arm", ""), 0) + 1
        # The most reliable cycles any one arm has: what a repeated pattern can rest on.
        self.reliable_cycles = max([self.followed_trusted, *per_arm.values()])
        self.tracking_quality = profile.get("tracking_quality", {})
        # The numbers the profile gives its stroke cycles: a sentence may name only these.
        self.cycle_numbers = {c.get("cycle") for c in motion["cycles"]} | {
            v.get("cycle")
            for c in profile.get(COMPARISONS, {}).values()
            for v in c.get("values_by_cycle", [])
        }

    def exploratory(self, item: dict) -> bool:
        """Does the suggestion rest on raw leg positions instead of verified measurements?
        Decided from what it cites and what it is about, not from how it is worded."""
        if self.source(item) != "measured":
            return False  # what was seen in the frames is not a pose-based leg position
        listed = self.profile["motion"].get("exploratory", {})
        names = set(listed.get("features", [])) | set(listed.get("sample_fields", []))
        cited = {part for ref in item["evidence_refs"] for part in ref.replace("[", ".").split(".")}
        return item["category"] == "legs" or bool(names & cited)

    # ---------- what was seen (advice 1.7) ----------

    @staticmethod
    def source(item: dict) -> str:
        """Where a piece says its evidence comes from. Answers from before 1.7, and tests
        written for them, name none: those rest on the measurements."""
        named = item.get("evidence_source")
        return named if named in EVIDENCE_SOURCES else "measured"

    def cited_frames(self, item: dict) -> list[dict]:
        return [self.frames[f] for f in item.get("frames") or [] if f in self.frames]

    def visual_problems(self, item: dict, texts: list[str]) -> list[str]:
        """Why a piece that says it was seen cannot stand. This replaces, for what was seen,
        the demand for a measurement: the frames it cites must have been sent, and they
        must be of a kind that can show what is claimed."""
        reasons = []
        cited = list(item.get("frames") or [])
        if not self.frames:
            return ["says it was seen, but no frame was sent with this request"]
        if not cited:
            reasons.append("names no frame that shows it")
        named = set(cited) | set(FRAME_ID.findall(" ".join(texts)))
        unknown = sorted(named - set(self.frames))
        if unknown:
            reasons.append("cites frames that were not sent: " + ", ".join(unknown[:5]))
        shown = self.cited_frames(item)
        pattern = item.get("pattern") or "posture"
        if pattern == "movement" and not self._consecutive(shown):
            reasons.append(
                "describes a movement without two frames that follow each other in one "
                "sequence: a movement cannot be read from separate still pictures"
            )
        if pattern == "between_cycles":
            cycles = {f.get("cycle") for f in shown if f.get("cycle") is not None}
            if len(cycles) < 2:
                reasons.append("compares stroke cycles without frames from two of them")
        times = [f["t_s"] for f in self.frames.values()]
        off = [x for x in item.get("times_s") or [] if min(abs(x - y) for y in times) > 0.1]
        if off and self.source(item) == "visual":
            reasons.append("refers to a time that is none of the frames shown")
        seen = self.visibility.get(self.domain(item), [])
        if seen and all(v == "not_visible" for v in seen):
            reasons.append("is about an area the frames were reported not to show")
        return reasons

    def _consecutive(self, shown: list[dict]) -> bool:
        """Do two of these frames follow each other within one sequence (or the kick burst)?"""
        by: dict[str, list[int]] = {}
        for f in shown:
            if f.get("kind") in ("sequence", "kick"):
                by.setdefault(f.get("sequence", ""), []).append(self.order[f["id"]])
        for name, places in by.items():
            members = sorted(
                self.order[i] for i, f in self.frames.items() if f.get("sequence") == name
            )
            rank = {place: k for k, place in enumerate(members)}
            ranks = sorted(rank[p] for p in places)
            if any(b - a == 1 for a, b in zip(ranks, ranks[1:], strict=False)):
                return True
        return False

    def visual_doubts(self, item: dict) -> list[str]:
        """Why something that was seen is still only a tentative visual observation. Facts
        about the frames and about what the model itself reported; a measurement's
        reliability plays no part here."""
        reasons = []
        shown = self.cited_frames(item)
        moments = {(f.get("sequence"), f.get("cycle")) for f in shown}
        span = max((f["t_s"] for f in shown), default=0) - min((f["t_s"] for f in shown), default=0)
        if len(shown) == 1:
            reasons.append("Seen in one frame only: a single picture can mislead.")
        elif (item.get("pattern") or "posture") == "posture" and len(moments) < 2 and span < 1.0:
            reasons.append(
                "Seen at one moment of the swim only: whether it is held throughout is not shown."
            )
        if item.get("measurement_agreement") == "disagrees":
            reasons.append(
                "What was seen and what was measured point different ways: one of them may "
                "be the tracking, the camera angle or the water."
            )
        text = " ".join(str(item.get(k, "")) for k in ("title", "body_part", "noticed")).lower()
        far = {"left": "right", "right": "left"}.get(self.camera_side, "")
        if far and re.search(rf"\b{far} (arm|hand|elbow|shoulder|leg)", text):
            reasons.append(
                f"It concerns the {far} side, which is partly hidden by the body from this camera."
            )
        seen = self.visibility.get(self.domain(item), [])
        if seen and "clear" not in seen:
            reasons.append("This area was only partly visible in the frames.")
        return reasons

    def claim_area(self, item: dict) -> str:
        """The area of the model's own review a claim belongs to."""
        domain = self.domain(item)
        if domain == "body_position":
            head = "head" in claim_evidence.claim_parts(item)
            return "head_position" if head else "body_alignment"
        return {v: k for k, v in AREAS.items() if k != "head_position"}.get(domain, "")

    def far_side(self, item: dict) -> bool:
        text = " ".join(str(item.get(k, "")) for k in ("title", "body_part", "noticed")).lower()
        far = {"left": "right", "right": "left"}.get(self.camera_side, "")
        return bool(far and re.search(rf"\b{far} (arm|hand|elbow|shoulder|leg)", text))

    def comparison(self, item: dict):
        """The measured comparison behind a suggestion: the first value it cites that has a
        per-cycle series. Computed from the profile, never taken from the model's text."""
        return advice_evidence.comparison_for(item["evidence_refs"], self.profile)

    def domain(self, item: dict) -> str:
        """The technique domain of a suggestion: the model's own when it names one of the
        four, else the domain of what it cites."""
        named = str(item.get("domain") or "")
        if named in domains.DOMAIN_IDS:
            return named
        return domains.domain_of_refs(item["evidence_refs"], item.get("category", ""))

    def cited_metrics(self, item: dict) -> list[str]:
        """Which of the twelve measurements a suggestion cites, in the order cited."""
        found = []
        for ref in item["evidence_refs"]:
            for part in ref.replace("[", ".").replace("]", "").split("."):
                if part in domains.METRIC_DOMAIN and part in self.metrics and part not in found:
                    found.append(part)
        return found

    def tentative(self, item: dict) -> list[str]:
        """Why a suggestion that passed the checks is still only a first indication. These
        are facts about the sample, decided here; the model's confidence plays no part."""
        if self.source(item) != "measured":
            # What was seen is judged by how the frames show it, not by how well a
            # measurement could be made: neither decides the other.
            return self.visual_doubts(item)
        reasons = []
        if self.exploratory(item):
            reasons.append(
                "Based on leg positions that AquaTrack does not yet verify as a measurement "
                "(the kick has not been checked against video). Treat it as something to look "
                "at in your video, not as a finding."
            )
        n = min(item["cycles_supporting"], self.followed_trusted or item["cycles_supporting"])
        if self.followed_trusted < MIN_CYCLES_FOR_FIRM or n < MIN_CYCLES_FOR_FIRM:
            seen = self.followed_trusted if self.followed_trusted < MIN_CYCLES_FOR_FIRM else n
            reasons.append(
                f"Based on only {seen} stroke cycle{'s' if seen != 1 else ''}: a first "
                "indication to check on a longer clip, not an established pattern."
            )
        limited = sorted(
            {
                key
                for ref in item["evidence_refs"]
                for key in ref.replace("[", ".").split(".")
                if self.metrics.get(key) == "limited"
            }
        )
        if limited:
            reasons.append(
                "Rests on measurements marked limited in this clip "
                f"({', '.join(limited)}): they may not hold on a clearer video."
            )
        q = self.tracking_quality
        if q.get("box_moved_between_people"):
            reasons.append(
                "More than one person was in the picture and the box moved between them "
                "during the strokes that were measured: it is not certain all of this is the "
                "same swimmer."
            )
        elif q.get("grade") not in (None, "good"):
            reasons.append(
                "The swimmer could not be followed cleanly through this clip, so this is a "
                "first indication only."
            )
        comparison = self.comparison(item)
        if comparison is not None and comparison.flagged_cycle is not None and comparison.caveats:
            reasons.append(
                f"The value that stands out (cycle {comparison.flagged_cycle}) is uncertain. "
                + " ".join(comparison.caveats)
            )
        timing = [
            ref.split(".")[-1]
            for ref in item["evidence_refs"]
            if ref.split(".")[-1] in TIMING_FEATURES and ref.split(".")[-1] != "cycle_duration_s"
        ]
        spreads = [
            self.series[k]["max"] - self.series[k]["min"]
            for k in timing
            if "max" in self.series.get(k, {})
        ]
        if spreads and max(spreads) < MIN_FRAMES_FOR_TIMING * self.resolution:
            reasons.append(
                "The timing differences it rests on are within a few video frames, close to "
                "the limit of what the video can time."
            )
        return reasons

    def common(self, texts: list[str], refs: list[str], times: list[float]) -> list[str]:
        reasons = []
        bad = _ungrounded(texts, self.allowed)
        if bad:
            reasons.append(f"states numbers that are not in the measurements: {', '.join(bad[:5])}")
        for ref in refs:
            problem = _ref_problem(ref, self.profile, self.metrics)
            if problem:
                reasons.append(problem)
        named = {
            int(n) for found in CITED_CYCLES.findall(" ".join(texts)) for n in NUMBER.findall(found)
        }
        unknown = sorted(named - self.cycle_numbers)
        if unknown:
            reasons.append(
                "names a stroke cycle that is not in the measurements: "
                + ", ".join(str(n) for n in unknown[:5])
            )
        if any(not (0 <= t <= self.duration + 0.05) for t in times):
            reasons.append("refers to a time outside the clip")
        text = " ".join(texts)
        if UNSAFE.search(text):
            reasons.append("breath-holding or hypoxic work")
        if PROMISE.search(text):
            reasons.append("promises a result")
        return reasons

    def statement(self, item: dict) -> list[str]:
        reasons = self.common([item["statement"]], item["evidence_refs"], item["times_s"])
        cited = list(item.get("frames") or [])
        named = set(cited) | set(FRAME_ID.findall(item["statement"]))
        unknown = sorted(named - set(self.frames))
        if unknown:
            reasons.append("cites frames that were not sent: " + ", ".join(unknown[:5]))
        if not item["evidence_refs"] and not cited and not NUMBER.search(item["statement"]):
            reasons.append("gives no measurement, frame or reference to support it")
        return reasons

    def suggestion(self, item: dict) -> list[str]:
        texts = [
            item[k]
            for k in (
                "title",
                "noticed",
                "why_it_may_matter",
                "try_this",
                "drill_note",
                "check_next_time",
            )
        ]
        reasons = self.common(texts, item["evidence_refs"], item["times_s"])
        claimed = NOT_OBSERVABLE.search(f"{item['title']} {item['noticed']}")
        if claimed:
            reasons.append(
                f'states something about "{claimed.group(0).lower()}" as observed: it is '
                "neither visible in the frames nor measured"
            )
        if self.source(item) != "measured":
            # Seen in the frames: checked against the frames. No measurement is demanded,
            # and the pose tracking's own trouble with a joint does not hide what a picture
            # shows. A measurement named in support must still exist.
            reasons += self.visual_problems(item, texts)
            if self.source(item) == "both" and not item["evidence_refs"]:
                reasons.append("says a measurement supports it, but names none")
            if IDEAL.search(" ".join(texts)):
                reasons.append("prescribes an ideal angle or position")
            return reasons
        if not item["evidence_refs"]:
            reasons.append("names no measurement it is based on")
        n = item["cycles_supporting"]
        if n < MIN_CYCLES_FOR_PATTERN:
            reasons.append("seen in fewer than two stroke cycles: not a repeated pattern")
        elif n > self.reliable_cycles:
            reasons.append("claims more stroke cycles than were followed reliably")
        if item["category"] == "timing" and self.followed_trusted < MIN_CYCLES_FOR_TIMING:
            reasons.append(
                f"is about timing between cycles, with {self.followed_trusted} reliable "
                f"cycle{'s' if self.followed_trusted != 1 else ''} of the followed arm "
                f"(at least {MIN_CYCLES_FOR_TIMING}, the rhythm measurement's own bar)"
            )
        for joint in CATEGORY_JOINTS.get(item["category"], ()):
            share = self.tracking.get(joint, {}).get("usable_share", 1.0)
            if share < MIN_USABLE_SHARE:
                reasons.append(
                    f"is about the {joint}, which was usable in only {share:.0%} of the frames"
                )
        if IDEAL.search(" ".join(texts)):
            reasons.append("prescribes an ideal angle or position")
        return reasons


def _unit(v) -> float | None:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if 0.0 <= f <= 1.0 else None


def _to_picture(crop, x: float, y: float) -> FramePoint:
    """A point of the cut-out the model was shown, as 0-1 of the whole picture."""
    x0, y0, x1, y1 = (list(crop) + [0.0, 0.0, 1.0, 1.0])[:4] if crop else (0.0, 0.0, 1.0, 1.0)
    return FramePoint(x=round(x0 + x * (x1 - x0), 4), y=round(y0 + y * (y1 - y0), 4))


def callout_problems(text: str, checker: "Checker") -> list[str]:
    """Why a callout cannot be shown: the checks every sentence of a finding passes."""
    reasons = checker.common([text], [], [])
    if IDEAL.search(text):
        reasons.append("prescribes an ideal angle or position")
    if NOT_OBSERVABLE.search(text):
        reasons.append("states something that is not visible")
    if set(FRAME_ID.findall(text)) - set(checker.frames):
        reasons.append("names a frame that was not sent")
    if len(text.split()) > MAX_CALLOUT_WORDS:
        reasons.append("too long for a callout")
    return reasons


def short_texts(item: dict, checker: "Checker") -> dict[str, str]:
    """The headline, observation and cue of a suggestion (advice 1.10), each kept only when
    it passes the checks of the finding's own sentences and is short; "" otherwise (the page
    then uses the longer stored fields). A failing one never takes the finding down."""
    out = {}
    for key, words in SHORT_LIMITS.items():
        text = " ".join(str(item.get(key) or "").split())
        bad = callout_problems(text, checker) if text else []
        if FRAME_ID.search(text) or len(text.split()) > words:
            bad.append("not short")
        out[key] = "" if bad else text
    return out


def annotations_of(item: dict, checker: "Checker") -> list[AdviceAnnotation]:
    """The model's marks on the frames a finding cites, kept where they hold: the frame was
    sent and is cited by this finding, points lie in the picture and are named from the list,
    and the callout passes the text checks. A mark that does not hold is left out on its own;
    it never takes the finding down with it."""
    if checker.source(item) == "measured":
        return []
    cited = {f["id"] for f in checker.cited_frames(item)}
    out: list[AdviceAnnotation] = []
    for raw in item.get("annotations") or []:
        if not isinstance(raw, dict):
            continue
        fid = str(raw.get("frame") or "")
        if fid not in cited or any(a.frame == fid for a in out):
            continue
        sent = checker.frames[fid]
        crop = sent.get("crop")
        points: list[AnnotationPoint] = []
        for p in raw.get("points") or []:
            name = str((p or {}).get("name") or "")
            x, y = _unit((p or {}).get("x")), _unit((p or {}).get("y"))
            if name not in POINT_NAMES or x is None or y is None:
                continue
            if any(q.name == name for q in points):
                continue
            at = _to_picture(crop, x, y)
            note = str((p or {}).get("note") or "").strip()
            if note and callout_problems(note, checker):
                note = ""
            points.append(AnnotationPoint(name=name, x=at.x, y=at.y, note=note[:80]))
        names = {q.name for q in points}
        connections = []
        for c in raw.get("connections") or []:
            a, _, b = str(c).partition("-")
            if a in names and b in names and a != b and f"{a}-{b}" not in connections:
                connections.append(f"{a}-{b}")
        regions: list[AnnotationRegion] = []
        for r in (raw.get("regions") or [])[:MAX_REGIONS]:
            kind = (r or {}).get("kind")
            pts = [
                _to_picture(crop, x, y)
                for q in (r or {}).get("points") or []
                if (x := _unit((q or {}).get("x"))) is not None
                and (y := _unit((q or {}).get("y"))) is not None
            ]
            if kind not in ("line", "area") or len(pts) < (2 if kind == "line" else 3):
                continue
            label = str((r or {}).get("label") or "").strip()
            if label and callout_problems(label, checker):
                label = ""
            regions.append(AnnotationRegion(label=label[:60], kind=kind, points=pts[:24]))
        callout = " ".join(str(raw.get("callout") or "").split())
        if callout and callout_problems(callout, checker):
            callout = ""
        if not points and not regions and not callout:
            continue
        side = raw.get("side") if raw.get("side") in ("left", "right") else ""
        certainty = raw.get("certainty")
        out.append(
            AdviceAnnotation(
                frame=fid,
                frame_index=int(sent.get("frame_index") or 0),
                t_s=float(sent.get("t_s") or 0.0),
                body_part=str(raw.get("body_part") or "")[:60],
                side=side,
                callout=callout,
                points=points,
                connections=connections,
                regions=regions,
                certainty=certainty if certainty in ("clear", "likely", "unsure") else "likely",
            )
        )
        if len(out) >= MAX_ANNOTATED_FRAMES:
            break
    return out


def _summary_of_shown(suggestions: list, noted: list) -> str:
    """One or two plain sentences on the findings a result shows. Used in place of the
    model's summary when part of its answer was dropped; "" when nothing is shown (the
    page then gives its own conclusion)."""

    def areas(items) -> str:
        names = list(dict.fromkeys(domains.DOMAIN_LABELS.get(i.domain, "") for i in items))
        names = [n for n in names if n]
        return f" ({', '.join(names)})" if names else ""

    def count(n: int, one: str, many: str) -> str:
        return f"{n} {one if n == 1 else many}"

    parts = []
    if suggestions:
        n = len(suggestions)
        parts.append(
            f"{count(n, 'suggestion', 'suggestions')} to try from this clip{areas(suggestions)}."
        )
    elif noted:
        parts.append("No technique change is recommended from this clip.")
    if noted:
        n = len(noted)
        parts.append(
            f"{count(n, 'measured difference', 'measured differences')} between your own "
            f"stroke cycles {'is' if n == 1 else 'are'} shown as "
            f"{'an observation' if n == 1 else 'observations'}{areas(noted)}."
        )
    return " ".join(parts)


def _settle_source(item: dict, checker: "Checker") -> None:
    """A measurement that could not be made does not take a visible thing down with it: when
    a piece that was seen also names an unavailable measurement, that reference is dropped
    and the piece stands on what was seen (it says so). A reference that does not exist is
    left in, and refuses the piece as before."""
    if checker.source(item) != "both":
        return
    gone = [r for r in item["evidence_refs"] if checker.metrics.get(r) == "unavailable"]
    if not gone:
        return
    item["evidence_refs"] = [r for r in item["evidence_refs"] if r not in gone]
    note = f"The measurement named with it ({', '.join(gone)}) could not be made in this clip."
    item["limitations"] = " ".join(x for x in (item.get("limitations", ""), note) if x)
    if not item["evidence_refs"]:
        item["evidence_source"] = "visual"
        item["measurement_agreement"] = "no_measurement"


def _area_review(answer: dict, checker: "Checker") -> list[AdviceAreaReview]:
    """What the model reported area by area, kept when it invents no number and no frame."""
    out = []
    for a in answer.get("area_review") or []:
        area = a.get("area", "")
        if area not in AREAS or any(x.area == area for x in out):
            continue
        seen = str(a.get("seen", ""))
        if _ungrounded([seen], checker.allowed) or UNSAFE.search(seen) or IDEAL.search(seen):
            seen = ""
        if set(FRAME_ID.findall(seen)) - set(checker.frames):
            seen = ""
        visibility = a.get("visibility") if checker.frames else "not_visible"
        out.append(
            AdviceAreaReview(
                area=area,
                domain=AREAS[area],
                visibility=visibility
                if visibility in ("clear", "partial", "not_visible")
                else "partial",
                seen=seen if checker.frames else "",
                frames=[f for f in a.get("frames") or [] if f in checker.frames],
            )
        )
    return out


def check(answer: dict, profile: dict, frames: list[dict] | None = None) -> dict:
    """Split a model answer into what passed and what was dropped, piece by piece.
    `frames`: the frames that were sent with the request (visual_frames refs)."""
    checker = Checker(profile, frames, answer.get("area_review"))
    kept = {"observations": [], "consistent": [], "suggestions": [], "rejected": []}
    kept["area_review"] = _area_review(answer, checker)
    for kind in ("observations", "consistent", "suggestions"):
        for item in answer.get(kind, []):
            item["evidence_refs"] = [
                _canonical_ref(ref, profile, checker.metrics) for ref in item["evidence_refs"]
            ]
            if kind == "suggestions":
                _settle_source(item, checker)
    for kind, target in (("observations", "observation"), ("consistent", "consistent")):
        for item in answer.get(kind, []):
            reasons = checker.statement(item)
            if reasons:
                kept["rejected"].append(
                    AdviceRejected(
                        kind=target, title=item["statement"][:120], reasons=reasons, piece=item
                    )
                )
            else:
                kept[kind].append(
                    AdviceObservation(
                        statement=item["statement"],
                        evidence_refs=item["evidence_refs"],
                        times_s=item["times_s"],
                        frames=list(item.get("frames") or []),
                    )
                )
    families: dict[str, int] = {}  # underlying measurement -> the suggestion that has it
    for item in answer.get("suggestions", []):
        reasons = checker.suggestion(item)
        source = checker.source(item)
        cycles = claim_evidence.claim_cycles(item, checker.frames)
        links: list[dict] = []
        comparison = None
        placement = claim_evidence.Placement("", [], False)
        if not reasons and source != "measured":
            # Advice 1.8: what each named measurement is to this claim, and which one (if
            # any) can headline the card.
            parts = claim_evidence.claim_parts(item)
            moments = claim_evidence.claim_moments(item)
            for key in dict.fromkeys(
                k for k in map(claim_evidence.key_of, item["evidence_refs"]) if k
            ):
                relation = claim_evidence.link(key, parts, moments)
                links.append(
                    {"key": key, "relation": relation, "why": claim_evidence.WHY[relation]}
                )
            direct = [x["key"] for x in links if x["relation"] == "direct"]
            comparison = advice_evidence.comparison_for(
                direct, checker.profile
            ) or checker.comparison(item)
            if comparison is not None:
                relation = claim_evidence.link(
                    claim_evidence.key_of(comparison.metric_key or comparison.feature)
                    or comparison.feature,
                    parts,
                    moments,
                )
                placement = claim_evidence.place(
                    comparison, relation, cycles, str(item.get("pattern") or "posture")
                )
            if source == "both" and not direct:
                # Nothing it names measures what was seen: it stands on what was seen, and
                # the measurement is shown as context, never as confirmation.
                source = "visual"
                item["evidence_source"] = "visual"
                item["measurement_agreement"] = ""
        elif not reasons:
            comparison = checker.comparison(item)
            placement = claim_evidence.Placement("primary" if comparison else "", [], True)
        primary = placement.role == "primary" or source == "measured"
        family = advice_evidence.family_of(comparison.feature) if comparison and primary else ""
        if not family and source != "measured":
            # What was seen has no measurement to be told apart by: one finding per body
            # part and kind of movement within a domain.
            part = re.sub(r"[^a-z]+", " ", str(item.get("body_part", "")).lower()).strip()
            family = f"seen:{checker.domain(item)}:{part}:{item.get('pattern', '')}"
        if family and family in families:
            # Two suggestions on one measurement are one finding said twice: the first stays.
            what = "thing seen" if family.startswith("seen:") else "measurement"
            reasons = [f"is about the same {what} as suggestion {families[family]}"]
        if reasons:
            kept["rejected"].append(
                AdviceRejected(
                    kind="suggestion", title=item["title"][:120], reasons=reasons, piece=item
                )
            )
            continue
        if family:
            families[family] = len(kept["suggestions"]) + 1
        cited = checker.cited_metrics(item)
        drill = checker.drills.get(item["drill_id"])
        limits = [str(item.get("limitations") or "").strip()]
        assessment = None
        if source == "measured":
            doubts = checker.tentative(item)
        else:
            assessment = claim_evidence.assess(
                item,
                checker.frames,
                checker.order,
                checker.area_visibility.get(checker.claim_area(item), ""),
                links,
                checker.metrics,
                checker.camera_moved,
                checker.far_side(item),
            )
            doubts = assessment["doubts"]
            # The measurement's own weaknesses are said beside it; they do not decide how
            # sure what was seen is.
            limits += [
                f"The measurement named with it ({x['key']}) is marked limited in this clip."
                for x in links
                if x["relation"] == "direct" and checker.metrics.get(x["key"]) == "limited"
            ]
            limits += [
                f"The {claim_evidence.LABEL.get(x['key'], x['key'])} is shown as context, "
                "not as confirmation: it does not measure this moment of the stroke."
                if x["relation"] == "context"
                else f"The {claim_evidence.LABEL.get(x['key'], x['key'])} is about another "
                "part of the stroke and is not evidence for this."
                for x in links
                if x["relation"] != "direct"
            ]
            if comparison is not None and placement.emphasise_outlier:
                limits += comparison.caveats
        kept["suggestions"].append(
            AdviceSuggestion(
                id=f"s{len(kept['suggestions']) + 1}",
                title=item["title"],
                category=item["category"],
                noticed=item["noticed"],
                why_it_may_matter=item["why_it_may_matter"],
                try_this=item["try_this"],
                drill_id=drill["drill_id"] if drill else "",  # an unknown drill is dropped
                drill_name=drill["name"] if drill else "",
                drill_how=item["drill_note"],
                check_next_time=item["check_next_time"],
                confidence=item["confidence"],
                cycles_supporting=item["cycles_supporting"],
                evidence_refs=item["evidence_refs"],
                times_s=item["times_s"],
                tentative=bool(doubts),
                tentative_reasons=doubts,
                evidence_basis="exploratory" if checker.exploratory(item) else "measured",
                comparison=comparison,
                domain=checker.domain(item),
                metric_keys=cited,
                metric_status={k: checker.metrics[k] for k in cited},
                evidence_source=source,
                body_part=str(item.get("body_part") or ""),
                visual_frames=[f["id"] for f in checker.cited_frames(item)]
                if source != "measured"
                else [],
                visual_confidence=""
                if source == "measured"
                else ("tentative" if doubts else "clear"),
                pattern=item.get("pattern", "") if source != "measured" else "",
                agreement=item.get("measurement_agreement", "") if source != "measured" else "",
                limitations=list(dict.fromkeys(x for x in limits if x)),
                claim_cycles=cycles if source != "measured" else [],
                measurement_links=[AdviceMeasurementLink(**x) for x in links],
                comparison_role=placement.role if comparison is not None else "",
                focus_cycles=placement.focus,
                assessment=AdviceAssessment(**assessment) if assessment else None,
                annotations=annotations_of(item, checker),
                **short_texts(item, checker),
            )
        )
    # Measured evidence first: an exploratory suggestion never leads the list.
    kept["suggestions"].sort(key=lambda s: s.evidence_basis == "exploratory")
    for n, s in enumerate(kept["suggestions"], 1):
        s.id = f"s{n}"
    kept["trusted_cycles"] = checker.followed_trusted
    return kept


# ---------- building the document ----------

SEEN_NOTHING = "The model was given measurements only, not the video."
SEEN_FRAMES = (
    "The model was shown {n} still frames of the video and the measurements, not the video "
    "itself: what happens between frames, speed, and anything above the water are not seen. "
    "What it reports as seen is its own reading of those frames."
)
LIMITATIONS = [
    "The suggestions are an AI model's interpretation of the frames and the measurements. "
    "They are ideas to try, not confirmed technique faults, and no coach has reviewed this "
    "swim.",
    SEEN_NOTHING,
    "One underwater side camera: movement toward or away from the camera, the far arm and "
    "the above-water recovery are not seen.",
    "Checked against synthetic swimmers and a few clips only; not validated for accuracy on "
    "real swimmers.",
]


def advice_id(analysis_id: str, profile_sha256: str, model: str) -> str:
    """The same analysis, measurements, model, prompt and version always give the same id,
    so opening a result or analysing again never pays for the same interpretation twice."""
    import hashlib

    from aquatrack.contracts import ADVICE_VERSION

    key = json.dumps([analysis_id, profile_sha256, model, PROMPT_VERSION, ADVICE_VERSION])
    return hashlib.sha256(key.encode()).hexdigest()[:20]


def _base(result: AnalysisResult, analysis_id: str, profile: dict, goals, level) -> dict:
    return {
        "video_id": result.video_id,
        "analysis_id": analysis_id,
        "profile_version": profile["profile_version"],
        "profile_sha256": motion_profile.digest(profile),
        "analysis_schema_version": result.schema_version,
        "engine_version": result.engine_version or __version__,
        "library_version": library.LIBRARY_VERSION,
        "general_practice": general_practice(goals, level),
    }


def findings(suggestions: list[AdviceSuggestion], noted: list) -> list[AdviceFinding]:
    """Every finding in display order: recommendations as the checks ordered them, then the
    observations, strongest first. One entry per finding; its id is also its frames' id."""
    out = [
        AdviceFinding(
            id=s.id,
            kind="recommendation",
            domain=s.domain,
            title=s.title,
            metric_keys=s.metric_keys,
        )
        for s in suggestions
    ]
    out += [
        AdviceFinding(
            id=n.id,
            kind="observation",
            domain=n.domain,
            title=n.title,
            metric_keys=[n.metric_key] if n.metric_key else [],
        )
        for n in noted
    ]
    for k, f in enumerate(out, 1):
        f.order = k
    return out


def deterministic(result, analysis_id, profile, goals, level, reason: str) -> Advice:
    # What was measured does not depend on a model having been asked.
    noted = advice_evidence.noted(profile)
    return Advice(
        **_base(result, analysis_id, profile, goals, level),
        source="deterministic",
        fallback_reason=reason,
        noted=noted,
        findings=findings([], noted),
    )


def build_advice(
    result: AnalysisResult,
    analysis_id: str,
    profile: dict,
    interpreter: Interpreter | None,
    goals: list[str] | None = None,
    level: str | None = None,
    visual=None,
) -> Advice:
    """The advice for one analysis. Never raises for a model problem: it falls back.
    `visual`: the frames to show the model (visual_frames.VisualPackage), or None: the
    advice then rests on the measurements alone, as before 1.7."""
    goals = goals or []
    shown = list(visual.frames) if visual is not None else []
    refs = [f.ref() for f in shown]
    if interpreter is None:
        return deterministic(result, analysis_id, profile, goals, level, "AI advice is not enabled")
    if not any(c.get("trusted") for c in profile["stroke_cycles"]["cycles"]):
        # Nothing was followed well enough to interpret: no call is made for it.
        return deterministic(
            result, analysis_id, profile, goals, level, "no stroke cycle could be measured"
        )
    payload = {
        "swimmer_goals": goals,
        "swimmer_level": level or "not given",
        "drills_you_may_choose": drill_list(),
        "data": profile,
        # The frames that follow this text, in order. With none, nothing can be reported
        # as seen and the answer must rest on the measurements.
        "frames": [{k: v for k, v in r.items() if k != "crop"} for r in refs],
        "frames_note": ""
        if shown
        else "No frame could be sent with this request: work from the measurements only, "
        'use evidence_source "measured", and report every area as "not_visible".',
    }
    try:
        if shown:
            answer, usage = interpreter.interpret(payload, shown)
        else:
            answer, usage = interpreter.interpret(payload)
        # As it came: the checks below settle references in place.
        raw_answer = json.loads(json.dumps(answer))
        kept = check(answer, profile, refs)
    except AdviceError as e:
        log.warning("advice model failed: %s", e)
        return deterministic(result, analysis_id, profile, goals, level, f"the AI call failed: {e}")
    except (KeyError, TypeError, ValueError) as e:  # an answer that does not fit the schema
        log.warning("advice answer unusable: %s", type(e).__name__)
        return deterministic(
            result, analysis_id, profile, goals, level, "the AI answer could not be read"
        )
    if not (kept["observations"] or kept["consistent"] or kept["suggestions"]):
        fallback = deterministic(
            result, analysis_id, profile, goals, level, "nothing in the AI answer passed the checks"
        )
        fallback.rejected = kept["rejected"]
        fallback.model_answer = raw_answer
        return fallback
    quality = [
        f"{q['problem']} ({q['affects']})" if q.get("affects") else q["problem"]
        for q in answer.get("data_quality", [])
        if not _ungrounded([q["problem"], q.get("affects", "")], _numbers(profile))
    ]
    # A difference a suggestion already shows is not shown twice.
    noted = advice_evidence.noted(
        profile,
        {
            advice_evidence.family_of(s.comparison.feature)
            for s in kept["suggestions"]
            # a comparison shown only as context does not stand in for an observation
            if s.comparison and s.comparison_role != "supplementary"
        },
    )
    summary = answer.get("summary", "")
    known = _numbers(profile) | {round(r["t_s"], d) for r in refs for d in (1, 2, 3)}
    if _ungrounded([summary], known) or UNSAFE.search(summary):
        summary = ""
    if set(FRAME_ID.findall(summary)) - {r["id"] for r in refs}:
        summary = ""
    if any(r.kind == "suggestion" for r in kept["rejected"]):
        # The summary was written for the whole answer and may point at a suggestion that
        # did not pass (seen on 2026-12-01: "try the rhythm cue", with no cue left to
        # show). Which of its sentences still hold cannot be told reliably, so it is
        # replaced by one written here from what is actually shown.
        summary = _summary_of_shown(kept["suggestions"], noted)
    return Advice(
        **_base(result, analysis_id, profile, goals, level),
        source="ai",
        model=interpreter.model,
        reasoning_effort=interpreter.reasoning,
        prompt_version=PROMPT_VERSION,
        usage=usage,
        trusted_cycles=kept["trusted_cycles"],
        summary=summary,
        data_quality=quality,
        observations=kept["observations"],
        consistent=kept["consistent"],
        suggestions=kept["suggestions"],
        noted=noted,
        findings=findings(kept["suggestions"], noted),
        rejected=kept["rejected"],
        model_answer=raw_answer,
        limitations=[
            SEEN_FRAMES.format(n=len(shown)) if shown and x == SEEN_NOTHING else x
            for x in LIMITATIONS
        ],
        visual=AdviceVisual(
            version=_visual_version(),
            images=len(shown),
            max_side=visual.budget.max_side,
            detail=visual.budget.detail,
            frames=refs,
            note=visual.note,
        )
        if visual is not None
        else None,
        area_review=kept["area_review"],
    )


def _visual_version() -> str:
    from aquatrack.analysis.visual_frames import VISUAL_VERSION

    return VISUAL_VERSION


class _StoredAnswer:
    """Gives back an answer that was stored with an earlier advice document."""

    def __init__(self, stored: dict):
        self.model = str(stored.get("model") or "")
        self.reasoning = str(stored.get("reasoning_effort") or "")
        self._answer = stored["model_answer"]
        self._usage = dict(stored.get("usage") or {})

    def interpret(self, payload: dict, images: list | None = None):
        return json.loads(json.dumps(self._answer)), self._usage


def recheck(
    stored: dict,
    result: AnalysisResult,
    profile: dict,
    goals: list[str] | None = None,
    level: str | None = None,
) -> Advice:
    """The checks of this version, run again on the answer stored with an earlier advice
    document (advice 1.7 on), with the frames that were sent then. No model is called:
    nothing is asked or paid for again. The stored document is not changed; the result is
    a new document (its `usage` is the original call's, which is not repeated)."""
    from aquatrack.analysis.visual_frames import Budget, VisualFrame, VisualPackage

    if not stored.get("model_answer"):
        raise AdviceError("this advice document has no stored answer to check again")
    if motion_profile.digest(profile) != stored.get("profile_sha256"):
        raise AdviceError("the profile is not the one the answer was made from")
    seen = stored.get("visual") or {}
    frames = [
        VisualFrame(
            id=f["id"],
            frame_index=f["frame_index"],
            t_s=f["t_s"],
            kind=f.get("kind", ""),
            sequence=f.get("sequence", ""),
            cycle=f.get("cycle"),
            phase=f.get("phase", ""),
            crop=tuple(f.get("crop") or (0.0, 0.0, 1.0, 1.0)),
        )
        for f in seen.get("frames") or []
    ]
    visual = (
        VisualPackage(
            frames=frames,
            budget=Budget(
                max_images=len(frames) or 1,
                max_side=int(seen.get("max_side") or 768),
                detail=str(seen.get("detail") or "high"),
            ),
            note=str(seen.get("note") or ""),
        )
        if seen
        else None
    )
    return build_advice(
        result, str(stored["analysis_id"]), profile, _StoredAnswer(stored), goals, level, visual
    )
