"""Frames 1.5 / advice 1.9: a finding the coaching model saw is drawn on its frames, from the
pose model's points where they are usable, from the coaching model's own marks where they
are not, or from both. Synthetic swimmer and hand-written model answers (no model call)."""

import dataclasses

import numpy as np
import pytest
from test_visual_advice import advise, by_sequence, package, seen, swim  # noqa: F401

from aquatrack.analysis import advice, advice_frames, frame_annotations
from aquatrack.analysis.problem_frames import SIDE_JOINTS


def arm_finding(frames, **over):
    return seen(
        title="Left elbow looks almost straight as the hand passes under the shoulder",
        category="arm_path",
        domain="arm_technique",
        body_part="left arm",
        noticed=(
            "In F02–F03 the left elbow looks almost straight under the shoulder. "
            "The same shape appears in cycle 2."
        ),
        try_this="Let the elbow bend a little as the hand passes under the shoulder.",
        frames=frames,
        **over,
    )


def mark(frame, **over):
    base = {
        "frame": frame,
        "side": "left",
        "body_part": "left arm",
        "points": [
            {"name": "shoulder", "x": 0.40, "y": 0.40, "note": ""},
            {"name": "elbow", "x": 0.50, "y": 0.55, "note": "nearly straight"},
            {"name": "wrist", "x": 0.60, "y": 0.70, "note": ""},
            {"name": "hand", "x": 0.64, "y": 0.75, "note": ""},
        ],
        "connections": ["shoulder-elbow", "elbow-wrist", "wrist-hand"],
        "regions": [],
        "callout": "The left elbow looks almost straight here under the shoulder.",
        "certainty": "likely",
    }
    return base | over


def true_mark(swim, pack, frame, names=("shoulder", "elbow", "wrist", "hand"), **over):  # noqa: F811
    """A mark placed where the synthetic swimmer's joints really are in that frame, in the
    0-1 coordinates of the cut-out the model was shown (as a model that sees well would)."""
    sent = {f.id: f for f in pack.frames}[frame]
    view = swim["view"]
    i = int(np.flatnonzero(np.asarray(view.frame_indices) == sent.frame_index)[0])
    x0, y0, x1, y1 = sent.crop

    def crop_of(p):
        return (float((p[0] - x0) / (x1 - x0)), float((p[1] - y0) / (y1 - y0)))

    true = {n: view.xy[i, SIDE_JOINTS["left"][n]] for n in ("shoulder", "elbow", "wrist")}
    true["hand"] = true["wrist"] + (true["wrist"] - true["elbow"]) * 0.3
    points = []
    for n in names:
        x, y = crop_of(true[n])
        points.append(
            {"name": n, "x": x, "y": y, "note": "nearly straight" if n == "elbow" else ""}
        )
    return mark(frame, points=points, **over)


def frames_of(swim, made, view=None):  # noqa: F811
    chosen = advice_frames.select(
        made, swim["result"], view or swim["view"], swim["strokes"], swim["profile"]["motion"]
    )
    return {g.suggestion_id: g for g in chosen.suggestions}


def hidden(view, frame_index, names, side="left"):
    """The view with these of the pose model's points unusable in one frame."""
    i = int(np.flatnonzero(np.asarray(view.frame_indices) == frame_index)[0])
    observed = view.observed.copy()
    for n in names:
        observed[i, 0 if n == "head" else SIDE_JOINTS[side][n]] = False
    return dataclasses.replace(view, observed=observed)


def cited(swim):  # noqa: F811
    pack = package(swim)
    seq = list(by_sequence(pack).values())[0]
    return pack, seq[:3]


def test_pose_estimator_points_are_used_where_they_are_usable(swim):  # noqa: F811
    pack, frames = cited(swim)
    made = advise(swim, pack, suggestions=[arm_finding(frames)])
    (s,) = made.suggestions
    assert s.annotations == []  # the model marked nothing
    group = frames_of(swim, made)[s.id]
    assert group.evidence == "visual" and len(group.frames) == 3
    for f in group.frames:
        assert f.skeleton.source == "pose_estimator"
        assert [j.name for j in f.skeleton.joints] == ["shoulder", "elbow", "wrist"]
        assert f.skeleton.angle_deg is None  # nothing is measured from a seen finding's marks
        assert f.callout is not None and f.callout.source == "finding"
        assert f.callout.joint == "left elbow"
    assert "pose model" in group.shows


def test_gpt_points_are_drawn_where_the_pose_has_none(swim):  # noqa: F811
    pack, frames = cited(swim)
    sent = {f.id: f for f in pack.frames}
    made = advise(
        swim,
        pack,
        suggestions=[arm_finding(frames, annotations=[true_mark(swim, pack, frames[0])])],
    )
    (s,) = made.suggestions
    (a,) = s.annotations
    elbow = next(p for p in a.points if p.name == "elbow")
    # mapped from the cut-out the model was shown back onto the whole picture: the joint
    i = int(np.flatnonzero(swim["view"].frame_indices == sent[frames[0]].frame_index)[0])
    real = swim["view"].xy[i, SIDE_JOINTS["left"]["elbow"]]
    assert (elbow.x, elbow.y) == pytest.approx(tuple(real), abs=2e-4)
    view = hidden(swim["view"], sent[frames[0]].frame_index, ["shoulder", "elbow", "wrist"])
    group = frames_of(swim, made, view)[s.id]
    first = next(f for f in group.frames if f.frame_index == sent[frames[0]].frame_index)
    assert first.skeleton.source == "gpt_generated"
    assert {j.source for j in first.skeleton.joints} == {"gpt_generated"}
    assert [j.name for j in first.skeleton.joints] == ["shoulder", "elbow", "wrist", "hand"]
    assert first.callout.source == "model" and first.callout.text == a.callout
    assert first.callout.to == (elbow.x, elbow.y)
    assert next(j for j in first.skeleton.joints if j.name == "elbow").note == "nearly straight"
    # the frames the model did not mark keep the pose model's points
    assert all(f.skeleton.source == "pose_estimator" for f in group.frames if f is not first)
    assert "coaching model" in group.shows


def test_hybrid_keeps_each_points_source(swim):  # noqa: F811
    pack, frames = cited(swim)
    sent = {f.id: f for f in pack.frames}
    made = advise(
        swim,
        pack,
        suggestions=[arm_finding(frames, annotations=[true_mark(swim, pack, frames[0])])],
    )
    (s,) = made.suggestions
    view = hidden(swim["view"], sent[frames[0]].frame_index, ["elbow"])
    group = frames_of(swim, made, view)[s.id]
    first = next(f for f in group.frames if f.frame_index == sent[frames[0]].frame_index)
    by = {j.name: j.source for j in first.skeleton.joints}
    assert first.skeleton.source == "hybrid"
    assert by == {
        "shoulder": "pose_estimator",
        "elbow": "gpt_generated",
        "wrist": "gpt_generated",
        "hand": "gpt_generated",
    }
    assert {"shoulder-elbow", "elbow-wrist", "wrist-hand"} <= set(first.skeleton.segments)


def test_a_bad_mark_is_dropped_on_its_own_and_never_takes_the_finding_down(swim):  # noqa: F811
    pack, frames = cited(swim)
    other = next(f.id for f in pack.frames if f.id not in frames)
    marks = [
        mark(other),  # a frame the finding does not cite
        mark(
            frames[0],
            points=[
                {"name": "elbow", "x": 1.4, "y": 0.5, "note": ""},  # outside the picture
                {"name": "wrist", "x": 0.6, "y": 0.7, "note": "about 35 degrees"},  # a number
                {"name": "shoulder", "x": 0.4, "y": 0.4, "note": ""},
            ],
            callout="The elbow is at 35 degrees here.",  # a number not in the input
            regions=[{"label": "", "kind": "area", "points": [{"x": 0.1, "y": 0.1}]}],
        ),
        mark(frames[1], callout="This should be an ideal elbow angle of the pull."),
    ]
    made = advise(swim, pack, suggestions=[arm_finding(frames, annotations=marks)])
    (s,) = made.suggestions
    assert made.rejected == []
    assert [a.frame for a in s.annotations] == frames[:2]
    first, second = s.annotations
    assert [p.name for p in first.points] == ["wrist", "shoulder"]
    assert first.points[0].note == "" and first.callout == "" and first.regions == []
    assert second.callout == ""  # an ideal angle is not said in a callout either


def test_a_measured_finding_carries_no_marks(swim):  # noqa: F811
    pack, frames = cited(swim)
    made = advise(
        swim,
        pack,
        suggestions=[
            seen(
                evidence_source="measured",
                category="timing",
                domain="stroke_rhythm",
                evidence_refs=["cycle_duration"],
                cycles_supporting=4,
                annotations=[mark(frames[0])],
            )
        ],
    )
    assert all(s.annotations == [] for s in made.suggestions)


def test_regions_alone_are_drawn(swim):  # noqa: F811
    pack, frames = cited(swim)
    sent = {f.id: f for f in pack.frames}
    region = {
        "label": "hips",
        "kind": "line",
        "points": [{"x": 0.3, "y": 0.5}, {"x": 0.5, "y": 0.6}, {"x": 0.7, "y": 0.5}],
    }
    finding = seen(frames=frames, annotations=[mark(frames[0], points=[], regions=[region])])
    made = advise(swim, pack, suggestions=[finding])
    (s,) = made.suggestions
    everything = ["head", "shoulder", "hip", "knee", "ankle"]
    view = hidden(swim["view"], sent[frames[0]].frame_index, everything)
    group = frames_of(swim, made, view)[s.id]
    first = next(f for f in group.frames if f.frame_index == sent[frames[0]].frame_index)
    assert first.skeleton.joints == [] and len(first.skeleton.regions) == 1
    assert first.skeleton.source == "region_only" and first.callout is not None  # frames 1.7


def test_older_documents_still_render_without_marks(swim):  # noqa: F811
    """An advice 1.8 document (no `annotations`) is drawn from the pose model alone."""
    pack, frames = cited(swim)
    made = advise(swim, pack, suggestions=[arm_finding(frames)])
    stored = made.to_firestore()
    for s in stored["suggestions"]:
        s.pop("annotations", None)
    old = type(made).model_validate(stored)
    group = frames_of(swim, old)[old.suggestions[0].id]
    assert group.frames and all(f.skeleton is not None for f in group.frames)


def test_the_schema_asks_for_marks_and_the_prompt_says_they_are_not_measurements():
    item = advice.SCHEMA["properties"]["suggestions"]["items"]
    assert "annotations" in item["required"]
    marks = item["properties"]["annotations"]["items"]
    assert set(marks["required"]) == {
        "frame",
        "side",
        "body_part",
        "points",
        "connections",
        "regions",
        "callout",
        "certainty",
    }
    assert "not measurements" in advice.SYSTEM
    assert advice.PROMPT_VERSION == "2026.12-4"


@pytest.mark.parametrize(
    ("sentence", "expected"),
    [
        (
            "In F08–F10, the left elbow looks almost straight.",
            "The left elbow looks almost straight.",
        ),
        ("The legs sit low (F12, F14) through the stroke.", "The legs sit low through the stroke."),
        (
            "The hand stays forward in F05 before the catch.",
            "The hand stays forward before the catch.",
        ),
    ],
)
def test_callouts_from_the_finding_leave_the_frame_ids_out(sentence, expected):
    assert frame_annotations._tidy(sentence) == expected


def test_a_single_point_the_pose_lacks_is_added_to_the_pose_models_limb(swim):  # noqa: F811
    """The coaching model marks only the hand (which the pose model does not give): the
    pose model's shoulder, elbow and wrist stay, the hand is added."""
    pack, frames = cited(swim)
    sent = {f.id: f for f in pack.frames}
    hand = mark(frames[0], points=[{"name": "hand", "x": 0.6, "y": 0.7, "note": ""}])
    made = advise(swim, pack, suggestions=[arm_finding(frames, annotations=[hand])])
    (s,) = made.suggestions
    group = frames_of(swim, made)[s.id]
    first = next(f for f in group.frames if f.frame_index == sent[frames[0]].frame_index)
    by = {j.name: j.source for j in first.skeleton.joints}
    assert by == {
        "shoulder": "pose_estimator",
        "elbow": "pose_estimator",
        "wrist": "pose_estimator",
        "hand": "gpt_generated",
    }
    assert first.skeleton.source == "hybrid" and "wrist-hand" in first.skeleton.segments


def test_the_short_texts_are_kept_when_they_pass_and_dropped_when_not(swim):  # noqa: F811
    """Advice 1.10: the card's headline, observation and cue are the model's, checked."""
    pack, frames = cited(swim)
    good = arm_finding(
        frames,
        headline="Your left arm appears nearly straight during the pull",
        observed="The elbow stays fairly open as the hand passes under the shoulder.",
        cue="Keep your long reach, then let the elbow bend as the catch begins.",
    )
    bad = seen(
        frames=frames[1:],
        headline="In F02 the elbow is at 35 degrees",  # a frame id and a number not in the input
        observed=" ".join(["word"] * 40),  # too long
        cue="Hold your breath for the whole length.",  # unsafe
    )
    made = advise(swim, pack, suggestions=[good, bad])
    assert made.rejected == []
    first, second = made.suggestions
    assert first.headline.startswith("Your left arm appears")
    assert first.observed and first.cue.startswith("Keep your long reach")
    assert (second.headline, second.observed, second.cue) == ("", "", "")
    item = advice.SCHEMA["properties"]["suggestions"]["items"]
    assert {"headline", "observed", "cue"} <= set(item["required"])


# ---------- frames 1.7: the label says what is drawn ----------


def test_the_label_follows_what_is_drawn_not_the_candidates():
    from aquatrack.analysis.frame_annotations import drawn_source
    from aquatrack.contracts import AnnotationRegion, FrameJoint, FramePoint

    pose = FrameJoint(name="hip", at=(0.4, 0.5), verified=True, source="pose_estimator")
    gpt = FrameJoint(name="hand", at=(0.6, 0.5), verified=False, source="gpt_generated")
    line = AnnotationRegion(
        label="waist", kind="line", points=[FramePoint(x=0.1, y=0.2), FramePoint(x=0.3, y=0.4)]
    )
    assert drawn_source([pose, pose], []) == "pose_estimator"
    assert drawn_source([gpt, gpt], []) == "gpt_generated"
    assert drawn_source([pose, gpt], []) == "hybrid"
    # the pose model's points with the coaching model's outline: both are drawn
    assert drawn_source([pose, pose], [line]) == "hybrid"
    # only the coaching model's outline: not a body point of anyone's
    assert drawn_source([], [line]) == "region_only"
    assert drawn_source([], []) == ""
