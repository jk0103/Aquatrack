"""Frames for an advice document's suggestions: which moments are shown and what is drawn.

No model is called and no real video is analysed: the swimmers are synthetic (geometric
figures), the advice is written by hand or returned by `FakeInterpreter`, and the "video" of
the job tests is a blank clip. Passing these tests shows that the moments come from the
analysis's own stroke events and that the drawn points are that frame's own pose; it says
nothing about how well the pose models place joints on real swimmers.
"""
# ruff: noqa: F811  (the `advice_job` fixture is imported and then named as a parameter)

import json

import numpy as np
import pytest
from test_advice import FakeInterpreter, answer, suggestion, swimmer
from test_advice import queued as advice_job  # noqa: F401  (a fixture, used by name)
from test_problem_frames import feedback, ranked, result
from test_problem_frames import view as arm_view

from aquatrack.analysis import advice, advice_frames, motion_profile
from aquatrack.analysis import problem_frames as pf
from aquatrack.analysis.metrics.cycles import analyze_strokes
from aquatrack.analysis.pipeline import analyze
from aquatrack.analysis.processing import process
from aquatrack.api import jobs
from aquatrack.contracts import (
    Advice,
    AdviceFrames,
    AdviceSuggestion,
    ProblemFrames,
    SessionInfo,
)

SESSION = SessionInfo(stroke="Freestyle", camera="Underwater")


def idea(**over) -> AdviceSuggestion:
    base = {
        "id": "s1",
        "title": "Reach to catch",
        "category": "timing",
        "noticed": "x",
        "why_it_may_matter": "x",
        "try_this": "x",
        "evidence_refs": ["motion.cycle_to_cycle.front_phase_s", "motion.cycles"],
    }
    return AdviceSuggestion(**(base | over))


@pytest.fixture(scope="module")
def swim():
    """A SYNTHETIC swimmer through the real cleaning, stroke and profile code."""
    raw = swimmer("alternating")
    res, _ = analyze(raw, "vid1", SESSION)
    processed = process(raw)
    strokes = analyze_strokes(processed.clean)
    view = pf.view_of(processed, strokes, res)
    motion = motion_profile.build(processed.clean, strokes, res)["motion"]
    side = motion["arm_followed"]
    # The synthetic figure shows both arms equally, so the analysis names no camera side and
    # would verify neither arm. A real side view has one: say it is the followed arm.
    assert view.camera_arm is None
    view = pf.PoseView(**{**view.__dict__, "camera_arm": side})
    return {
        "raw": raw,
        "result": res,
        "view": view,
        "strokes": strokes,
        "motion": motion,
        "side": side,
        "cycles": advice_frames.cycles_of(strokes, motion, side),
    }


def chosen(swim, **over):
    return advice_frames.frames_for(idea(**over), swim["view"], swim["cycles"], swim["side"])


# ---------- what a suggestion's citations can show ----------


def test_the_first_citation_that_a_frame_can_show_is_used_and_rhythm_last():
    assert advice_frames.feature_of(idea()) == "front_phase_s"
    both = idea(
        evidence_refs=["cycle_duration", "motion.cycle_to_cycle.elbow_angle_at_mid_pull_deg"]
    )
    assert advice_frames.feature_of(both) == "elbow_angle_at_mid_pull_deg"
    assert advice_frames.feature_of(idea(evidence_refs=["pull_depth"])) == (
        "wrist_deepest_below_shoulder"
    )
    # the recovery is above the water, a count is not a moment, and unknown names are nothing
    for refs in (
        ["motion.cycle_to_cycle.exit_to_next_reach_s"],
        ["motion.cycles"],
        ["made_up"],
        [],
    ):
        assert advice_frames.feature_of(idea(evidence_refs=refs)) == ""


def test_a_suggestion_nothing_can_show_gets_no_frames_and_says_why(swim):
    out = chosen(swim, evidence_refs=["motion.cycle_to_cycle.exit_to_next_reach_s"])
    assert out.frames == [] and out.empty_reason == "no_frame_rule"
    out = advice_frames.frames_for(idea(), swim["view"], [], swim["side"])
    assert out.frames == [] and out.empty_reason == "no_cycles"


# ---------- the right moments of the right cycles ----------


def test_an_interval_is_shown_as_its_two_ends_in_the_cycles_that_differ_most(swim):
    out = chosen(swim)
    assert out.empty_reason == "" and 2 <= len(out.frames) <= 3
    by_number = {c.number: c for c in swim["cycles"]}
    values = {c.number: c.values["front_phase_s"] for c in swim["cycles"] if c.trusted}
    usable = {n: v for n, v in values.items() if v is not None}
    longest = max(usable, key=lambda n: (usable[n], n))
    view = swim["view"]
    in_longest = [f for f in out.frames if f.cycle_index == longest]
    assert [f.role for f in in_longest] == ["start", "end"]
    # each frame is the analysis's own event of that cycle, give or take two frames
    for f in out.frames:
        event = "reach" if f.role == "start" else "catch"
        at = float(view.timestamps_s[by_number[f.cycle_index].events[event]])
        assert abs(f.t_s - at) <= 2 / 25 + 1e-6, (f.cycle_index, f.role)
        assert f.item_id == "s1" and f.cycle_start_s <= f.t_s
    assert f"{usable[longest]:.2f} s" in in_longest[1].arrows[0].label
    assert [f.t_s for f in out.frames] == sorted(f.t_s for f in out.frames)
    others = {f.cycle_index for f in out.frames} - {longest}
    if others:  # the comparison is the cycle with the smallest value
        assert others == {min(usable, key=lambda n: (usable[n], n))}


def test_a_moment_is_shown_in_up_to_three_cycles_with_its_pictured_angle(swim):
    out = chosen(swim, evidence_refs=["motion.cycle_to_cycle.elbow_angle_at_mid_pull_deg"])
    assert 2 <= len(out.frames) <= 3 and len({f.cycle_index for f in out.frames}) == len(out.frames)
    view, side = swim["view"], swim["side"]
    for f in out.frames:
        assert f.role == "" and f.skeleton.angle_at == "elbow"
        i = int(np.argmin(np.abs(view.timestamps_s - f.t_s)))
        ks = [pf.joint_index(side, n) for n in ("shoulder", "elbow", "wrist")]
        assert f.skeleton.angle_deg == pytest.approx(pf.pictured_angle(view, i, *ks), abs=0.06)
        assert f"{f.skeleton.angle_deg:.0f}°" in f.arrows[0].label
    # the alternating swimmer bends the elbow differently on alternate strokes: both shown
    angles = sorted(f.skeleton.angle_deg for f in out.frames)
    assert angles[-1] - angles[0] > 20


def test_times_the_suggestion_names_choose_among_cycles_but_never_place_a_frame(swim):
    view, cycles = swim["view"], [c for c in swim["cycles"] if c.trusted]
    assert len(cycles) >= 4
    named = cycles[1:3]
    times = [float(view.timestamps_s[c.events["start"]]) for c in named]
    refs = ["motion.cycle_to_cycle.cycle_duration_s"]
    out = chosen(swim, evidence_refs=refs, times_s=times)
    # a cycle is pictured by both of its ends (frames 1.4), and the end of one cycle is the
    # start of the next: the cycle before the first named one is named by the same moment
    assert {f.cycle_index for f in out.frames} <= {c.number for c in cycles[0:3]}
    # a time that is at no event of any cycle changes nothing and is never used as a frame
    off = float(view.timestamps_s[cycles[0].events["start"]]) + 0.4
    plain = chosen(swim, evidence_refs=refs)
    odd = chosen(swim, evidence_refs=refs, times_s=[off])
    assert [f.t_s for f in odd.frames] == [f.t_s for f in plain.frames]
    assert all(abs(f.t_s - off) > 0.1 for f in odd.frames)


# ---------- what is drawn is that frame's own pose ----------


def test_joints_lines_and_path_are_the_poses_own_points_inside_the_picture(swim):
    out = chosen(swim, evidence_refs=["motion.cycle_to_cycle.catch_to_mid_pull_s"])
    view, side = swim["view"], swim["side"]
    assert out.frames
    for f in out.frames:
        i = int(np.argmin(np.abs(view.timestamps_s - f.t_s)))
        sk = f.skeleton
        assert [j.name for j in sk.joints] == ["shoulder", "elbow", "wrist"]
        assert sk.segments == ["shoulder-elbow", "elbow-wrist"] and sk.side == side
        for j in sk.joints:
            want = view.xy[i, pf.joint_index(side, j.name)]
            assert j.at == pytest.approx(tuple(want), abs=1e-4)
            assert 0.0 < j.at[0] < 1.0 and 0.0 < j.at[1] < 1.0
        # the callout points at one of the drawn joints
        assert f.arrows[0].to in [j.at for j in sk.joints]
        assert len(f.arrows[0].label.split()) <= 6
        if sk.trail:
            assert sk.trail_of == "wrist" and len(sk.trail) >= 3
            wrist = view.xy[:, pf.joint_index(side, "wrist")]
            for p in sk.trail:  # every point of the path is a wrist position of the pose
                assert np.min(np.hypot(wrist[:, 0] - p.x, wrist[:, 1] - p.y)) < 1e-3
            assert (sk.trail[-1].x, sk.trail[-1].y) == pytest.approx(sk.joints[-1].at, abs=1e-4)
    ends = [f for f in out.frames if f.role == "end"]
    assert ends and all(f.skeleton.trail for f in ends)


def test_the_stored_document_holds_no_list_of_lists(swim):
    """Firestore refuses an array inside an array; the first version of this stored some."""
    doc = AdviceFrames(
        video_id="v",
        suggestions=[chosen(swim, evidence_refs=["motion.cycle_to_cycle.catch_to_mid_pull_s"])],
    ).to_firestore()

    def walk(value, in_list=False):
        if isinstance(value, list):
            assert not in_list, "a list directly inside a list"
            for item in value:
                walk(item, True)
        elif isinstance(value, dict):
            for item in value.values():
                walk(item, False)

    walk(doc)
    assert AdviceFrames.model_validate(json.loads(json.dumps(doc))).suggestions[0].frames


# ---------- how far a frame can be relied on ----------


def test_points_the_analysis_does_not_stand_behind_are_marked_and_state_no_angle():
    view = arm_view()  # hand-made: the right arm is the camera side and supported
    sk = pf.skeleton(view, 10, "right", "arm", angle_at="elbow")
    assert all(j.verified for j in sk.joints) and sk.angle_deg is not None
    view.supported["right"][:] = False  # outside a followed pull
    sk = pf.skeleton(view, 10, "right", "arm", angle_at="elbow")
    assert [j.verified for j in sk.joints] == [True, False, False] and sk.angle_deg is None
    view.supported["right"][:] = True
    view.camera_arm = "left"  # the far arm
    sk = pf.skeleton(view, 10, "right", "arm", angle_at="elbow")
    assert not sk.joints[1].verified and sk.angle_deg is None


@pytest.mark.parametrize("damage", ["filled", "low_confidence", "cut_off", "missing"])
def test_a_joint_that_is_not_the_models_own_confident_point_gives_no_skeleton(damage):
    view = arm_view()
    wrist = pf.JOINTS["right"]["wrist"]
    if damage == "filled":
        view.observed[10, wrist] = False
    elif damage == "low_confidence":
        view.confidence[10, wrist] = 0.3
    elif damage == "cut_off":
        view.xy[10, wrist] = (0.995, 0.7)
    else:
        view.xy[10, wrist] = np.nan
    assert pf.skeleton(view, 10, "right", "arm") is None
    assert pf.skeleton(view, 11, "right", "arm") is not None


def test_an_unverified_arm_makes_the_frames_estimated_and_an_angle_claim_impossible(swim):
    view = swim["view"]
    far = pf.PoseView(
        **{**view.__dict__, "camera_arm": "left" if swim["side"] == "right" else "right"}
    )
    cycles, side = swim["cycles"], swim["side"]
    reach = advice_frames.frames_for(idea(), far, cycles, side)
    assert reach.frames and reach.evidence == "estimated"
    assert all(not j.verified for f in reach.frames for j in f.skeleton.joints[1:])
    elbow = advice_frames.frames_for(
        idea(evidence_refs=["motion.cycle_to_cycle.elbow_angle_at_mid_pull_deg"]), far, cycles, side
    )
    assert elbow.frames == [] and elbow.empty_reason == "no_trusted_frame"


def test_leg_frames_are_always_exploratory_and_an_implausible_leg_is_not_drawn(swim):
    out = chosen(
        swim, category="legs", evidence_refs=["motion.cycle_to_cycle.knee_angle_range_deg"]
    )
    assert out.evidence == "exploratory"
    for f in out.frames:
        names = {j.name: j.verified for j in f.skeleton.joints}
        assert names["knee"] is False and names["ankle"] is False
        assert "as pictured" in f.arrows[0].label
    # a "leg" drawn on the wrong side of the hip (toward the head) is refused outright
    view = arm_view()
    right = pf.SIDE_JOINTS["right"]
    for name, at in {"hip": (0.40, 0.42), "knee": (0.50, 0.44), "ankle": (0.58, 0.45)}.items():
        view.xy[:, right[name]] = at
    view.observed[:] = np.isfinite(view.xy[..., 0])
    assert pf.skeleton(view, 10, "right", "leg") is None
    for name, at in {"knee": (0.30, 0.44), "ankle": (0.20, 0.45)}.items():
        view.xy[:, right[name]] = at
    assert pf.skeleton(view, 10, "right", "leg") is not None
    # a suggestion the checks marked exploratory stays exploratory whatever it cites
    assert chosen(swim, evidence_basis="exploratory", tentative=True).evidence == "exploratory"


def test_with_no_camera_side_known_no_arm_angle_is_stated(swim):
    unknown = pf.PoseView(**{**swim["view"].__dict__, "camera_arm": None})
    out = advice_frames.frames_for(
        idea(evidence_refs=["motion.cycle_to_cycle.elbow_angle_at_mid_pull_deg"]),
        unknown,
        swim["cycles"],
        swim["side"],
    )
    assert out.frames == [] and out.empty_reason == "no_trusted_frame"


def test_when_no_frame_passes_the_suggestion_has_none(swim):
    view = swim["view"]
    blind = pf.PoseView(**{**view.__dict__, "observed": np.zeros_like(view.observed)})
    out = advice_frames.frames_for(idea(), blind, swim["cycles"], swim["side"])
    assert out.frames == [] and out.empty_reason == "no_trusted_frame"


# ---------- the measured priority's frames, as before, now with the arm drawn ----------


def test_priority_frames_are_chosen_as_before_and_gain_the_timing_arm():
    f, res = ranked()
    out = pf.select_frames(f, res, arm_view())
    assert out.frames and out.empty_reason == ""
    for frame in out.frames:
        assert frame.item_id.startswith("fb.priority.") and len(frame.arrows) == 1
        names = [j.name for j in frame.skeleton.joints]
        assert names == ["shoulder", "elbow", "wrist"] and frame.skeleton.side == "right"
        assert all(j.verified for j in frame.skeleton.joints)
        assert frame.skeleton.angle_deg is None  # a timing priority states no angle
    # no priority: still nothing, whatever advice exists
    from test_interpretation import EVEN

    assert pf.select_frames(feedback(EVEN), result(EVEN), arm_view()).empty_reason == "no_issue"


def test_documents_stored_before_skeletons_existed_are_still_read():
    old = {
        "frames_version": "1.0",
        "video_id": "v",
        "feedback_id": "f",
        "frames": [
            {
                "item_id": "fb.priority.issue.timing.uneven_rhythm",
                "t_s": 1.0,
                "frame_index": 25,
                "cycle_index": 1,
                "image": "analysis/u/v/a/frames/f/1.jpg",
                "arrows": [
                    {"joint": "right wrist", "to": [0.4, 0.7], "label_at": [0.5, 0.5], "label": "x"}
                ],
            }
        ],
    }
    frame = ProblemFrames.model_validate(old).frames[0]
    assert frame.skeleton is None and frame.caption == "" and frame.role == ""


# ---------- in the job: stored once, owner's, removed with the video, never in the way ----------


def run(store, source, monkeypatch, reply=None):
    reply = reply or answer(
        suggestions=[
            suggestion(evidence_refs=["motion.cycle_to_cycle.cycle_duration_s"], times_s=[])
        ]
    )
    fake = FakeInterpreter(reply)
    monkeypatch.setattr(advice, "interpreter_from_env", lambda: fake)
    jobs.run_job(store, source, "vid1", "w1")
    return fake, store.get_video("vid1")


def test_the_job_stores_frames_for_the_advice_it_just_made(advice_job, monkeypatch):
    store, source = advice_job
    fake, video = run(store, source, monkeypatch)
    stored = Advice.model_validate(store.get_advice("vid1", video.latest_advice_id))
    assert video.status == "ready" and stored.source == "ai" and stored.suggestions
    frames_id = jobs.advice_frames_id(video.latest_advice_id)
    doc = store.get_problem_frames("vid1", frames_id)
    assert doc["uid"] == "u1" and doc["kind"] == "advice"
    assert doc["advice_id"] == video.latest_advice_id
    parsed = AdviceFrames.model_validate(doc)
    assert [g.suggestion_id for g in parsed.suggestions] == [s.id for s in stored.suggestions]
    prefix = f"analysis/u1/vid1/{video.latest_analysis_id}/frames/{frames_id}/"
    shown = [f for g in parsed.suggestions for f in g.frames]
    assert shown, [g.empty_reason for g in parsed.suggestions]
    for f in shown:  # an image per frame, a real JPEG, under the owner's own analysis folder
        assert f.image.startswith(prefix) and store.files[f.image][:2] == b"\xff\xd8"
        assert f.width > 0 and f.height > 0
        # frames 1.8: a small copy for the filmstrip, beside it, much smaller than the picture
        assert f.thumb == f.image[: -len(".jpg")] + ".thumb.jpg"
        assert store.files[f.thumb][:2] == b"\xff\xd8"
        if f.width > 256:
            assert len(store.files[f.thumb]) < len(store.files[f.image])
        import cv2
        import numpy as np

        small = cv2.imdecode(np.frombuffer(store.files[f.thumb], np.uint8), cv2.IMREAD_COLOR)
        assert small.shape[1] == min(256, f.width)
        assert abs(small.shape[1] / small.shape[0] - f.width / f.height) < 0.02
    # the measured frames of the feedback are a separate document, untouched
    assert store.get_problem_frames("vid1", video.latest_feedback_id)["empty_reason"] == "no_issue"
    assert fake.calls == 1


def test_running_the_frame_step_again_writes_and_calls_nothing(advice_job, monkeypatch):
    store, source = advice_job
    fake, video = run(store, source, monkeypatch)
    frames_id = jobs.advice_frames_id(video.latest_advice_id)
    before = (store.get_problem_frames("vid1", frames_id), dict(store.files))
    monkeypatch.setattr(advice_frames, "extract", lambda *a, **k: pytest.fail("must not run again"))
    from conftest import make_raw_pose

    again = jobs.advice_frames_for(
        store, "vid1", video.latest_analysis_id, make_raw_pose(), "unused.mp4", None
    )
    assert again == before[0] and store.files == before[1] and fake.calls == 1


def test_no_ai_advice_means_no_advice_frames(advice_job, monkeypatch):
    store, source = advice_job
    monkeypatch.setattr(advice, "interpreter_from_env", lambda: None)
    jobs.run_job(store, source, "vid1", "w1")
    video = store.get_video("vid1")
    assert video.status == "ready" and video.latest_advice_id
    assert store.get_problem_frames("vid1", jobs.advice_frames_id(video.latest_advice_id)) is None
    assert [k for k in store.frames if k[1].startswith("advice-")] == []


def test_a_failing_frame_step_leaves_the_analysis_and_the_advice_as_they_are(
    advice_job, monkeypatch
):
    store, source = advice_job

    def boom(*args, **kwargs):
        raise RuntimeError("the video could not be read")

    monkeypatch.setattr(advice_frames, "extract", boom)
    _, video = run(store, source, monkeypatch)
    assert video.status == "ready" and store.videos["vid1"]["job"].get("errorCode") is None
    stored = store.get_advice("vid1", video.latest_advice_id)
    assert stored["source"] == "ai" and stored["suggestions"]
    assert store.get_problem_frames("vid1", jobs.advice_frames_id(video.latest_advice_id)) is None


def test_advice_frames_go_when_the_video_is_deleted(advice_job, monkeypatch):
    store, source = advice_job
    _, video = run(store, source, monkeypatch)
    assert any("/frames/advice-" in path for path in store.files)
    jobs.delete_video(store, "vid1", "u1")
    assert not store.frames and not any("/frames/" in path for path in store.files)


# ---------- a video deleted while the worker is still adding to its result ----------
# After "ready" the worker writes the interpretation, the feedback, the advice (a model call
# of a minute or more; FAKE here) and two sets of frames, outside the job's lease. The
# swimmer can delete the video at any of those moments. In each test the deletion happens
# just before one of the writes lands, as it would if it arrived during that step.

LATE_WRITES = [
    ("save_interpretation", 1),
    ("save_feedback", 1),
    ("save_advice", 1),
    ("save_problem_frames", 1),  # the feedback's frames
    ("save_problem_frames", 2),  # the advice's frames
]


def delete_before(store, monkeypatch, method, nth, how):
    """Make the `nth` call of `store.method` arrive after the video was deleted (`gone`) or
    after its deletion started and stopped part-way (`deleting`)."""
    original, calls = getattr(store, method), {"n": 0, "late": 0}

    def late(*args, **kwargs):
        calls["n"] += 1
        if calls["n"] == nth:
            calls["late"] += 1
            if how == "gone":
                jobs.delete_video(store, "vid1", "u1")  # what DELETE /videos/{id} does
            else:
                store.videos["vid1"]["status"] = "deleting"
        return original(*args, **kwargs)

    monkeypatch.setattr(store, method, late)
    return calls


def nothing_left(store):
    assert store.get_video("vid1") is None
    for table in (
        store.analyses,
        store.interpretations,
        store.feedback,
        store.advice,
        store.frames,
    ):
        assert not [key for key in table if key[0] == "vid1"]
    assert not [path for path in store.files if "/vid1" in path]


@pytest.mark.parametrize("how", ["gone", "deleting"])
@pytest.mark.parametrize(("method", "nth"), LATE_WRITES)
def test_a_write_that_lands_after_the_video_was_deleted_is_removed_again(
    advice_job, monkeypatch, method, nth, how
):
    store, source = advice_job
    calls = delete_before(store, monkeypatch, method, nth, how)
    fake = FakeInterpreter(
        answer(
            suggestions=[
                suggestion(evidence_refs=["motion.cycle_to_cycle.cycle_duration_s"], times_s=[])
            ]
        )
    )
    monkeypatch.setattr(advice, "interpreter_from_env", lambda: fake)
    jobs.run_job(store, source, "vid1", "w1")  # must not raise: a deletion is not a failure
    assert calls["late"] == 1, "the write under test happened"
    nothing_left(store)
    # Nothing further was made for a video that is gone: no model call after the deletion.
    assert fake.calls == (0 if method in ("save_interpretation", "save_feedback") else 1)


def test_deleting_twice_and_deleting_after_the_worker_cleaned_up_are_harmless(
    advice_job, monkeypatch
):
    store, source = advice_job
    delete_before(store, monkeypatch, "save_advice", 1, "gone")
    monkeypatch.setattr(advice, "interpreter_from_env", lambda: FakeInterpreter(answer()))
    jobs.run_job(store, source, "vid1", "w1")
    nothing_left(store)
    # A repeated request finds nothing, says so, and changes nothing.
    assert jobs.delete_video(store, "vid1", "u1") == {"deleted": True, "already_deleted": True}
    nothing_left(store)


def test_a_deletion_that_stopped_part_way_is_finished_by_the_late_write(advice_job, monkeypatch):
    """The API's deletion failed after removing the files (a lost connection, simulated);
    the record is left as "deleting". The worker's next write must finish the job, not add
    to what is left."""
    store, source = advice_job
    original, state = store.save_advice, {"done": False}

    def late(*args, **kwargs):
        if not state["done"]:
            state["done"] = True
            store.fail_delete_at = "documents"
            with pytest.raises(jobs.JobRequestError) as incomplete:
                jobs.delete_video(store, "vid1", "u1")
            assert incomplete.value.status_code == 503
            store.fail_delete_at = None
            assert store.get_video("vid1").status == "deleting"
        return original(*args, **kwargs)

    monkeypatch.setattr(store, "save_advice", late)
    monkeypatch.setattr(advice, "interpreter_from_env", lambda: FakeInterpreter(answer()))
    jobs.run_job(store, source, "vid1", "w1")
    nothing_left(store)
