# Phase 9D: the same worker on a Cloud Run CPU job

Status (2026-11-29): **the explicit CPU target is implemented, and one real execution on
Cloud Run ran YOLO11m and RTMW-x on the public reference clip and agreed with the saved
reference (section 5).** That is one clip, one run, the acceptance job: not the production
worker, not Firebase, not the API. Google refused the
NVIDIA L4 quota request for `aquatrack-9b-test-516210`, so the first real cloud inference
runs on CPUs. Nothing about the models, their input size, the analysis or the advice is
reduced; a CPU run is slower, not different.

## 1. Can the image that was built for the GPU run on the CPU?

Image `…/aquatrack-test/worker@sha256:3a52dd0a4f4a2122bade8d23f650ce7f05ac0beba13e593ea26448533b9c1e43`.

- PyTorch's CUDA build runs on a machine without a GPU; `onnxruntime-gpu` contains the CPU
  provider. That is general knowledge about the two packages.
- **Evidence for this image:** its own build ran `AQUATRACK_POSE_DEVICE=cpu python -m
  aquatrack.worker --check` inside it on Cloud Build's CPU machine and passed: both files
  verified, `providers: ["CPUExecutionProvider"]`, both models run on a blank frame, 133
  points (`PHASE_9B_EXECUTION.md`, 10c). So loading and one forward pass on a CPU are shown
  for this exact image; a whole video is what the acceptance run adds.
- The image's default is `AQUATRACK_POSE_DEVICE=cuda`. A CPU job overrides that one variable
  in its own configuration. No rebuild is needed for the CPU acceptance test.

Known difference between the image and the repository now: the image holds the code of
commit `d972037`. Its acceptance script has no `--target` flag (it ignores
`AQUATRACK_ACCEPTANCE_TARGET`), and its detector is given no device on the CPU, which on a
machine without a GPU is the CPU. Both are corrected in the repository and take effect at
the next build; neither changes what a CPU job without a GPU does.

## 2. The execution target is explicit (`AQUATRACK_POSE_DEVICE`)

`cpu`, `cuda`, `cuda:N` or `mps`; anything else stops the worker (exit 2).

| | `cuda` (GPU job) | `cpu` (CPU job) |
| --- | --- | --- |
| GPU check before loading (PyTorch sees a GPU) | required; `gpu_unavailable` otherwise | not run: no GPU or CUDA is asked for |
| Detector (YOLO11m) | `device="cuda"` | `device="cpu"`, named outright (left unset, its library would pick a GPU where one exists) |
| Pose model (RTMW-x) | must be on `CUDAExecutionProvider`; `gpu_unavailable` otherwise | must be on `CPUExecutionProvider` first; `device_mismatch` otherwise |
| Falls back to the other | never | never |

The worker logs its target at start (`execution target: cpu (cpu, as configured)`), and every
RawPose records it (`pose.version: "onnxruntime 1.30.0 on cpu"`), so a stored result always
says how it was produced. The schema, the 133 points, the sampling and the analysis are
identical for both targets.

The acceptance test (`scripts/gpu_acceptance.py`) takes `--target gpu|cpu` (or
`AQUATRACK_ACCEPTANCE_TARGET`), default `gpu`. A worker configured for the other device is
exit 8 before any model loads: a CPU run can never pass as the GPU test. The GPU target
keeps everything it had (driver floor, CUDA provider, a computation on the GPU, GPU memory
really used).

## 3. Jobs (`worker/phase9b.sh`, `worker/phase9c.sh`: `TARGET=cpu`)

| | Acceptance test | Production worker (not created) |
| --- | --- | --- |
| Job | `aquatrack-acceptance-cpu` | `aquatrack-worker-cpu` |
| Shape | 4 vCPU, 16 GiB, no GPU, us-central1 | the same |
| Tasks, parallelism, retries | 1, 1, 0 | 1, 1, 0 |
| Task timeout | 30 minutes | 60 minutes |
| Identity | `aquatrack-acceptance` (result bucket only) | `aquatrack-worker` (`PHASE_9C_INTEGRATION.md`) |
| Runs | the acceptance script on the public clip | `python -m aquatrack.worker --drain --linger 20` |
| Output | `gs://…-acceptance-out/cpu/` | Firestore and Storage of the Firebase project |

No VM, no second queue. The dispatcher starts whichever job `AQUATRACK_WORKER_JOB` names
(`AQUATRACK_GPU_JOB` is still read); moving to a GPU later is creating `aquatrack-worker-gpu`
and changing that one setting.

## 4. Cost of one acceptance execution (list prices read 2026-11-29, us-central1, jobs)

vCPU $0.000018 per vCPU-second, memory $0.000002 per GiB-second: 4 vCPU and 16 GiB cost
$0.000104 per second, $0.37 per hour. The 30-minute limit bounds one execution at **$0.19**;
a run of about 10 minutes would be about $0.06. Cloud Run's monthly free allowance for jobs
(240,000 vCPU-seconds, 450,000 GiB-seconds per billing account) may cover all of it. No
Cloud Build (the image is reused) and no new Artifact Registry storage. The stored image
continues to cost about $0.04 a day.

## 5. The real run (2026-11-29, one execution, approved by the owner beforehand)

Job `aquatrack-acceptance-cpu` in `aquatrack-9b-test-516210`, us-central1: 4 vCPU, 16 GiB,
no GPU, 1 task, 0 retries, 30-minute limit, service account `aquatrack-acceptance`, image
`worker:9b` (digest `sha256:3a52dd0a…9c1e43`, not rebuilt), `AQUATRACK_POSE_DEVICE=cpu`.
Execution `aquatrack-acceptance-cpu-vs8cf`. Quotas checked first: 200 vCPU and about 429 GB
of memory for the region.

| | Measured |
| --- | --- |
| Outcome | succeeded; the container exited 0; report `exit_status` 0, `real_inference` true |
| Execution created / container started / completed (UTC) | 12:56:06 / 12:59:53 / 13:05:19 |
| Wait before the container started (pulling the 11 GB image) | 3 min 47 s |
| Container start to the script's first line | 58 s |
| Model check and load (`model_load_s`) | 23.3 s |
| Frames | 328 of 328 (13.12 s of video) |
| Inference | 228.2 s, **1.44 frames per second** (detector 0.343 s, pose model 0.346 s per frame) |
| Peak process memory | 1,585 MB (of 16 GiB) |
| Device | `cpu`; pose model on `CPUExecutionProvider` only; no GPU looked for (`gpu: {}`) |
| Libraries | torch 2.14.0, onnxruntime-gpu 1.30.0, ultralytics 8.4.210, rtmlib 0.0.16 |
| Model files | `yolo11m.pt` `d5ffc1a6…`, `rtmw_x_stock.onnx` `04fcaf04…`, both verified against the manifest |
| Video | SHA-256 `ce32d556…e9523c3`, 12,560,020 bytes, fetched by the job from its public URL |
| Pose model output | 133 points (`simcc_x` [1, 133, 576], `simcc_y` [1, 133, 768]) |
| Output | `acceptance.json` and `ce32d556….rawpose.npz` (366,530 bytes) in `gs://aquatrack-9b-test-516210-acceptance-out/cpu/` |
| Analysis of the new pose | grade good, 100% of frames with a valid pose; stroke rate 24.0, cycle 2.5 s, 4 cycles |

Comparison with the saved reference (`scripts/compare_pose.py`, run in Cloud Shell on the
fetched file, the reference file uploaded from the development Mac, the video downloaded
again and checked by hash): **within tolerance.** 328 and 328 frames; swimmer found in 100%
of both; median box overlap 1.0; confident body joints: median 0.0 px, 95th percentile
0.0 px; one outlier of 624 px (left wrist, a single point); median raw score 7.631 on both;
100% on the same side of the cut-off. Every metric has the same status and value, except
the minimum elbow angle (115.5 against 115.9 degrees, status limited on both). The result
is closer to the reference than the development Mac's own CPU run (median 2.6 px), which is
what one would expect if the reference was also made on x86 Linux; that was not checked.

Against the development Mac (same script, same clip, same day): 139 s and 2.36 frames per
second there, 228 s and 1.44 here; 1.2 GB there, 1.6 GB here.

One message to know about: the bucket mount logged `BufferedWriteHandler.OutOfOrderError`
while the pose file was written (NumPy writes the archive out of order, and the mount then
writes it another way). The file arrived complete: it loaded and compared.

Cost. Estimated from the list prices: the container ran 326 s at $0.000104 per second,
about **$0.034**, possibly nothing after the monthly free allowance. **Observed: not yet
known**; the billing report shows it a day later. No build, no new storage.

What this shows: the image built for the GPU runs the full models on Cloud Run CPUs and
reproduces the reference on this clip. What it does not show: a second clip, a longer clip,
the production worker against Firebase, the dispatcher starting it, or any authentication
of Phase 9C.

## 6. What is still open for production on CPUs

- Speed, from one clip: about 0.7 s per frame, so about 17 s of work per second of this
  video (25 frames per second), plus roughly 5 minutes before work starts (image pull,
  container start, model load) when no worker is already running. By that rate a 60 s clip
  would take about 17 minutes and the 180 s limit about 52 minutes, which does not fit a
  60-minute task timeout with the start-up or leave room for the advice call. Before the
  production job is created: either a longer timeout (and `AQUATRACK_JOB_TIMEOUT_S`) or a
  lower video-length limit, decided by the owner. Extrapolated, not measured.
- The start-up wait is mostly the image's size (11 GB, most of it CUDA libraries a CPU job
  never uses). A CPU-only image would start faster and cost a build; not needed to work.
- The swimmer waits longer; the result page already shows queue and progress states.
- Everything in `PHASE_9C_INTEGRATION.md` that is "not tested" remains so.
