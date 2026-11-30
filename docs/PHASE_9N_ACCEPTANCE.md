# Phase 9N: the corrected worker's first real run (2026-11-30)

One real analysis on the deployed service with the image of 9M (`cpu-9m`), on the clip whose
stroke rate was wrong in 9L (video A). One execution, one model call, no retry, no rebuild.
It shows that the corrected worker runs in the cloud and that the corrections act on this
clip as they did in the local replay. It is one clip in an unsupported setting (open water):
it says nothing more about accuracy in general than 9L did.

## 1. Input

`test_videos/9l/A_openwater_wetsuit.mp4` (ignored by git): sha256 `8dfc6860aa686669…`,
16.0 s, 25 fps, 400 frames, H.264 1920x1080: the file of 9L (Pexels 4866633, 31.5 to 47.5 s
of the original). The worker recorded the same video sha256 as in 9L. Uploaded through the
deployed upload page by a newly registered account, so the earlier analysis (another
account, video `QpeSxAhc2BMomF9HDt4u`, engine 0.1.0) is untouched and both can be compared.

## 2. The execution (read from Cloud Run and its logs)

| | |
| --- | --- |
| Execution | `aquatrack-worker-cpu-sz7dv`, succeeded 1, failed 0, container `exit(0)` |
| Image | `worker@sha256:ea2c7899025269e6858b43a89f8feec6d7431721dc74142851f5919cd432e74f` |
| Resources | 4 vCPU, 16 GiB, 0 retries |
| Times (UTC) | created 05:33:34, started 05:35:27, worker up 05:37:08, analysis ready 05:40:56, model call answered 05:41:25, worker stopped 05:41:46, completed 05:41:50 |
| Worker log | "pose source: local; execution target: cpu (cpu, as configured); AI advice: on"; RTMW-x ONNX loaded; one job |
| Model calls | exactly one `POST https://api.openai.com/v1/responses`, 200 |
| Stored | video `Yq4YhZoKFHwrKdDYJkCI`, `engine_version` 0.2.0, schema 1.2, pose source `local`, detector `yolo11m.pt` (ultralytics 8.4.210), pose `rtmw_x_stock.onnx`, advice checks 1.1 |

Running time 6 min 22 s from start (8 min 16 s from creation). The start took 1 min 53 s
and the worker another 1 min 41 s to be up: the first pull of a new image. On the page that
was 3.5 minutes of "Waiting to start", against a few seconds in 9L.

The new raw pose against 9L's for the same file: same frames, same missing points, boxes
equal to 0.001 px, largest difference in any keypoint value 0.31 (coordinates are
normalised; the difference is in the model's scores). The models gave the same output.

## 3. Before and after

| | 9L cloud (0.1.0) | local replay of 9L's pose (0.2.0) | this run (0.2.0) |
|---|---|---|---|
| Stroke rate | 33.5 /min, limited | 25.9 /min, limited | **25.9 /min, limited** |
| Time per cycle | 1.79 s | 2.32 s | **2.32 s** (2.317) |
| Trusted cycles of the timed arm | 2 | 1 | **1** (7.28 to 9.56 s) |
| The 1.27 s half cycle | trusted | fragment | **not trusted: "the other arm was not seen pulling between these two, so this may be half a cycle"** |
| Tracking | good, 100 % valid | limited, 77.8 % | **limited, 77.8 % valid** |
| Frames partly outside the picture | not recorded | 22.2 % | **22.2 %** (`cut_off_pct`) |
| Cycle count | unavailable | unavailable | unavailable |
| Body line, legs, head | 3.6°, −6.8°, −0.03 (limited) | unavailable | **unavailable** |
| Pull depth / elbow / catch | 0.64 / 131.2° / 33.7° (limited, 2 cycles) | (limited, 1 cycle) | **0.68 / 110.7° / 47.2° (limited, 1 cycle, 84.6 % of pull frames)** |
| Measurements made | 8 of 12, 0 reliable | 5 of 12 | **5 of 12, 0 reliable** |
| Advice | 1 suggestion on a left-pull timing difference | that suggestion dropped | **no suggestion** (below) |

By hand the rate was about 26 a minute. Nothing here is labelled reliable, and with one
cycle nothing should be. The arm values changed because the half cycle no longer
contributes; they come from one pull and were not checked against anything.

## 4. Advice (one call: 14 301 tokens in, 1 380 out, 748 reasoning)

The model made no suggestion. Kept: two observations (the one trusted cycle and that its
rate "describes that interval only"; the positions of the left arm in that cycle's closing
pull, with the stored elbow and forearm values), three data-quality notes (22.2 % of frames
partly outside the picture; 1 of 8 left-arm cycles trusted; projected angles, no alignment
values) and a summary asking for the whole swimmer in frame over several pulls. Nothing was
rejected by the checks. It does not repeat the timing-difference claim, states no fault,
and every number is a stored one. No frames were made for it (frames illustrate
suggestions; there was none: `frames=0 empty=no_issue`), so no annotated frame exists to
inspect for this run.

The checks' new rules were therefore not triggered online: the model, given the corrected
measurements and the tracking reasons, did not make the claim. That the rule drops the old
suggestion is shown only by the local replay in `docs/PHASE_9M_RELIABILITY.md`, section 5.

## 5. The page

Open from upload to the end, never reloaded (one navigation): waiting, starting, loading,
checking, "Finding your body position: frame n of N", measuring, saving; the result at
05:40:55 with the coaching note pending; the coaching text at 05:41:24. Heading "Too little
clear swimming to judge technique", stroke rate 26/min *Limited*, tracking *Limited* with
78 % pose found, the original video in place, the folded measurements listing the seven
unavailable ones with reasons. No page error. Checked at 1440 and 390 px.

## 6. Looked at by eye

The overlay sheet of the cycle boundaries shows what 9L showed: the arm under the body is
drawn as the left arm at some mid-pulls and as the right at others. **The limb swaps are
still there**; the pose is the same. Only their effect on the cycle count was removed.

## 7. Saved-pose replays (not cloud)

With the code of the image (`40476f1`): B is limited, subject uncertain, count 1 limited,
nothing reliable; C is insufficient (35.2 % valid, 64.8 % of frames at the picture's edge),
nothing measured; the three reference poses that give measurements give exactly the values
and labels they gave before 9M.

## 8. Found in this run

1. Body line, legs and head are unavailable here because the one cycle lies largely in
   frames at the picture's edge (30 of its 58), but the reason shown is "No complete stroke
   cycle could be followed in this clip". The value is rightly withheld; the wording is
   wrong. Not fixed (it would need another image).
2. A new image's first execution starts slowly (3.5 minutes before the worker took the job).
3. The limb swaps (section 6).
4. The motion profile sent to the model is not restricted to frames inside the picture; the
   model was told the share and did not lean on those frames here.

## 9. Cost

Not read from the billing pages (not checked). Estimates at list prices: the execution about
USD 0.04 (382 s of 4 vCPU and 16 GiB, before any free allowance); the model call a few
tens of cents. One execution, one model call, no retries, no other resource used.

## 10. Earlier results

The 0.1.0 analysis of this clip stays as it is, with its stroke rate of 33.5 and the
suggestion built on it: both are known to be wrong for the reason above. That does not make
every 0.1.0 result wrong: the two reference uploads recalculate to the same values. No
indicator was added to the page.
