"""How the CPU worker's two models use their threads (Phase 10I). Read-only: no Firebase, no
model call, no upload. The same detector (YOLO11m, PyTorch through Ultralytics), the same pose
model (RTMW-x ONNX), the same input frames, preprocessing and target tracking as the worker
(`RtmwEstimator.estimate_frame`); only the thread counts change.

One setting per process:

    python scripts/bench_threads.py run VIDEO --start 100 --frames 60 \
        [--torch-threads N] [--ort-threads N] --out result.npz

prints one JSON line: the machine as the process sees it (CPU count, affinity, cgroup quota),
the threads each runtime ended up with, model loading, decoding (done first, apart), one
warm-up frame (not timed with the rest; the tracker is reset after it, so every setting starts
the window from the same state), then the window: wall time, detector and pose time per
frame, CPU time used and peak memory. The keypoints, boxes and target choices go to `--out`.

Several settings, each in its own fresh process, in the order given, then compared with the
first ("base"):

    python scripts/bench_threads.py compare VIDEO --start 100 --frames 60 --out-dir DIR \
        base t2:torch=2 o2:ort=2 ...

"Default" means what the worker does today: Ultralytics sets PyTorch's threads to
min(8, cpu_count - 1) on its first prediction, and rtmlib creates the ONNX Runtime session
with no SessionOptions (ONNX Runtime picks its own intra-op thread count).
"""

from __future__ import annotations

import argparse
import json
import os
import resource
import subprocess
import sys
import time
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]


def machine() -> dict:
    info: dict = {"cpu_count": os.cpu_count()}
    if hasattr(os, "sched_getaffinity"):
        info["affinity"] = len(os.sched_getaffinity(0))
    for path in ("/sys/fs/cgroup/cpu.max", "/sys/fs/cgroup/cpu/cpu.cfs_quota_us"):
        try:
            info[Path(path).name] = Path(path).read_text().strip()
        except OSError:
            pass
    try:
        info["cpu_model"] = next(
            line.split(":", 1)[1].strip()
            for line in Path("/proc/cpuinfo").read_text().splitlines()
            if line.startswith("model name")
        )
    except (OSError, StopIteration):
        pass
    return info


def os_threads() -> int | None:
    """Threads in this process right now (Linux only)."""
    try:
        return len(os.listdir("/proc/self/task"))
    except OSError:
        return None


def cpu_seconds() -> float:
    r = resource.getrusage(resource.RUSAGE_SELF)
    return r.ru_utime + r.ru_stime


def peak_mb() -> float:
    kb = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    return round(kb / (1024 * 1024 if sys.platform == "darwin" else 1024), 1)


def run(args: argparse.Namespace) -> dict:
    import cv2
    import torch

    from aquatrack.analysis.pose.rtmw_backend import (
        BoxTracker,
        RtmwEstimator,
        YoloPersonDetector,
    )
    from aquatrack.contracts import ModelConfig

    out: dict = {"label": args.label, "machine": machine()}
    threads_start = os_threads()
    config = ModelConfig()
    models = Path(os.environ.get("AQUATRACK_MODELS_DIR", ROOT / "models"))

    t0 = time.perf_counter()
    detector = YoloPersonDetector(
        models / config.detector_weights,
        min_confidence=config.detector_confidence,
        device="cpu",
        imgsz=config.detector_imgsz,
    )
    estimator = RtmwEstimator(models / config.pose_weights, detector=detector, device="cpu")
    if args.ort_threads is not None or args.ort_spin is not None:
        import onnxruntime as ort

        options = ort.SessionOptions()
        if args.ort_threads is not None:
            options.intra_op_num_threads = args.ort_threads
        if args.ort_spin is not None:
            # idle intra-op threads sleep instead of spinning between runs
            options.add_session_config_entry("session.intra_op.allow_spinning", str(args.ort_spin))
        estimator._pose_model.session = ort.InferenceSession(
            str(models / config.pose_weights), options, providers=["CPUExecutionProvider"]
        )
    load_s = time.perf_counter() - t0
    threads_loaded = os_threads()

    # decoding, apart from inference: the window plus the frame before it for the warm-up
    t0 = time.perf_counter()
    capture = cv2.VideoCapture(str(args.video))
    capture.set(cv2.CAP_PROP_POS_FRAMES, args.start)
    frames = []
    while len(frames) < args.frames:
        ok, frame = capture.read()
        if not ok:
            break
        frames.append(frame)
    capture.release()
    decode_s = time.perf_counter() - t0
    fps = cv2.VideoCapture(str(args.video)).get(cv2.CAP_PROP_FPS) or 25.0

    def reset() -> None:
        estimator._tracker = BoxTracker(max(1, round(estimator.max_box_carry_s * fps)))
        estimator._previous_target = None
        estimator.last_frames = []
        from aquatrack.analysis.pose.rtmw_backend import RunStats

        estimator.last_run = RunStats()

    # warm-up: one frame (first prediction sets Ultralytics' thread count, first ORT run
    # allocates); then the requested PyTorch thread count, then a clean tracker
    reset()
    t0 = time.perf_counter()
    estimator.estimate_frame(frames[0])
    warm_s = time.perf_counter() - t0
    ultralytics_threads = torch.get_num_threads()
    if args.torch_threads is not None:
        torch.set_num_threads(args.torch_threads)
    reset()

    cpu0, t0 = cpu_seconds(), time.perf_counter()
    points = np.stack([estimator.estimate_frame(f) for f in frames])
    wall = time.perf_counter() - t0
    cpu = cpu_seconds() - cpu0
    stats = estimator.last_run
    records = estimator.last_frames
    boxes = np.array([r.box if r.box is not None else np.full(4, np.nan) for r in records])
    selection = np.array([str(getattr(r.selection, "value", r.selection)) for r in records])
    source = np.array([str(getattr(r.source, "value", r.source)) for r in records])
    if args.out:
        np.savez_compressed(
            args.out, points=points, boxes=boxes, selection=selection, source=source
        )

    n = len(frames)
    out.update(
        torch_threads=torch.get_num_threads(),
        ultralytics_set=ultralytics_threads,
        torch_interop=torch.get_num_interop_threads(),
        omp_env=os.environ.get("OMP_NUM_THREADS"),
        ort_threads=args.ort_threads,  # None: ONNX Runtime's own default
        ort_spin=args.ort_spin,  # None: ONNX Runtime's default (spinning allowed)
        omp_wait=os.environ.get("OMP_WAIT_POLICY"),
        os_threads={"start": threads_start, "loaded": threads_loaded, "end": os_threads()},
        frames=n,
        start=args.start,
        load_s=round(load_s, 2),
        decode_s=round(decode_s, 2),
        warm_s=round(warm_s, 2),
        wall_s=round(wall, 2),
        per_frame_s=round(wall / n, 4),
        detect_per_frame_s=round(stats.detect_s / n, 4),
        pose_per_frame_s=round(stats.pose_s / n, 4),
        cpu_s=round(cpu, 1),
        cpu_busy=round(cpu / wall, 2),  # average cores busy during the window
        peak_mb=peak_mb(),
    )
    return out


def compare(base: Path, other: Path) -> dict:
    a, b = np.load(base), np.load(other)
    pa, pb = a["points"], b["points"]
    xy = np.abs(pa[..., :2] - pb[..., :2])
    sc = np.abs(pa[..., 2] - pb[..., 2])
    box = np.abs(a["boxes"] - b["boxes"])
    return {
        "same_missing": bool((np.isnan(pa) == np.isnan(pb)).all()),
        "same_selection": bool((a["selection"] == b["selection"]).all()),
        "same_box_source": bool((a["source"] == b["source"]).all()),
        "xy_max": float(np.nanmax(xy)) if np.isfinite(xy).any() else 0.0,
        "xy_mean": float(np.nanmean(xy)) if np.isfinite(xy).any() else 0.0,
        "score_max": float(np.nanmax(sc)) if np.isfinite(sc).any() else 0.0,
        "box_px_max": float(np.nanmax(box)) if np.isfinite(box).any() else 0.0,
    }


def main() -> None:
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("run")
    r.add_argument("video")
    r.add_argument("--start", type=int, default=0)
    r.add_argument("--frames", type=int, default=60)
    r.add_argument("--torch-threads", type=int)
    r.add_argument("--ort-threads", type=int)
    r.add_argument("--ort-spin", type=int, choices=[0, 1])
    r.add_argument("--label", default="")
    r.add_argument("--out")
    c = sub.add_parser("compare")
    c.add_argument("video")
    c.add_argument("--start", type=int, default=0)
    c.add_argument("--frames", type=int, default=60)
    c.add_argument("--out-dir", required=True)
    c.add_argument(
        "settings",
        nargs="+",
        help="label[:torch=N][:ort=N][:spin=0|1][:env=NAME=VALUE]; the first is the base",
    )
    args = p.parse_args()
    if args.cmd == "run":
        print(json.dumps(run(args)), flush=True)
        return
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    results = []
    for setting in args.settings:
        label, *parts = setting.split(":")
        cmd = [sys.executable, __file__, "run", args.video, "--start", str(args.start)]
        cmd += ["--frames", str(args.frames), "--label", label]
        cmd += ["--out", str(out_dir / f"{label}.npz")]
        env = dict(os.environ)
        for part in parts:
            key, value = part.split("=", 1)
            if key == "env":
                name, val = value.split("=", 1)
                env[name] = val  # set before the process starts, as a job setting would be
                continue
            flag = {"torch": "--torch-threads", "ort": "--ort-threads", "spin": "--ort-spin"}
            cmd += [flag[key], value]
        t0 = time.perf_counter()
        done = subprocess.run(cmd, capture_output=True, text=True, env=env)
        line = [x for x in done.stdout.splitlines() if x.startswith("{")]
        if done.returncode or not line:
            print(json.dumps({"label": label, "error": done.stderr[-1500:]}), flush=True)
            continue
        result = json.loads(line[-1])
        result["process_s"] = round(time.perf_counter() - t0, 1)
        if results:
            result["vs_base"] = compare(
                out_dir / f"{results[0]['label']}.npz", out_dir / f"{label}.npz"
            )
        results.append(result)
        print(json.dumps(result), flush=True)


if __name__ == "__main__":
    main()
