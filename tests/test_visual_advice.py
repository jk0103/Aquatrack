"""Advice 1.7: frames of the swim are shown to the model, and what it says it saw is checked
against the frames that were sent.

No model is called and no real picture is judged here. The frames are SYNTHETIC (a drawn
figure on a plain ground, made by this file) and the answers are HAND-WRITTEN: these tests
show that the frame package is built, serialised and budgeted as intended, and that the
checks keep and drop the right pieces. They say nothing about what a real model sees.
"""

import base64
import json

import cv2
import numpy as np
import pytest
from test_advice import FakeClient, FakeInterpreter, analysed, answer, suggestion, swimmer

from aquatrack.analysis import advice, advice_frames, visual_frames
from aquatrack.analysis import problem_frames as pf
from aquatrack.analysis.metrics.cycles import analyze_strokes
from aquatrack.analysis.processing import process
from aquatrack.analysis.visual_frames import Budget


@pytest.fixture(scope="module")
def swim(tmp_path_factory):
    """A synthetic swimmer, its analysis, and a small video with one drawn frame per
    analysed frame (the frame number is written into the picture's top-left pixels)."""
    raw = swimmer("alternating")
    result, profile = analysed(raw)
    processed = process(raw)
    strokes = analyze_strokes(processed.clean)
    view = pf.view_of(processed, strokes, result)
    path = tmp_path_factory.mktemp("video") / "synthetic.avi"
    w, h = 640, 360
    writer = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"MJPG"), 30, (w, h))
    for k in range(int(view.frame_indices.max()) + 1):
        img = np.full((h, w, 3), (120, 90, 40), np.uint8)
        img[:8, :8] = k % 256  # which frame this is, readable after decoding
        writer.write(img)
    writer.release()
    return {
        "result": result,
        "profile": profile,
        "view": view,
        "strokes": strokes,
        "video": path,
        "size": (w, h),
    }


def package(swim, **budget):
    return visual_frames.build(
        swim["view"],
        swim["profile"]["motion"],
        swim["profile"]["clip"],
        swim["video"],
        Budget(**budget) if budget else Budget(),
    )


def seen(**over):
    """A hand-written suggestion that says it was seen in frames."""
    base = suggestion(
        title="Legs stay below the line of the trunk through the stroke",
        category="legs",
        domain="kick_leg_position",
        noticed="The legs sit lower than the trunk in every frame of the sequences.",
        why_it_may_matter="A lower leg position may add drag.",
        try_this="Keep the kick compact and let the heels come near the surface.",
        evidence_refs=[],
        times_s=[],
        cycles_supporting=3,
    )
    base |= {
        "body_part": "hips and legs",
        "evidence_source": "visual",
        "frames": [],
        "pattern": "posture",
        "measurement_agreement": "no_measurement",
        "limitations": "",
    }
    return base | over


def advise(swim, pack, **reply):
    return advice.build_advice(
        swim["result"], "a1", swim["profile"], FakeInterpreter(answer(**reply)), visual=pack
    )


def refused(made) -> dict[str, str]:
    return {r.title: " ".join(r.reasons) for r in made.rejected}


# ---------- the frames that are sent ----------


def test_the_frames_are_in_time_order_within_the_budget_and_keep_their_place_in_the_video(swim):
    pack = package(swim)
    frames = pack.frames
    assert 0 < len(frames) <= visual_frames.DEFAULT_MAX_IMAGES
    assert [f.id for f in frames] == [f"F{k:02d}" for k in range(1, len(frames) + 1)]
    assert [f.t_s for f in frames] == sorted(f.t_s for f in frames)
    assert len({f.frame_index for f in frames}) == len(frames)  # no frame twice
    view = swim["view"]
    for f in frames:
        i = int(np.where(view.frame_indices == f.frame_index)[0][0])
        assert f.t_s == pytest.approx(float(view.timestamps_s[i]))
        # the picture is the video's own frame of that number
        img = cv2.imdecode(np.frombuffer(f.jpeg, np.uint8), cv2.IMREAD_COLOR)
        assert max(img.shape[:2]) <= visual_frames.DEFAULT_MAX_SIDE
        assert (img.shape[1], img.shape[0]) == (f.width, f.height)
        if f.crop == (0.0, 0.0, 1.0, 1.0):
            assert abs(int(img[2, 2, 0]) - f.frame_index % 256) <= 6


def test_several_cycles_are_shown_as_sequences_with_their_moments_and_a_kick_burst(swim):
    frames = package(swim).frames
    sequences: dict[str, list] = {}
    for f in frames:
        if f.kind == "sequence":
            sequences.setdefault(f.sequence, []).append(f)
    assert len(sequences) >= 2  # more than one stroke cycle
    for name, members in sequences.items():
        assert len(members) >= 4
        assert {f.cycle for f in members} == {int(name[1:])}
        assert {"reach", "catch", "mid-pull"} <= {f.phase for f in members}
    kick = [f for f in frames if f.kind == "kick"]
    assert len(kick) >= 3
    gaps = np.diff([f.t_s for f in kick])
    assert gaps.max() < 0.2  # close together: the kick is faster than the stroke
    assert any(f.kind == "overview" and f.crop == (0.0, 0.0, 1.0, 1.0) for f in frames)
    # the frames cover the swim, not one end of it
    clip = swim["profile"]["clip"]
    span = clip["swim_end_s"] - clip["swim_start_s"]
    assert frames[-1].t_s - frames[0].t_s > 0.5 * span


def test_the_budget_is_kept_for_any_size_and_can_switch_the_pictures_off(swim, monkeypatch):
    for n in (1, 6, 12, 24, 60):
        frames = package(swim, max_images=n).frames
        assert 0 < len(frames) <= n
    small = package(swim, max_images=12, max_side=256)
    assert all(max(f.width, f.height) <= 256 for f in small.frames)
    assert small.estimated_tokens() < package(swim, max_images=12, max_side=768).estimated_tokens()
    assert package(swim, max_images=0).frames == []
    monkeypatch.setenv("AQUATRACK_ADVICE_VISION", "off")
    assert Budget.from_env().max_images == 0
    monkeypatch.setenv("AQUATRACK_ADVICE_VISION", "on")
    monkeypatch.setenv("AQUATRACK_ADVICE_MAX_IMAGES", "5000")
    assert Budget.from_env().max_images == visual_frames.HARD_MAX_IMAGES


def test_a_long_swim_gets_no_more_pictures_than_a_short_one(swim):
    view = swim["view"]
    motion = json.loads(json.dumps(swim["profile"]["motion"]))
    many = [dict(c, cycle=k + 1) for k, c in enumerate(motion["cycles"] * 6)]
    planned = visual_frames.plan(view, dict(motion, cycles=many), swim["profile"]["clip"], Budget())
    assert len(planned) <= visual_frames.DEFAULT_MAX_IMAGES


def test_a_video_that_cannot_be_read_gives_no_pictures_and_says_why(swim, tmp_path):
    for path, why in ((None, "not at hand"), (tmp_path / "missing.mp4", "could not be opened")):
        pack = visual_frames.build(
            swim["view"], swim["profile"]["motion"], swim["profile"]["clip"], path
        )
        assert pack.frames == [] and why in pack.note
    # the advice is then made from the measurements, and nothing may be reported as seen
    pack = visual_frames.build(
        swim["view"], swim["profile"]["motion"], swim["profile"]["clip"], None
    )
    made = advise(swim, pack, suggestions=[seen(frames=["F01"])])
    assert made.suggestions == []
    assert "no frame was sent" in refused(made)[seen()["title"][:120]]
    assert made.visual.images == 0 and "measurements only" in " ".join(made.limitations)


def test_the_request_carries_each_frame_with_its_line_of_text_in_order(swim):
    pack = package(swim, max_images=8)
    client = FakeClient()
    made = advice.build_advice(
        swim["result"], "a1", swim["profile"], advice.OpenAIInterpreter(client=client), visual=pack
    )
    (request,) = client.requests  # one call, pictures and measurements together
    (turn,) = request["input"]
    parts = turn["content"]
    assert turn["role"] == "user" and parts[0]["type"] == "input_text"
    sent = json.loads(parts[0]["text"])
    assert [f["id"] for f in sent["frames"]] == [f.id for f in pack.frames]
    assert sent["frames_note"] == "" and "crop" not in sent["frames"][0]
    pictures = parts[1:]
    assert len(pictures) == 2 * len(pack.frames)
    for frame, label, image in zip(pack.frames, pictures[0::2], pictures[1::2], strict=True):
        assert label["type"] == "input_text" and label["text"].startswith(f"{frame.id} | t=")
        assert image["type"] == "input_image" and image["detail"] == "high"
        head, data = image["image_url"].split(",", 1)
        assert head == "data:image/jpeg;base64" and base64.b64decode(data) == frame.jpeg
    assert request["store"] is False and request["text"]["format"]["strict"] is True
    assert "input_video" not in json.dumps(request)[:2000]
    # what was shown is recorded with the advice; the pictures themselves are not
    assert made.visual.images == len(pack.frames)
    assert [f.id for f in made.visual.frames] == [f.id for f in pack.frames]
    assert "jpeg" not in json.dumps(made.to_firestore())
    assert f"shown {len(pack.frames)} still frames" in " ".join(made.limitations)


def test_the_prompt_asks_for_coaching_from_what_is_seen_and_keeps_the_numbers_measured():
    text = advice.SYSTEM
    for phrase in (
        "First look at the frames",
        "also when no measurement exists",
        "although nothing differs between the cycles",
        "Do not invent",
        "cannot be read from one picture",
        "Whole-cycle timing and the timing of a phase are different things",
        "Do not estimate an angle",
        "do not silently pick one",
    ):
        assert phrase in text, phrase
    item = advice.SCHEMA["properties"]["suggestions"]["items"]["properties"]
    assert item["evidence_source"]["enum"] == ["visual", "measured", "both"]
    assert {"frames", "pattern", "body_part", "measurement_agreement", "limitations"} <= set(item)
    areas = advice.SCHEMA["properties"]["area_review"]["items"]["properties"]["area"]["enum"]
    assert areas == [
        "body_alignment",
        "head_position",
        "arm_technique",
        "kick_leg_position",
        "stroke_rhythm",
    ]


# ---------- what was seen, checked against the frames ----------


def by_sequence(pack) -> dict[str, list[str]]:
    out: dict[str, list[str]] = {}
    for f in pack.frames:
        if f.kind == "sequence":
            out.setdefault(f.sequence, []).append(f.id)
    return out


def test_a_seen_posture_needs_no_measurement_and_no_difference_between_cycles(swim):
    pack = package(swim)
    seqs = list(by_sequence(pack).values())
    steady = [seqs[0][1], seqs[1][1], seqs[-1][2]]  # the same thing in three stroke cycles
    made = advise(swim, pack, suggestions=[seen(frames=steady)])
    (s,) = made.suggestions
    assert s.evidence_source == "visual" and s.visual_frames == steady
    assert s.metric_keys == [] and s.comparison is None and s.evidence_refs == []
    assert s.visual_confidence == "clear" and not s.tentative
    assert s.evidence_basis == "measured"  # not the pose-based "exploratory" leg label
    assert s.domain == "kick_leg_position" and s.body_part == "hips and legs"
    assert [f.kind for f in made.findings][:1] == ["recommendation"]


def test_a_limited_or_unavailable_measurement_does_not_silence_what_is_seen(swim):
    pack = package(swim)
    seqs = list(by_sequence(pack).values())
    cited = [seqs[0][0], seqs[1][0], seqs[-1][0]]
    profile = json.loads(json.dumps(swim["profile"]))
    status = {m["key"]: m for m in profile["metrics"]}
    status["leg_line_angle"]["status"] = "unavailable"
    status["body_line_angle"]["status"] = "limited"
    reply = answer(
        suggestions=[
            seen(frames=cited, evidence_source="both", evidence_refs=["leg_line_angle"]),
            seen(
                title="Hips sit low under the shoulders",
                body_part="hips",
                category="body_alignment",
                domain="body_position",
                frames=cited,
                evidence_source="both",
                evidence_refs=["body_line_angle"],
                measurement_agreement="agrees",
            ),
        ]
    )
    made = advice.build_advice(swim["result"], "a1", profile, FakeInterpreter(reply), visual=pack)
    legs, hips = made.suggestions
    # the measurement could not be made: the finding stands on what was seen, and says so
    assert legs.evidence_source == "visual" and legs.evidence_refs == []
    assert "could not be made in this clip" in " ".join(legs.limitations)
    # the measurement is limited: it is named beside the finding and does not make the
    # visual observation tentative
    assert hips.evidence_source == "both" and hips.metric_status == {"body_line_angle": "limited"}
    assert hips.visual_confidence == "clear" and not hips.tentative
    assert "marked limited" in " ".join(hips.limitations)
    assert made.rejected == []


def test_measured_only_and_seen_and_both_stand_side_by_side(swim):
    pack = package(swim)
    seqs = list(by_sequence(pack).values())
    made = advise(
        swim,
        pack,
        suggestions=[
            suggestion(title="Rhythm", category="timing", evidence_refs=["cycle_duration"]),
            seen(frames=[seqs[0][0], seqs[1][0]]),
            seen(
                title="Head lifts ahead of the shoulders",
                body_part="head",
                category="head",
                domain="body_position",
                frames=[seqs[0][2], seqs[1][2]],
                evidence_source="both",
                evidence_refs=["head_height"],
                measurement_agreement="agrees",
            ),
            seen(
                title="The left elbow straightens early in the pull",
                body_part="left arm",
                category="arm_path",
                domain="arm_technique",
                pattern="movement",
                frames=seqs[0][-3:],
            ),
        ],
    )
    got = {s.title: s for s in made.suggestions}
    assert len(got) == 4 and made.rejected == []  # four findings, none cut off
    assert [s.evidence_source for s in made.suggestions] == ["measured", "visual", "both", "visual"]
    assert got["Rhythm"].visual_frames == [] and got["Rhythm"].visual_confidence == ""
    assert got["Head lifts ahead of the shoulders"].metric_keys == ["head_height"]
    assert {s.domain for s in made.suggestions} == {
        "stroke_rhythm",
        "kick_leg_position",
        "body_position",
        "arm_technique",
    }


def test_what_cannot_have_been_seen_is_refused_piece_by_piece(swim):
    pack = package(swim)
    seqs = list(by_sequence(pack).values())
    first, other = seqs[0], seqs[1]
    made = advise(
        swim,
        pack,
        suggestions=[
            seen(title="No frame", frames=[]),
            seen(title="Unknown frame", frames=["F99"]),
            seen(title="Frame named in the text", frames=[first[0]], noticed="Clear in F98."),
            seen(title="Movement from one picture", pattern="movement", frames=[first[0]]),
            seen(
                title="Movement from separate pictures",
                pattern="movement",
                frames=[first[0], other[0]],
            ),
            seen(title="Cycles from one cycle", pattern="between_cycles", frames=first[:2]),
            seen(title="Made-up time", frames=[first[0]], times_s=[first and 1234.5]),
            seen(
                title="Made-up angle",
                frames=[first[0], other[0]],
                noticed="The knee bends to 137 degrees.",
            ),
            seen(
                title="Ideal angle",
                frames=[first[0], other[0]],
                try_this="The correct elbow angle is about a right angle.",
            ),
            seen(title="Kept", body_part="feet", frames=[first[0], other[0]]),
        ],
    )
    assert [s.title for s in made.suggestions] == ["Kept"]
    why = refused(made)
    assert "names no frame" in why["No frame"]
    assert "not sent: F99" in why["Unknown frame"]
    assert "not sent: F98" in why["Frame named in the text"]
    assert "movement cannot be read" in why["Movement from one picture"]
    assert "movement cannot be read" in why["Movement from separate pictures"]
    assert "without frames from two of them" in why["Cycles from one cycle"]
    assert "outside the clip" in why["Made-up time"]
    assert "not in the measurements: 137" in why["Made-up angle"]
    assert "ideal angle" in why["Ideal angle"]


def test_a_movement_is_kept_when_frames_follow_each_other(swim):
    pack = package(swim)
    first = list(by_sequence(pack).values())[0]
    kick = [f.id for f in pack.frames if f.kind == "kick"]
    made = advise(
        swim,
        pack,
        suggestions=[
            seen(
                title="Arm",
                body_part="left arm",
                category="arm_path",
                domain="arm_technique",
                pattern="movement",
                frames=first[-2:],
            ),
            seen(title="Kick", body_part="feet", pattern="movement", frames=kick[:3]),
        ],
    )
    assert [s.title for s in made.suggestions] == ["Arm", "Kick"]


def test_visual_confidence_is_decided_from_the_frames_not_from_a_measurement(swim):
    pack = package(swim)
    seqs = list(by_sequence(pack).values())
    made = advise(
        swim,
        pack,
        area_review=[
            {
                "area": "arm_technique",
                "visibility": "partial",
                "seen": "The far arm is hidden.",
                "frames": [],
            },
            {"area": "stroke_rhythm", "visibility": "not_visible", "seen": "", "frames": []},
        ],
        suggestions=[
            seen(title="One picture", body_part="knees", frames=[seqs[0][0]]),
            seen(
                title="Seen one way, measured another",
                body_part="head",
                category="head",
                domain="body_position",
                frames=[seqs[0][1], seqs[1][1]],
                evidence_source="both",
                evidence_refs=["head_height"],
                measurement_agreement="disagrees",
            ),
            seen(
                title="Right arm crosses over",
                body_part="right arm",
                category="arm_path",
                domain="arm_technique",
                frames=[seqs[0][2], seqs[1][2]],
            ),
            seen(
                title="Rhythm looks uneven",
                body_part="whole stroke",
                category="timing",
                domain="stroke_rhythm",
                frames=[seqs[0][3], seqs[1][3]],
            ),
        ],
    )
    got = {s.title: s for s in made.suggestions}
    assert got["One picture"].visual_confidence == "tentative"
    assert "one frame only" in " ".join(got["One picture"].tentative_reasons)
    both = got["Seen one way, measured another"]
    assert both.agreement == "disagrees" and both.tentative  # kept, with the disagreement said
    assert "point different ways" in " ".join(both.tentative_reasons)
    far = got["Right arm crosses over"]
    assert far.tentative and any("partly" in r for r in far.tentative_reasons)
    # the model itself reported that the rhythm cannot be seen in the frames
    assert "reported not to show" in refused(made)["Rhythm looks uneven"]
    assert [a.area for a in made.area_review] == ["arm_technique", "stroke_rhythm"]
    assert made.area_review[0].domain == "arm_technique"


def test_two_findings_about_the_same_thing_seen_are_one(swim):
    pack = package(swim)
    seqs = list(by_sequence(pack).values())
    made = advise(
        swim,
        pack,
        suggestions=[
            seen(title="Legs low", frames=[seqs[0][0], seqs[1][0]]),
            seen(title="Legs low again", frames=[seqs[0][1], seqs[1][1]]),
            seen(title="Feet", body_part="feet and ankles", frames=[seqs[0][2], seqs[1][2]]),
        ],
    )
    assert [s.title for s in made.suggestions] == ["Legs low", "Feet"]
    assert "same thing seen as suggestion 1" in refused(made)["Legs low again"]


def test_the_area_review_describes_and_invents_neither_numbers_nor_frames(swim):
    pack = package(swim)
    ids = [f.id for f in pack.frames]
    made = advise(
        swim,
        pack,
        suggestions=[],
        area_review=[
            {
                "area": "body_alignment",
                "visibility": "clear",
                "seen": "The body lies level.",
                "frames": ids[:2] + ["F99"],
            },
            {
                "area": "head_position",
                "visibility": "clear",
                "seen": "The head is 31.5 degrees up.",
                "frames": [],
            },
            {
                "area": "kick_leg_position",
                "visibility": "partial",
                "seen": "See F97.",
                "frames": [],
            },
            {"area": "nonsense", "visibility": "clear", "seen": "x", "frames": []},
        ],
    )
    review = {a.area: a for a in made.area_review}
    assert set(review) == {"body_alignment", "head_position", "kick_leg_position"}
    assert review["body_alignment"].frames == ids[:2]  # the unknown frame is dropped
    assert review["body_alignment"].seen == "The body lies level."
    assert review["head_position"].seen == "" and review["kick_leg_position"].seen == ""
    assert review["head_position"].domain == "body_position"


# ---------- the frames a finding is shown with ----------


def test_a_seen_finding_is_shown_with_the_frames_it_cites_and_nothing_is_drawn(swim):
    pack = package(swim)
    seqs = list(by_sequence(pack).values())
    cited = [seqs[0][0], seqs[1][0], seqs[-1][0]]
    made = advise(
        swim,
        pack,
        suggestions=[
            seen(frames=cited),
            suggestion(title="Rhythm", category="timing", evidence_refs=["cycle_duration"]),
        ],
    )
    chosen = advice_frames.select(
        made, swim["result"], swim["view"], swim["strokes"], swim["profile"]["motion"]
    )
    groups = {g.suggestion_id: g for g in chosen.suggestions}
    visual = groups[next(s.id for s in made.suggestions if s.evidence_source == "visual")]
    sent = {f.id: f for f in pack.frames}
    assert visual.evidence == "visual" and visual.kind == "recommendation"
    assert [f.frame_index for f in visual.frames] == [sent[i].frame_index for i in cited]
    assert [f.t_s for f in visual.frames] == [pytest.approx(sent[i].t_s) for i in cited]
    for f in visual.frames:
        assert f.plain and f.skeleton is None and f.arrows == [] and f.measure == ""
        assert len(f.focus) == 4 and f.frame_id == f"{visual.suggestion_id}-{f.frame_index}"
    measured = groups[next(s.id for s in made.suggestions if s.evidence_source == "measured")]
    assert measured.evidence != "visual" and all(not f.plain for f in measured.frames)


def test_frames_follow_the_measurement_the_findings_numbers_are_of(swim):
    """9X: a finding about whole-cycle times was pictured by a phase interval it cited
    second. The frames now show the compared value: both ends of whole cycles."""
    made = advise(
        swim,
        None,
        suggestions=[
            suggestion(
                title="Two cycles were shorter",
                category="timing",
                evidence_refs=[
                    "cycle_duration",
                    "motion.comparisons_over_trusted_cycles.catch_to_mid_pull_s",
                ],
            )
        ],
    )
    (s,) = made.suggestions
    assert s.comparison.metric_key == "cycle_duration"
    chosen = advice_frames.select(
        made, swim["result"], swim["view"], swim["strokes"], swim["profile"]["motion"]
    )
    (group,) = [g for g in chosen.suggestions if g.suggestion_id == s.id]
    assert group.feature == "cycle_duration_s" and group.metric_key == "cycle_duration"
    assert "whole" in group.shows
    assert {f.role for f in group.frames} == {"start", "end"}
    assert all("catch" not in f.caption.lower() for f in group.frames)
    assert any("whole cycle" in f.measure for f in group.frames)


# ---------- an example document for the result page ----------

EXAMPLE = (
    __import__("pathlib").Path(__file__).resolve().parents[1]
    / "docs"
    / "analysis-9y"
    / "fixtures"
    / "visual_findings.json"
)
EXAMPLE_LABEL = (
    "EXAMPLE DATA, NOT A SWIMMER'S RESULT. A synthetic swimmer; the frames are drawn "
    "placeholders and the model answer is hand-written. Nothing here was seen by a model."
)


def example(swim) -> dict:
    pack = package(swim)
    seqs = list(by_sequence(pack).values())
    made = advise(
        swim,
        pack,
        area_review=[
            {
                "area": "body_alignment",
                "visibility": "clear",
                "seen": "Example: the trunk lies close to level in the sequences.",
                "frames": [seqs[0][0], seqs[1][0]],
            },
            {
                "area": "head_position",
                "visibility": "partial",
                "seen": "Example: the head is partly behind the arm.",
                "frames": [],
            },
            {
                "area": "kick_leg_position",
                "visibility": "clear",
                "seen": "Example: the legs sit below the line of the trunk.",
                "frames": [seqs[0][1]],
            },
            {"area": "arm_technique", "visibility": "clear", "seen": "", "frames": []},
            {"area": "stroke_rhythm", "visibility": "not_visible", "seen": "", "frames": []},
        ],
        suggestions=[
            seen(frames=[seqs[0][1], seqs[1][1], seqs[-1][1]]),
            seen(
                title="Head lifts ahead of the shoulders",
                body_part="head",
                category="head",
                domain="body_position",
                frames=[seqs[0][2], seqs[1][2]],
                evidence_source="both",
                evidence_refs=["head_height"],
                measurement_agreement="agrees",
                limitations="The head is partly behind the arm in these frames.",
            ),
            seen(
                title="The left elbow straightens early in the pull",
                body_part="left arm",
                category="arm_path",
                domain="arm_technique",
                pattern="movement",
                frames=seqs[0][-2:],
            ),
            seen(title="One picture of the knees", body_part="knees", frames=[seqs[0][0]]),
            suggestion(title="Example rhythm", category="timing", evidence_refs=["cycle_duration"]),
        ],
    )
    chosen = advice_frames.select(
        made, swim["result"], swim["view"], swim["strokes"], swim["profile"]["motion"]
    )
    made.created_at = chosen.created_at = "2026-12-01T00:00:00+00:00"
    doc = json.loads(made.model_dump_json()) | {"profile_sha256": "0" * 64}
    frames = json.loads(chosen.model_dump_json())
    for group in frames["suggestions"]:
        for f in group["frames"]:
            f["image"] = (
                f"analysis/EXAMPLE_UID/EXAMPLE_VIDEO/EXAMPLE_ANALYSIS/frames/advice-example/{f['frame_index']}.jpg"
            )
    return {"_example": EXAMPLE_LABEL, "advice": doc, "frames": frames}


def test_the_example_document_is_what_the_code_produces(swim):
    assert EXAMPLE.exists(), "run: uv run python tests/test_visual_advice.py"
    assert json.loads(EXAMPLE.read_text()) == json.loads(json.dumps(example(swim)))


if __name__ == "__main__":
    import tempfile
    from pathlib import Path

    class _Factory:
        def mktemp(self, name):
            return Path(tempfile.mkdtemp(prefix=name))

    made = example(swim.__wrapped__(_Factory()))
    EXAMPLE.parent.mkdir(parents=True, exist_ok=True)
    EXAMPLE.write_text(json.dumps(made, indent=1, sort_keys=True) + "\n")
    print("wrote", EXAMPLE)


# ---------- the scenarios checked before the first real request (Phase 9Z) ----------


def test_repeated_visible_patterns_in_head_legs_and_arm_are_kept_without_any_number(swim):
    pack = package(swim)
    seqs = list(by_sequence(pack).values())
    profile = json.loads(json.dumps(swim["profile"]))
    for m in profile["metrics"]:  # no measurement stands behind any of them
        if m["key"] in ("head_height", "leg_line_angle", "body_line_angle"):
            m["status"] = "limited"
    profile["motion"]["tracking_of_followed_side"] = {
        j: {"usable_share": 0.2} for j in ("shoulder", "elbow", "wrist", "hip", "knee", "ankle")
    }  # the pose tracker missed the joints most of the time
    reply = answer(
        suggestions=[
            seen(
                title="Head stays lifted ahead of the shoulders",
                body_part="head",
                category="head",
                domain="body_position",
                frames=[seqs[0][1], seqs[1][1], seqs[-1][1]],
            ),
            seen(frames=[seqs[0][2], seqs[1][2], seqs[-1][2]]),
            seen(
                title="The left hand crosses under the body in the pull",
                body_part="left arm",
                category="arm_path",
                domain="arm_technique",
                pattern="movement",
                frames=seqs[0][-3:],
            ),
        ]
    )
    made = advice.build_advice(swim["result"], "a1", profile, FakeInterpreter(reply), visual=pack)
    assert [s.domain for s in made.suggestions] == [
        "body_position",
        "kick_leg_position",
        "arm_technique",
    ]
    assert all(s.evidence_source == "visual" and s.metric_keys == [] for s in made.suggestions)
    assert all(s.visual_confidence == "clear" for s in made.suggestions)
    assert made.rejected == []
    # the whole answer is kept as it came, for a replay without another request
    assert [s["title"] for s in made.model_answer["suggestions"]] == [
        s.title for s in made.suggestions
    ]


def test_claims_that_nothing_in_front_of_the_model_supports_are_refused(swim):
    pack = package(swim)
    seqs = list(by_sequence(pack).values())
    two = [seqs[0][0], seqs[1][0]]
    made = advise(
        swim,
        pack,
        area_review=[
            {"area": "arm_technique", "visibility": "not_visible", "seen": "", "frames": []},
            {"area": "kick_leg_position", "visibility": "clear", "seen": "", "frames": []},
        ],
        suggestions=[
            seen(title="Made-up frame", body_part="hips", frames=["F77"]),
            seen(
                title="The right hand slips outward in the recovery",
                body_part="right arm",
                category="arm_path",
                domain="arm_technique",
                frames=two,
            ),
            seen(
                title="Knee angle",
                body_part="knee",
                noticed="The knee bends to 141 degrees.",
                frames=two,
            ),
            seen(
                title="The kick gives little propulsion",
                body_part="feet",
                noticed="The kick produces little propulsion.",
                frames=two,
            ),
            seen(
                title="Legs low",
                body_part="legs",
                why_it_may_matter="A lower leg position may add drag.",  # a possibility: allowed
                frames=two,
            ),
        ],
    )
    assert [s.title for s in made.suggestions] == ["Legs low"]
    why = refused(made)
    assert "not sent: F77" in why["Made-up frame"]
    assert "reported not to show" in why["The right hand slips outward in the recovery"]
    assert "not in the measurements: 141" in why["Knee angle"]
    assert 'about "propulsion" as observed' in why["The kick gives little propulsion"]
    # every refused piece is kept as written, and the whole answer too
    assert len(made.model_answer["suggestions"]) == 5
    assert {r.piece["title"] for r in made.rejected} == set(why)


def test_the_experimental_level_reference_is_not_given_to_the_model(swim):
    pack = package(swim, max_images=6)
    client = FakeClient()
    advice.build_advice(
        swim["result"], "a1", swim["profile"], advice.OpenAIInterpreter(client=client), visual=pack
    )
    sent = client.requests[0]["input"][0]["content"][0]["text"]
    assert "surface_reference" not in sent and "vanishing" not in sent
    assert "@" not in sent and ".mp4" not in sent and "uid" not in json.loads(sent)["data"]
    assert client.requests[0]["store"] is False
    assert client.requests[0]["reasoning"] == {"effort": "high"}
