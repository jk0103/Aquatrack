# Phase 10I: CPU threads of the worker's two models (2026-12-03 UTC)

Same models, weights, input sizes, precision, frames, order, thresholds and analysis; no GPT
call, no analysis run, no change to the web app, API or rules. Only how the pose model's ONNX
Runtime session uses the job's 4 vCPU.

## 1. What runs, and how it used the CPU

- Detector: YOLO11m (`yolo11m.pt`) through Ultralytics 8.4.210 on PyTorch (CPU), imgsz 640.
- Pose: RTMW-x ONNX (`rtmw_x_stock.onnx`) through rtmlib on ONNX Runtime 1.31.0,
  CPUExecutionProvider. Both are created once per worker; per frame the detector runs, then the
  pose model on the chosen box (sequential; the box tracker carries state from frame to frame).
- Threads before 10I, set nowhere in AquaTrack:
  - Ultralytics sets `OMP_NUM_THREADS=1` in the environment when it is unset, and on its first
    prediction `torch.set_num_threads(min(8, cpu_count - 1))`.
  - rtmlib creates the ONNX Runtime session with no SessionOptions, so ONNX Runtime picks its
    own intra-op thread count, and its threads spin while waiting for work (the default).
- The job: gen2, 4 vCPU, 16 GiB, 1 task, no thread settings in its environment. Inside it the
  process sees more CPUs than it is given: 5 visible with a quota of 3.72 CPUs (Intel Xeon
  2.20 GHz host) or 6 visible with a quota of 4.17 (AMD EPYC 7B13 host), depending on the host,
  so Ultralytics chose 4 or 5 PyTorch threads.
- The bottleneck found: the detector got slower when ONNX Runtime had more threads (0.148 s to
  0.349 s per frame), although the two models never run at the same time. ONNX Runtime's idle
  threads kept spinning after each pose run and took CPU from PyTorch.

The last real run (10G, `aquatrack-worker-cpu-hkqrx`, 14 min 36 s) from its own log: container
start about 23 s, model loading about 12 s, job to "analysis ready" 11 min 53 s (download,
decoding, detector, pose model, measurements: not logged separately), then 1 min 55 s to the
model's answer, then about 9 s for frames. Decoding and the two models' shares of the 11 min 53 s
are not known from that run.

## 2. Measured on Cloud Run (`scripts/bench_threads.py`)

A temporary job (`aquatrack-bench-10i`: the worker image `d3502e27…`, same 4 vCPU / 16 GiB gen2,
no secrets, no AquaTrack settings; deleted afterwards) ran the worker's own detection and pose
code on 60 consecutive frames (100 to 159) of the public reference clip (1920x1080, 25 fps,
SHA-256 checked), one process per setting. Decoding happened first and is not in the times;
one warm-up frame was not counted and the tracker was reset after it, so every setting started
from the same state.

| Execution (host) | Setting | Frames | Load s | Window s | s / frame | Detector | Pose | vs base |
|---|---|---|---|---|---|---|---|---|
| x7zgt (Intel, 5 CPUs, quota 3.72) | base: PyTorch 4 (Ultralytics), ORT default | 60 | 4.19 | 25.94 | 0.432 | 0.197 | 0.235 | |
| | PyTorch 1 | 60 | 1.34 | 41.89 | 0.698 | 0.462 | 0.237 | +62% |
| | PyTorch 2 | 60 | 1.36 | 28.94 | 0.482 | 0.250 | 0.233 | +12% |
| | PyTorch 4 (= base) | 60 | 1.36 | 26.12 | 0.435 | 0.199 | 0.236 | +1% |
| | ORT 1 | 60 | 2.17 | 45.97 | 0.766 | 0.148 | 0.618 | +77% |
| | ORT 2 | 60 | 2.15 | 29.07 | 0.484 | 0.155 | 0.329 | +12% |
| | ORT 4 | 60 | 2.11 | 32.95 | 0.549 | 0.349 | 0.200 | +27% |
| tlnnn (AMD, 6 CPUs, quota 4.17) | base: PyTorch 5 (Ultralytics), ORT default | 60 | 3.34 | 29.16 | 0.486 | 0.208 | 0.278 | |
| | ORT default, no spinning | 60 | 1.72 | 26.35 | 0.439 | 0.158 | 0.281 | -10% |
| | ORT 4, no spinning | 60 | 1.72 | 22.97 | 0.383 | 0.153 | 0.230 | -21% |
| | ORT default, no spinning, OMP passive | 60 | 1.69 | 25.87 | 0.431 | 0.157 | 0.274 | -11% |
| | ORT 4, no spinning, OMP passive | 60 | 1.72 | 22.82 | 0.380 | 0.160 | 0.221 | -22% |
| fdfnh (AMD, 6 CPUs, quota 4.17) | base | 60 | 3.73 | 28.53 | 0.475 | 0.203 | 0.273 | |
| | ORT 4, no spinning | 60 | 1.71 | 22.90 | 0.382 | 0.153 | 0.229 | -20% |
| | ORT 4, no spinning, PyTorch 4 | 60 | 1.70 | 23.34 | 0.389 | 0.169 | 0.220 | -18% |
| | ORT 4, no spinning (again) | 60 | 1.72 | 23.25 | 0.388 | 0.156 | 0.231 | -18% |
| | base (again) | 60 | 1.10 | 28.79 | 0.480 | 0.206 | 0.274 | |

"Load" is model creation in that process (the first process of each execution also loads the
libraries from a cold disk). Times on different hosts are not comparable with each other; each
comparison is within one execution. Average cores busy: base 3.4 to 3.7, chosen setting 3.95 to
3.97. Peak memory: 1.42 GB base, 1.63 to 1.66 GB with the chosen setting.

Chosen: ONNX Runtime 4 intra-op threads, spinning off; PyTorch as Ultralytics sets it. In the
recheck, alternating base and chosen: 0.478 s and 0.385 s per frame on average, about 19% less.
OMP passive waiting and pinning PyTorch to 4 added nothing measurable.

## 3. Same results

For every setting the comparison with base over the 60 frames: the same frames without a pose,
the same target chosen in every frame, the same box source, and the same values: largest
difference in keypoint coordinates, scores and boxes 0 for every ONNX Runtime setting (the
model file, inputs and preprocessing are the same; only scheduling changed). The only nonzero
differences were with PyTorch on 1 thread (largest box difference 0.0009 px, keypoint 0.003 of
the frame, score 0.016), which was not chosen. Since the raw pose is bit-for-bit the same, the
cleaned pose, the measurements, their status, the findings and what is sent to the model follow
unchanged. This rests on 60 frames of one public clip, not on a full video or the private
clips.

## 4. What changed

- `analysis/pose/rtmw_backend.py`: on the CPU, the pose model's session takes
  `AQUATRACK_ORT_THREADS` (intra-op threads; unset or 0: library default) and
  `AQUATRACK_ORT_SPIN` ("0": no spinning) from the environment; otherwise rtmlib's own session is
  kept. A start line names the ONNX Runtime version, provider, threads, spinning and the CPUs the
  process sees. `tests/test_cpu_runtime.py`.
- `worker/Dockerfile`: `AQUATRACK_ORT_THREADS=4`, `AQUATRACK_ORT_SPIN=0`, set after the source
  (the dependency layers stay cached). A developer's machine keeps the library defaults.
- `scripts/bench_threads.py`, `worker/bench_10i.sh`, `worker/bench_10i_boot.py`: the benchmark
  and its Cloud Shell helper.

Deployed: Cloud Build `983b7bef-e631-42b1-b052-0e0337b985d4`, source `2ea41fd`, SUCCESS, 3 min
10 s (the first source-change build since 10H: 16 steps cached; 151.6 s fetching the cached
layers the new ones build on, then source 2.8 s, install 1.6 s, `worker --check` 12.8 s with the
start line "intra-op threads 4, spinning off", push 1.8 s, cache export 4.0 s). Image
`worker:cpu-10i` `sha256:a7b83a4190bc3b80d3cd7694d83401f2021aa24885a733d55bec39f7d9e854f7`; job
`aquatrack-worker-cpu` updated, not executed.

Rollback, either:
- the settings only: `gcloud run jobs update aquatrack-worker-cpu --region us-central1
  --update-env-vars AQUATRACK_ORT_THREADS=0,AQUATRACK_ORT_SPIN=1` (library behaviour, same image);
- the image: `ROLLBACK=sha256:d3502e273b7e0521ac35740a6727592cd3ff453793302898b8541dd42124adfc
  bash worker/release_10g.sh rollback`.

## 5. Not verified

- A whole analysis with the new image: the time per frame of a real upload, and so the total.
  The 19% applies to the detector and pose model on 60 frames of a 1080p clip; decoding (a 2.7K
  phone video decodes much more slowly), downloads, measurements, the model call and start-up
  do not change with it, so the 14 min 36 s cannot be scaled by 19%.
- The private clips and longer windows.
- On the next real upload: the start line in the job's log (threads 4, spinning off), the time
  from "worker started" to "analysis ready", and that the result reads as before.

## 6. Use

CPU time: three benchmark executions, 5 min 52 s, 5 min 39 s and 4 min 31 s of job time
(container start included); the benchmark processes themselves 10 min 46 s in all. One Cloud
Build (3 min 10 s). No GPT call, no analysis.
