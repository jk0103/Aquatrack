"""Frames 1.6: which body points may be drawn (analysis/joint_checks.py) and what is drawn when
none can be (analysis/frame_annotations.py). A small synthetic pose built here, side-on,
swimming left to right in the picture, so that each fault can be put in on purpose."""

import math
from types import SimpleNamespace

import numpy as np
import pytest

from aquatrack.analysis import advice, frame_annotations, joint_checks
from aquatrack.analysis.problem_frames import SIDE_JOINTS, PoseView
from aquatrack.contracts import AdviceAnnotation, AnnotationPoint, AnnotationRegion

W, H = 1000, 600
N = 40
TRUNK = 0.2  # of the width


def _set(xy, i, side, name, p):
    k = 0 if name == "head" else SIDE_JOINTS[side][name]
    xy[i, k] = p


def build(pan=0.0, arm_speed=0.25) -> PoseView:
    """A swimmer facing right (head at larger x), trunk 0.2 of the width, the left arm turning
    around the shoulder; `pan`: the camera's own movement per frame (0-1 of the width)."""
    xy = np.full((N, 133, 2), np.nan)
    for i in range(N):
        s = np.array([(0.55 if pan else 0.6) + pan * i, 0.5])
        hip = s + [-TRUNK, 0.02]
        for side, dy in (("left", 0.0), ("right", 0.01)):
            _set(xy, i, side, "shoulder", s + [0, dy])
            _set(xy, i, side, "hip", hip + [0, dy])
            _set(xy, i, side, "knee", hip + [-0.16, 0.03 + dy])
            _set(xy, i, side, "ankle", hip + [-0.31, 0.02 + dy])
            a = arm_speed * i + (0 if side == "left" else math.pi)
            e = s + 0.1 * np.array([math.cos(a), math.sin(a) * H / W])
            w = e + 0.09 * np.array([math.cos(a + 0.4), math.sin(a + 0.4) * H / W])
            _set(xy, i, side, "elbow", e)
            _set(xy, i, side, "wrist", w)
        _set(xy, i, "left", "head", s + [0.06, -0.01])
    observed = np.zeros((N, 133), bool)
    observed[:, :17] = True
    confidence = np.where(observed, 1.0, 0.0)
    return PoseView(
        timestamps_s=np.arange(N) / 30.0,
        frame_indices=np.arange(N) * 2,
        xy=xy,
        confidence=confidence,
        observed=observed,
        supported={"left": np.ones(N, bool)},
        camera_arm="left",
        timing_arm="left",
        width=W,
        height=H,
    )


def at(view, i, side, name):
    return view.xy[i, 0 if name == "head" else SIDE_JOINTS[side][name]].copy()


def moved(view, i, side, name, p):
    xy = view.xy.copy()
    _set(xy, i, side, name, p)
    out = PoseView(**{**view.__dict__, "xy": xy})
    joint_checks._REFS.clear()
    return out


def hidden(view, i, names, side="left"):
    observed = view.observed.copy()
    for n in names:
        observed[i, 0 if n == "head" else SIDE_JOINTS[side][n]] = False
    return PoseView(**{**view.__dict__, "observed": observed})


ARM = ["shoulder", "elbow", "wrist"]
ALL = ["head", "shoulder", "elbow", "wrist", "hip", "knee", "ankle"]


def statuses(view, i, names=ALL, side="left"):
    return {n: c.status for n, c in joint_checks.check_pose(view, i, side, names).items()}


# ---------- the pose model's points ----------


def test_a_clean_swimmer_has_nothing_suspect():
    view = build()
    for i in range(N):
        assert set(statuses(view, i).values()) == {"usable"}, i


def test_a_confident_point_in_the_wrong_place_is_suspect():
    view = build()
    w = at(view, 20, "left", "elbow") + [0.27, 0.0]  # 3x the forearm, full confidence
    view = moved(view, 20, "left", "wrist", w)
    check = joint_checks.check_pose(view, 20, "left", ARM)["wrist"]
    assert check.status == "suspect"
    assert any("usual length" in r for r in check.reasons)


def test_a_wrist_drawn_at_the_elbow_is_caught():
    """The pool clip's fault: a wrist point near the shoulder side of the elbow, with the
    elbow put further out, so the forearm looks stretched."""
    view = build()
    s = at(view, 20, "left", "shoulder")
    view = moved(view, 20, "left", "elbow", s + [0.1, 0.0])
    view = moved(view, 20, "left", "wrist", s - [0.02, 0.0])
    check = joint_checks.check_pose(view, 20, "left", ARM)["wrist"]
    assert check.status == "suspect"
    assert any("nearer the shoulder than the elbow" in r for r in check.reasons)


def test_a_one_frame_excursion_is_suspect():
    view = build(arm_speed=0.05)
    p = at(view, 20, "left", "wrist") + [0.0, 0.25]
    view = moved(view, 20, "left", "wrist", p)
    check = joint_checks.check_pose(view, 20, "left", ["wrist"])["wrist"]
    assert check.status == "suspect"
    assert "jumps away from its neighbouring frames and back" in check.reasons


def test_a_fast_movement_that_keeps_going_is_not_suspect():
    view = build(arm_speed=0.9)  # a fast arm: large steps, but no excursion
    for i in range(N):
        assert statuses(view, i, ["wrist", "elbow"]) == {"wrist": "usable", "elbow": "usable"}


def test_the_cameras_own_movement_is_not_a_jump():
    view = build(pan=0.009)  # the whole swimmer slides across a third of the picture
    for i in range(N):
        assert set(statuses(view, i).values()) == {"usable"}, i


def test_a_hidden_point_is_unavailable_and_its_neighbours_still_judged():
    view = hidden(build(), 20, ["wrist"])
    assert statuses(view, 20, ARM)["wrist"] == "unavailable"
    assert statuses(view, 21, ARM)["wrist"] == "usable"


def test_a_limb_shortened_by_perspective_is_not_suspect():
    view = build()
    e = at(view, 20, "left", "elbow")
    w = at(view, 20, "left", "wrist")
    view = moved(view, 20, "left", "wrist", e + (w - e) * 0.35)  # forearm toward the camera
    assert statuses(view, 20, ARM)["wrist"] == "usable"


# ---------- the coaching model's points ----------


def test_a_generated_chain_on_the_body_is_usable():
    view = hidden(build(), 20, ARM)
    pts = {n: tuple(at(view, 20, "left", n)) for n in ARM}
    checks = joint_checks.check_generated(view, 20, "left", pts)
    assert {n: c.status for n, c in checks.items()} == dict.fromkeys(ARM, "usable")


def test_a_generated_chain_that_cannot_be_a_body_is_suspect():
    view = build()
    s = at(view, 20, "left", "shoulder")
    pts = {
        "knee": tuple(at(view, 20, "left", "head")),  # a knee at the head end
        "elbow": tuple(s + [0.0, 0.3]),  # an upper arm three times too long
    }
    checks = joint_checks.check_generated(
        view, 20, "left", pts, {"shoulder": s * joint_checks.reference(view).size}
    )
    assert any("wrong part of the body" in r for r in checks["knee"].reasons)
    assert checks["elbow"].status == "suspect"


def test_a_generated_point_far_from_the_track_in_neighbouring_frames_is_suspect():
    view = hidden(build(arm_speed=0.05), 20, ["wrist"])
    off = tuple(at(view, 20, "left", "wrist") + [0.0, 0.45])
    check = joint_checks.check_generated(view, 20, "left", {"wrist": off})["wrist"]
    assert any("neighbouring frames" in r for r in check.reasons)


# ---------- what is drawn ----------


def finding(**over):
    base = dict(
        title="Left elbow looks almost straight under the shoulder",
        body_part="left arm",
        domain="arm_technique",
        noticed="The left elbow looks almost straight as the hand passes under the shoulder.",
    )
    return SimpleNamespace(**(base | over))


def mark(view, i, names, shift=(0.0, 0.0), **over):
    points = [
        AnnotationPoint(
            name=n,
            x=float(at(view, i, "left", n)[0] + shift[0]),
            y=float(at(view, i, "left", n)[1] + shift[1]),
        )
        for n in names
    ]
    return AdviceAnnotation(frame="F01", side="left", points=points, **over)


def test_pose_and_generated_points_that_disagree_and_both_pass_are_left_out():
    view = build(arm_speed=0.05)
    i = 20
    # the model's elbow is plausible on its own (a bent arm) but somewhere else
    s = at(view, i, "left", "shoulder")
    other = AdviceAnnotation(
        frame="F01",
        side="left",
        points=[AnnotationPoint(name="elbow", x=float(s[0]), y=float(s[1] + 0.12))],
    )
    sk = frame_annotations.skeleton_for(view, int(view.frame_indices[i]), finding(), other)
    names = [j.name for j in sk.joints]
    assert "elbow" not in names  # neither could be preferred
    assert any(c.source == "conflict" and c.status == "suppressed" for c in sk.checks)


def test_the_candidate_with_support_wins_a_disagreement():
    view = build(arm_speed=0.05)
    i = 20
    true_wrist = at(view, i, "left", "wrist")
    view = moved(view, i, "left", "wrist", true_wrist + [0.0, 0.25])  # the pose model is off
    sk = frame_annotations.skeleton_for(
        view, int(view.frame_indices[i]), finding(), mark(build(arm_speed=0.05), i, ["wrist"])
    )
    wrist = next(j for j in sk.joints if j.name == "wrist")
    assert wrist.source == "gpt_generated"
    assert wrist.at == pytest.approx(tuple(true_wrist))
    assert sk.source == "hybrid"


def test_a_limb_is_drawn_from_one_source_and_every_line_is_checked():
    view = hidden(build(), 20, ["elbow"])
    sk = frame_annotations.skeleton_for(
        view, int(view.frame_indices[20]), finding(), mark(build(), 20, ["elbow", "wrist"])
    )
    by = {j.name: j.source for j in sk.joints}
    assert by["elbow"] == by["wrist"] == "gpt_generated"
    assert by["shoulder"] == "pose_estimator"
    assert {"shoulder-elbow", "elbow-wrist"} <= set(sk.segments)


def test_a_line_of_impossible_length_is_not_drawn():
    view = hidden(build(), 20, ["elbow", "wrist"])
    far = mark(build(), 20, ["elbow", "wrist"], shift=(0.0, 0.0))
    far.points[0].y += 0.0
    # the model's arm is right, but the pose model's shoulder is put far away
    s = at(view, 20, "left", "shoulder")
    view = moved(view, 20, "left", "shoulder", s + [0.0, -0.3])
    sk = frame_annotations.skeleton_for(view, int(view.frame_indices[20]), finding(), far)
    assert "shoulder-elbow" not in sk.segments


def test_when_both_fail_a_band_of_the_swimmer_is_outlined_not_a_point():
    view = hidden(build(), 20, ["elbow", "wrist"])
    i = 20
    sk = frame_annotations.skeleton_for(view, int(view.frame_indices[i]), finding(), None)
    assert sk is None or len(sk.joints) < 2
    hl = frame_annotations.highlight_for(view, int(view.frame_indices[i]), finding(), [])
    assert hl.kind == "region" and hl.part == "arm" and hl.basis == "pose_box"
    x0, y0, x1, y1 = hl.box
    shoulder = at(view, i, "left", "shoulder")
    assert x0 < shoulder[0] < x1  # the arm's end of the swimmer (head to the right)
    call = frame_annotations.callout_for(finding(), "F01", 1, None, None, [], hl)
    assert call.points_to == "region" and call.joint == ""


def test_a_line_alone_is_drawn():
    view = hidden(build(), 20, ["head", "shoulder", "hip", "knee", "ankle"])
    line = AnnotationRegion(kind="line", points=[{"x": 0.4, "y": 0.5}, {"x": 0.6, "y": 0.52}])
    ann = AdviceAnnotation(frame="F01", regions=[line])
    body = finding(title="Body line bends at the hips", body_part="trunk", domain="body_position")
    sk = frame_annotations.skeleton_for(view, int(view.frame_indices[20]), body, ann)
    assert sk.joints == [] and len(sk.regions) == 1
    call = frame_annotations.callout_for(body, "F01", 1, sk, ann, [])
    assert call.points_to == "line"


def test_no_swimmer_found_means_a_callout_that_points_nowhere():
    view = build()
    view = PoseView(**{**view.__dict__, "observed": np.zeros_like(view.observed)})
    assert frame_annotations.highlight_for(view, 40, finding(), [0, 0, 1, 1]) is None
    call = frame_annotations.callout_for(finding(), "F01", 1, None, None, [0, 0, 1, 1], None)
    assert call.points_to == "none"


def test_the_swimmer_unknown_direction_gives_the_whole_swimmer():
    view = hidden(build(), 20, ["shoulder", "hip", "elbow", "wrist"])
    hl = frame_annotations.highlight_for(view, int(view.frame_indices[20]), finding(), [])
    assert hl.kind == "swimmer" and hl.part == ""


def test_a_crop_point_maps_back_to_the_whole_picture_whatever_size_it_was_sent_at():
    crop = [0.2, 0.1, 0.8, 0.7]
    # the model saw the cut-out resized (768 px wide); 0-1 of it is the same at any size
    p = advice._to_picture(crop, 0.5, 0.25)
    assert (p.x, p.y) == pytest.approx((0.5, 0.25))
    assert (advice._to_picture(None, 0.3, 0.4).x, advice._to_picture(None, 0.3, 0.4).y) == (
        0.3,
        0.4,
    )
