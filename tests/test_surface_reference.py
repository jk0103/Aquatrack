"""The experimental level reference at the swimmer (analysis/surface_reference.py).

Checked on DRAWN scenes with a known camera: lines along a pool at known heights, seen by a
pinhole camera with a known turn and roll. That shows the geometry is right. It does not
show how well the reference is found in real footage (lens distortion, ripples, few lines):
see docs/VISION_COACHING.md for what one real clip gave.
"""

import cv2
import numpy as np
import pytest

from aquatrack.analysis import surface_reference as sr

W, H, F = 960, 540, 700.0


def camera(yaw_deg: float, roll_deg: float) -> np.ndarray:
    y, r = np.radians(yaw_deg), np.radians(roll_deg)
    yaw = np.array([[np.cos(y), 0, np.sin(y)], [0, 1, 0], [-np.sin(y), 0, np.cos(y)]])
    roll = np.array([[np.cos(r), -np.sin(r), 0], [np.sin(r), np.cos(r), 0], [0, 0, 1]])
    return roll @ yaw


def project(point, rot) -> tuple[float, float]:
    x, y, z = rot @ np.asarray(point, float)
    return (F * x / z + W / 2, F * y / z + H / 2)


def scene(yaw_deg: float, roll_deg: float, heights=(-1.0, 0.9, 1.3)) -> np.ndarray:
    """Lines along the pool (the x axis) at these heights (y down: the rope floats above
    the camera, the floor lines lie below it), 4 to 6 m away."""
    rot = camera(yaw_deg, roll_deg)
    img = np.full((H, W, 3), (150, 110, 40), np.uint8)
    for k, y in enumerate(heights):
        # only the part of the line in front of the camera can be drawn
        ahead = [
            (x, y, 4.0 + 0.7 * k)
            for x in np.linspace(-9, 9, 181)
            if (rot @ np.array([x, y, 4.0 + 0.7 * k]))[2] > 1.0
        ]
        a, b = project(ahead[0], rot), project(ahead[-1], rot)
        cv2.line(img, tuple(map(round, a)), tuple(map(round, b)), (235, 235, 235), 5, cv2.LINE_AA)
    return img


def true_level(point, rot) -> float:
    """The angle in the picture of a line along the pool through this 3D point."""
    a = project(np.asarray(point, float) - [0.5, 0, 0], rot)
    b = project(np.asarray(point, float) + [0.5, 0, 0], rot)
    return float(np.degrees(sr._wrap(np.arctan2(b[1] - a[1], b[0] - a[0]))))


@pytest.mark.parametrize("yaw", [-30, -15, 0, 15, 30])
@pytest.mark.parametrize("roll", [-8, 0, 6])
def test_level_at_the_swimmer_is_found_whatever_the_cameras_turn_and_roll(yaw, roll):
    rot = camera(yaw, roll)
    swimmer = (0.3, -0.6, 4.6)  # just under the surface, between the lines
    found, _ = sr.segments(scene(yaw, roll))
    v = sr.vanishing_point(found, H)
    assert v is not None
    x, y = project(swimmer, rot)
    got = np.degrees(sr.direction(x, y, v))
    assert got == pytest.approx(true_level(swimmer, rot), abs=1.5)


def test_the_median_of_the_lines_is_not_level_when_the_camera_turns():
    """Why this module exists: with the camera turned, the lines above and below it tilt
    opposite ways and their median is off by several degrees at the swimmer."""
    from aquatrack.analysis.horizon import line_angle

    yaw = 30
    rot = camera(yaw, 0)
    swimmer = (0.3, -0.6, 4.6)
    truth = true_level(swimmer, rot)
    median = np.degrees(line_angle(scene(yaw, 0)))
    found, _ = sr.segments(scene(yaw, 0))
    x, y = project(swimmer, rot)
    ours = np.degrees(sr.direction(x, y, sr.vanishing_point(found, H)))
    assert abs(median - truth) > 3 * abs(ours - truth) and abs(median - truth) > 3


def test_no_reference_is_given_when_the_lines_cannot_fix_one():
    # one line only: any point on it fits
    found, _ = sr.segments(scene(20, 0, heights=(-1.0,)))
    assert sr.vanishing_point(found, H) is None
    # nothing straight in the picture
    blank = np.full((H, W, 3), (150, 110, 40), np.uint8)
    assert sr.vanishing_point(sr.segments(blank)[0], H) is None
    # lines that do not meet in one point (not lines along one pool)
    img = np.full((H, W, 3), (150, 110, 40), np.uint8)
    for y0, y1 in ((100, 60), (270, 330), (440, 380)):
        cv2.line(img, (40, y0), (920, y1), (235, 235, 235), 5, cv2.LINE_AA)
    cv2.line(img, (40, 200), (920, 150), (235, 235, 235), 5, cv2.LINE_AA)
    odd, _ = sr.segments(img)
    v = sr.vanishing_point(odd, H)
    if v is not None:  # whatever is kept must agree with the point within the tolerance
        kept = [s for s in odd if sr._miss(s, v) <= sr.MAX_RESIDUAL_DEG]
        assert len(kept) >= sr.MIN_SEGMENTS and len(kept) < len(odd)


def test_gaps_are_not_bridged_and_a_jump_is_dropped():
    fps, n = 30.0, 400
    at = np.array([0, 8, 16, 24, 32, 200, 208, 216, 224])  # a gap of more than a second
    got = np.radians([3.0, 3.2, 18.0, 3.1, 2.9, 5.0, 5.1, 4.9, 5.0])  # one sample jumps
    ref = sr.from_samples(n, at, got, sampled=len(at), fps=fps)
    assert not ref.why_not
    assert np.isnan(ref.angles[33:200]).all()  # nothing carried across the gap
    assert np.isnan(ref.angles[225:]).all() and not np.isnan(ref.angles[:33]).any()
    assert np.degrees(ref.angles[:33]).max() < 4  # the jump did not get in
    assert np.degrees(ref.angles[200:225]).min() > 4.5


def test_the_result_carries_the_value_as_experimental_and_leaves_the_measurement_alone():
    from aquatrack.contracts import AnalysisResult, SurfaceReference

    fields = SurfaceReference()
    assert fields.status == "unavailable" and fields.value is None
    # an earlier result has none, and still loads
    assert AnalysisResult.model_fields["surface_reference"].default is None
    from aquatrack.analysis.pipeline import SURFACE_NOTE

    assert "Experimental" in SURFACE_NOTE and "not instead of it" in SURFACE_NOTE
    assert "not detected" in SURFACE_NOTE
