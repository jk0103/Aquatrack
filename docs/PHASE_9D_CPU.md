# Phase 9D: the same worker on a Cloud Run CPU job

Status (2026-11-29): **the explicit CPU target is implemented and tested locally; the real
run on Cloud Run is recorded in section 5 only once it has happened.** Google refused the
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

## 5. The real run

Not run yet. Recorded here when it has been: start-up, model load, inference time, frames
per second, memory, the comparison with the reference, and the billed amount.

## 6. What is still open for production on CPUs

- Time per video is unmeasured on Cloud Run. A long clip (the limit is 180 s of video) may
  not fit the 60-minute task timeout or the worker's own one-hour job limit
  (`AQUATRACK_JOB_TIMEOUT_S`); to be set from the measured speed, not guessed.
- The swimmer waits longer; the result page already shows queue and progress states.
- Everything in `PHASE_9C_INTEGRATION.md` that is "not tested" remains so.
