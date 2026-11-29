"""Real-inference acceptance test: run YOLO11m + RTMW-x on one video inside the worker image.

    python scripts/gpu_acceptance.py \\
        --video-url https://upload.wikimedia.org/wikipedia/commons/9/9b/Front_Crawl_Underwater.webm \\
        --video-sha256 ce32d556ba1399b9dd5000f9a079475ca33377a9280cf30619a566ff8e9523c3 \\
        --out-dir /out

THIS IS THE ONLY TEST THAT COUNTS AS REAL INFERENCE, AND IT HAS NOT BEEN RUN. It needs the
worker image (models installed, a GPU) and the owner's approval (docs/PHASE_9B_EXECUTION.md).
It uses no Firebase and no user data: one public video, fetched from its public URL and
checked against its known SHA-256 before anything runs.

What it writes to --out-dir, and prints as one JSON document to the log:

  acceptance.json               everything measured (below)
  <video sha256>.rawpose.npz    the new RawPose, named exactly like the saved reference

It records and never hides: the model check with file hashes and library versions, whether
the GPU was really used, frames per second (detector and pose apart), peak memory of the
process and of the GPU, and the analysis the existing pipeline makes of the new pose. When
a reference RawPose is given (--reference) it also compares the two, with the tolerances it
was judged against; otherwise that comparison is done afterwards on the developer's machine
with scripts/compare_pose.py, which needs no models.

Exit status: 0 ran (and, with a reference, within tolerance); 1 outside tolerance or not
comparable; 3 models not usable; 4 the video could not be fetched or is not the expected
file; 5 the run asked for a GPU and did not use one; 6 the output folder cannot be written
(found before any model is loaded, so no GPU time is spent on a run that could not be kept);
7 the GPU runtime does not fit this image (driver too old for the CUDA libraries in the
image, PyTorch cannot use the GPU, ONNX Runtime has no CUDA provider, or a first operation
on the GPU failed): found before any model is loaded, and never answered by running on the
CPU.

The same test has two targets, always named and never guessed (`--target`, or
AQUATRACK_ACCEPTANCE_TARGET in the job's environment; default gpu):

  gpu   the worker must be configured for a GPU (AQUATRACK_POSE_DEVICE=cuda) and must
        really use it. Everything above applies. A run on the CPU is never a pass.
  cpu   the worker must be configured for the CPU (AQUATRACK_POSE_DEVICE=cpu). No GPU or
        CUDA is asked for or needed; the pose model must be on ONNX Runtime's CPU provider.
        The models, the frames, the output and the comparison are the same.

A worker configured for the other device than the target is exit 8, before any model is
loaded: a CPU run cannot pass as the GPU test, nor the reverse.

The GPU runtime is read from the machine itself, not assumed from documentation:
`gpu_runtime` in the report has the NVIDIA driver version, the GPU's name and memory, the
CUDA and cuDNN versions PyTorch was built with, whether PyTorch can use the GPU, ONNX
Runtime's providers, and the result of one small computation on the GPU.

Start-up time is not something the script can see from inside: `started_at` (UTC) is when
this process began, to be set against the execution's own creation time
(`gcloud run jobs executions describe`).
"""
# ruff: noqa: E501

import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import urllib.request
from datetime import UTC, datetime
from pathlib import Path

from aquatrack.analysis.pipeline import analyze
from aquatrack.analysis.pose.compare import Tolerances, compare_metrics, compare_raw_pose
from aquatrack.analysis.pose.manifest import sha256_of
from aquatrack.analysis.pose.sources import PRECOMPUTED_SUFFIX, LocalModelPoseSource
from aquatrack.analysis.video import read_video_info, video_identity
from aquatrack.api.jobs import check_video_limits, rss_mb
from aquatrack.contracts import ModelConfig, RawPose, SessionInfo

SESSION = SessionInfo(stroke="Freestyle", camera="Underwater", distance="50 m")


def gpu_memory_mb() -> float | None:
    """Memory in use on the GPU, in MB: the whole device, so both models are counted (the
    detector is PyTorch's, the pose model ONNX Runtime's). nvidia-smi when the container has
    it, otherwise what the driver tells PyTorch. None where there is no GPU."""
    try:
        out = subprocess.run(
            ["nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits"],
            capture_output=True,
            text=True,
            timeout=10,
            check=True,
        ).stdout
        return max(float(x) for x in out.split())
    except Exception:
        pass
    try:
        import torch

        if not torch.cuda.is_available():
            return None
        free, total = torch.cuda.mem_get_info(0)
        return round((total - free) / 2**20, 1)
    except Exception:
        return None


MIN_GPU_MEMORY_MB = 200  # both models on the GPU use far more
# The oldest Linux driver branch NVIDIA lists for each CUDA major version (CUDA Toolkit
# release notes, table "Driver Range for Minor Version Compatibility", read 2026-11-29:
# "13.x >= 580", "12.x >= 525"). Libraries of a CUDA version do not work on a driver older
# than this, whatever the Python packages say about each other.
MIN_DRIVER = {12: "525", 13: "580"}


def _version(text: str) -> tuple[int, ...]:
    return tuple(int(x) for x in re.findall(r"\d+", text)[:3])


def driver_version() -> tuple[str, str]:
    """(version, where it was read from) of the NVIDIA driver on this machine; ("", "")
    when nothing can say. Three independent ways, because a container may lack any one."""
    try:
        import pynvml

        pynvml.nvmlInit()
        found = pynvml.nvmlSystemGetDriverVersion()
        return (found.decode() if isinstance(found, bytes) else str(found)), "nvml"
    except Exception:
        pass
    try:
        out = subprocess.run(
            ["nvidia-smi", "--query-gpu=driver_version", "--format=csv,noheader"],
            capture_output=True,
            text=True,
            timeout=10,
            check=True,
        ).stdout.split()
        if out:
            return out[0], "nvidia-smi"
    except Exception:
        pass
    try:
        text = Path("/proc/driver/nvidia/version").read_text()
        found = re.search(r"Kernel Module[^\d]*(\d+\.\d+(?:\.\d+)?)", text)
        if found:
            return found.group(1), "/proc/driver/nvidia/version"
    except Exception:
        pass
    return "", ""


def gpu_runtime() -> dict:
    """What this machine's GPU runtime really is. Reads; decides nothing."""
    from importlib.metadata import PackageNotFoundError, version

    driver, read_from = driver_version()
    found: dict = {"driver_version": driver, "driver_read_from": read_from}
    try:
        import torch

        built_for = torch.version.cuda or ""
        found["torch"] = {
            "version": torch.__version__,
            "built_for_cuda": built_for,
            "cudnn": str(torch.backends.cudnn.version() or ""),
            "cuda_available": bool(torch.cuda.is_available()),
        }
        if found["torch"]["cuda_available"]:
            found["gpu_name"] = torch.cuda.get_device_name(0)
            found["gpu_memory_total_mb"] = int(
                torch.cuda.get_device_properties(0).total_memory // 2**20
            )
            try:  # one real computation on the GPU, read back
                a = torch.arange(16, dtype=torch.float32, device="cuda").reshape(4, 4)
                value = float((a @ a).sum().item())
                found["gpu_operation"] = "ran on cuda:0" if value == 7120.0 else "wrong result"
            except Exception as e:
                found["gpu_operation"] = f"failed ({type(e).__name__})"
    except Exception as e:
        found["torch"] = {"error": type(e).__name__, "cuda_available": False}
    try:
        import onnxruntime as ort

        package = "onnxruntime"
        try:
            version("onnxruntime-gpu")
            package = "onnxruntime-gpu"
        except PackageNotFoundError:
            pass
        found["onnxruntime"] = {
            "version": ort.__version__,
            "package": package,
            "available_providers": list(ort.get_available_providers()),
        }
    except Exception as e:
        found["onnxruntime"] = {"error": type(e).__name__, "available_providers": []}
    return found


def runtime_problem(found: dict) -> str | None:
    """Why this GPU runtime cannot run the image, in one sentence; None when it can."""
    torch_info = found.get("torch", {})
    driver = found.get("driver_version", "")
    built_for = torch_info.get("built_for_cuda", "")
    major = _version(built_for)[0] if _version(built_for) else None
    needed = MIN_DRIVER.get(major or 0)
    if driver and needed and _version(driver) < _version(needed):
        return (
            f"the NVIDIA driver here is {driver}; the CUDA {built_for} libraries in this image "
            f"need {needed} or newer"
        )
    if not torch_info.get("cuda_available"):
        return (
            f"PyTorch cannot use a GPU here (driver {driver or 'not found'}, "
            f"PyTorch built for CUDA {built_for or 'none'})"
        )
    if found.get("gpu_operation") != "ran on cuda:0":
        return f"a first computation on the GPU did not work: {found.get('gpu_operation')}"
    if "CUDAExecutionProvider" not in found.get("onnxruntime", {}).get("available_providers", []):
        return "ONNX Runtime has no CUDA provider in this image (the CPU build is installed?)"
    return None


def now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def fetch_video(url: str, expected_sha256: str, dest: Path) -> Path:
    """Download the public test video and refuse anything that is not the expected file."""
    if not url.startswith("https://"):
        raise SystemExit("the test video must come from an https URL")
    request = urllib.request.Request(url, headers={"User-Agent": "aquatrack-acceptance/1.0"})
    with urllib.request.urlopen(request, timeout=120) as response, dest.open("wb") as out:  # noqa: S310
        while block := response.read(1 << 20):
            out.write(block)
    return dest


def run(args, source=None, runtime=None) -> tuple[int, dict]:
    """The test itself. `source` and `runtime` can be replaced in unit tests; a real run
    never passes them, and then the GPU runtime is always read and checked."""
    report: dict = {"real_inference": source is None, "started_at": now(), "video": {}}
    try:
        args.out_dir.mkdir(parents=True, exist_ok=True)
        probe = args.out_dir / "started.txt"
        probe.write_text(report["started_at"] + "\n")
    except OSError as e:
        report["error"] = f"the output folder cannot be written ({type(e).__name__})"
        return 6, report

    video = args.video
    if video is None:
        # Kept out of --out-dir (which may be a mounted bucket): the video is input, not a
        # result, and is removed with the temp folder when the job ends.
        video = Path(tempfile.mkdtemp(prefix="aquatrack-acceptance-")) / "input-video"
        try:
            fetch_video(args.video_url, args.video_sha256, video)
        except Exception as e:
            report["error"] = f"video download failed ({type(e).__name__})"
            return 4, report
    actual = sha256_of(video)
    report["video"] = {"sha256": actual, "bytes": video.stat().st_size}
    if args.video_sha256 and actual != args.video_sha256:
        report["error"] = "the video is not the expected file (SHA-256 differs)"
        return 4, report

    check_runtime = source is None or runtime is not None
    source = source or LocalModelPoseSource(ModelConfig.from_env())
    target = args.target
    report["target"] = {"asked": target, "configured_device": source.device}
    on_gpu = source.device.startswith("cuda")
    if (target == "gpu") != on_gpu:
        report["error"] = (
            f"this is the {target.upper()} test, but the worker is configured for "
            f"{source.device} (AQUATRACK_POSE_DEVICE)"
        )
        return 8, report
    if check_runtime and source.device.startswith("cuda"):
        report["gpu_runtime"] = (runtime or gpu_runtime)()
        problem = runtime_problem(report["gpu_runtime"])
        if problem:
            report["error"] = f"the GPU runtime does not fit this image: {problem}"
            return 7, report
    started = time.perf_counter()
    check = source.preflight()
    report["preflight"] = check.to_dict()
    report["model_load_s"] = round(time.perf_counter() - started, 2)
    if not check.ok:
        return 3, report
    if source.device.startswith("cuda") and "CUDAExecutionProvider" not in check.providers:
        report["error"] = "a GPU was requested and is not in use"
        return 5, report
    if target == "cpu" and check.providers[:1] != ["CPUExecutionProvider"]:
        report["error"] = "the CPU was requested and the pose model is not on the CPU provider"
        return 8, report

    problem = check_video_limits(video)
    if problem is not None:
        report["error"] = f"the worker's own limits refuse this video: {problem.code}"
        return 4, report
    identity = video_identity(video)
    info = read_video_info(video)
    peak_gpu = [gpu_memory_mb() or 0.0]

    def on_frame(done, total):
        if done % 50 == 0:
            peak_gpu[0] = max(peak_gpu[0], gpu_memory_mb() or 0.0)

    started = time.perf_counter()
    raw = source.get_raw_pose(video, identity, "acceptance", progress=on_frame)
    inference_s = time.perf_counter() - started
    stats = getattr(getattr(source, "_estimator", None), "last_run", None)
    frames = len(raw.frame_indices)
    report["run"] = {
        "frames": frames,
        "video_seconds": round(info.duration_s, 2),
        "inference_s": round(inference_s, 2),
        "frames_per_second": round(frames / inference_s, 2) if inference_s > 0 else None,
        "detector_s_per_frame": round(stats.detect_s / max(stats.frames, 1), 4) if stats else None,
        "pose_s_per_frame": round(stats.pose_s / max(stats.frames, 1), 4) if stats else None,
        "peak_process_memory_mb": round(rss_mb(), 1),
        "peak_gpu_memory_mb": peak_gpu[0] or None,
        "device": source.device,
    }
    if source.device.startswith("cuda") and report["run"]["peak_gpu_memory_mb"] is not None:
        # Both models loaded on the GPU hold several hundred MB of it. Almost nothing in use
        # means the work happened somewhere else, whatever the providers said.
        if report["run"]["peak_gpu_memory_mb"] < MIN_GPU_MEMORY_MB:
            report["error"] = "a GPU was requested but its memory was never used"
            return 5, report
    if raw.meta.video.sha256 != actual:
        report["error"] = "the RawPose is not tied to the video that was read"
        return 4, report
    report["models"] = {
        "detector": raw.meta.detector.model_dump(),
        "pose": raw.meta.pose.model_dump(),
        "config": raw.meta.config.model_dump(),
    }
    pose_path = args.out_dir / f"{actual}{PRECOMPUTED_SUFFIX}"
    raw.save(pose_path)
    report["artifacts"] = {"raw_pose": pose_path.name, "report": "acceptance.json"}

    result, _ = analyze(raw, "acceptance", SESSION, identity, video_path=video)
    new_metrics = [m.model_dump(mode="json") for m in result.metrics]
    report["analysis"] = {
        "grade": result.quality.grade.value,
        "valid_pose_pct": result.quality.valid_pose_pct,
        "metrics": {m["key"]: {"value": m["value"], "status": m["status"]} for m in new_metrics},
    }

    status = 0
    if args.reference:
        reference = RawPose.load(args.reference)
        comparison = compare_raw_pose(raw, reference, Tolerances())
        report["pose_comparison"] = comparison.to_dict()
        report["tolerances"] = Tolerances().__dict__
        ref_result, _ = analyze(reference, "reference", SESSION, identity, video_path=video)
        rows = compare_metrics(new_metrics, [m.model_dump(mode="json") for m in ref_result.metrics])
        report["metric_comparison"] = rows
        flagged = [r for r in rows if r.get("flag")]
        if not comparison.comparable:
            report["verdict"] = "not comparable"
        elif comparison.within_tolerance and not flagged:
            report["verdict"] = "within tolerance"
        else:
            report["verdict"] = "differences to explain"
        status = 0 if report["verdict"] == "within tolerance" else 1
    else:
        report["verdict"] = "ran; compare with the reference using scripts/compare_pose.py"
    return status, report


def main(argv: list[str] | None = None, source=None, runtime=None) -> int:
    parser = argparse.ArgumentParser()
    where = parser.add_mutually_exclusive_group(required=True)
    where.add_argument("--video", type=Path, help="a video file already in the container")
    where.add_argument("--video-url", help="public https URL of the test video")
    parser.add_argument("--video-sha256", default="", help="the SHA-256 the video must have")
    parser.add_argument("--reference", type=Path, help="the saved RawPose of the same video")
    parser.add_argument("--out-dir", type=Path, default=Path("acceptance-out"))
    parser.add_argument(
        "--target",
        choices=("gpu", "cpu"),
        default=os.environ.get("AQUATRACK_ACCEPTANCE_TARGET", "gpu").strip().lower() or "gpu",
        help="which test this is; the worker must be configured for the same device",
    )
    args = parser.parse_args(argv)
    if args.video_url and not args.video_sha256:
        parser.error("--video-url needs --video-sha256")
    status, report = run(args, source, runtime)
    report["exit_status"] = status
    report["finished_at"] = now()
    # One line, so it can be read back whole from the job's log. Printed first: the log
    # keeps the result even if the output folder fails.
    print("ACCEPTANCE_REPORT " + json.dumps(report, sort_keys=True, default=str), flush=True)
    try:
        (args.out_dir / "acceptance.json").write_text(json.dumps(report, indent=2, default=str))
    except OSError as e:
        print(f"could not write acceptance.json ({type(e).__name__})", file=sys.stderr)
        status = status or 6
    if status:
        print(
            f"acceptance test did not pass: {report.get('error') or report.get('verdict')}",
            file=sys.stderr,
        )
    return status


if __name__ == "__main__":
    raise SystemExit(main())
