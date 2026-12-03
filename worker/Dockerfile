# The AquaTrack inference worker: YOLO11m + RTMW-x on a GPU. PREPARED, NEVER BUILT.
#
# Building downloads model weights whose licences are not settled
# (docs/MODEL_LICENSING_DECISION.md) and about 3 GB of Python packages. It must happen in
# a cloud build, never on the owner's Mac, and only after the owner approves:
#
#   gcloud builds submit --config worker/cloudbuild.yaml      (docs/PHASE_9B_EXECUTION.md)
#
# No weights are in the repository or the build context (.dockerignore is an allowlist).
# The detector comes from Ultralytics' own release; the pose model is exported in a
# throw-away stage from the checkpoint on OpenMMLab's own download host. Nothing comes from
# a personal Drive or Colab. The manifest written here pins the exact files; the worker
# refuses to start if they change.
#
# CUDA: there is no CUDA base image. The locked PyTorch (2.14.0) brings the CUDA 13 and
# cuDNN 9 libraries as pip packages, and onnxruntime-gpu is pinned to a release that
# ONNX Runtime documents as built for CUDA 13.0 and cuDNN 9 (1.27 to 1.30). Both therefore
# use the same libraries, which is what ONNX Runtime requires. The NVIDIA driver itself is
# mounted by Cloud Run (580.x, "13.0" per Google's GPU page). An earlier draft used a CUDA 12
# base image with an unpinned onnxruntime-gpu, which would have installed a CUDA 13 build
# against CUDA 12 libraries; that mismatch is what this layout removes.
# Checked again on 2026-11-29 against the pages themselves: Google's GPU pages for jobs and
# for services (both last updated 2026-11-18) give the L4 "the current NVIDIA driver
# version: 580.x.x (13.0)", and the release note of 2026-08-11 announces driver 580.x.x for
# L4. Before that the L4 had a 535 driver (CUDA 12.2), on which this image cannot work:
# NVIDIA lists CUDA 13.x as needing a 580 driver or newer. A CUDA 12 image is not a better
# fit today: PyTorch 2.14 has only a CUDA 12.6 build, and ONNX Runtime's CUDA 12 builds of
# 1.27 to 1.30 need CUDA 12.8 and are not on PyPI. So the image stays on CUDA 13.0 and the
# acceptance test reads the real driver first and stops (exit 7) if it is older than 580.
# onnxruntime-gpu is installed WITHOUT its [cuda,cudnn] extras: those would bring CUDA 13.5
# libraries, newer than the 13.0 the driver is documented for; it uses PyTorch's 13.0 ones.
# NOT VERIFIED until a build and a GPU run: that these versions load together on the L4.

# ---- stage 1: export the pose model (a tool chain the worker itself does not need)
FROM python:3.11-slim AS export
ARG ACCEPT_MODEL_TERMS=no
RUN test "$ACCEPT_MODEL_TERMS" = "yes" || (echo "Model terms not accepted: see docs/MODEL_LICENSING_DECISION.md" && false)
RUN apt-get update && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /src
# CPU-only PyTorch is enough to export. mmengine / mmcv-lite / mmpose / mmdet are the
# versions of the Phase 1 export. numpy is held below 2 because the prebuilt xtcocotools
# wheel for Python 3.11 dates from 2023. mmpose and mmdet are installed without their
# declared dependencies (one of them, chumpy, has no wheel and is not needed to export),
# so what they import is listed here by hand.
RUN pip install --no-cache-dir torch==2.5.1 torchvision==0.20.1 --index-url https://download.pytorch.org/whl/cpu \
    && pip install --no-cache-dir "numpy<2" "opencv-python-headless<4.12" onnx "onnxruntime<1.24" \
       mmengine==0.10.7 xtcocotools==1.14.3 json_tricks munkres scipy pillow matplotlib \
       pycocotools shapely terminaltables six tqdm pydantic \
    && pip install --no-cache-dir --no-deps mmcv-lite==2.1.0 mmpose==1.3.2 mmdet==3.3.0
# Only what the export needs, so that a change elsewhere in the application does not redo the
# export (a cached layer is reused only while everything copied before it is unchanged): the
# two scripts and the four small modules they import (manifest, base and their packages).
COPY src/aquatrack/__init__.py ./src/aquatrack/
COPY src/aquatrack/analysis/__init__.py ./src/aquatrack/analysis/
COPY src/aquatrack/analysis/pose/__init__.py src/aquatrack/analysis/pose/base.py src/aquatrack/analysis/pose/manifest.py ./src/aquatrack/analysis/pose/
COPY scripts/export_rtmw_onnx.py scripts/fetch_models.py ./scripts/
ENV PYTHONPATH=/src/src TORCH_FORCE_NO_WEIGHTS_ONLY_LOAD=1
RUN python scripts/export_rtmw_onnx.py --self-check \
    && python scripts/export_rtmw_onnx.py --out /models/rtmw_x_stock.onnx --accept-model-terms \
    && python scripts/fetch_models.py --models-dir /models --accept-model-terms --add rtmw_x_stock.onnx

# ---- stage 2: the worker
FROM python:3.11-slim AS worker
# What the image is built for, which is also its default execution target
# (AQUATRACK_POSE_DEVICE):
# cuda (default): PyTorch with its CUDA 13 libraries and onnxruntime-gpu, for a GPU job. It
#   also runs on a CPU job that sets AQUATRACK_POSE_DEVICE=cpu (docs/PHASE_9D_CPU.md), but
#   it is about 11 GB, most of it CUDA.
# cpu: the same locked application with PyTorch's CPU build and the locked CPU ONNX Runtime:
#   no CUDA library at all, a much smaller image and a faster start. It cannot use a GPU.
#   NOT VERIFIED until it is built: that PyTorch's CPU wheel of this version installs here.
ARG RUNTIME=cuda
ENV PYTHONUNBUFFERED=1 UV_LINK_MODE=copy UV_COMPILE_BYTECODE=1
RUN apt-get update && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 zlib1g ca-certificates \
    && rm -rf /var/lib/apt/lists/* && pip install --no-cache-dir uv
# Run as an unprivileged user; the image holds no credentials of any kind. The user owns /app
# from the start and installs into it, so its files are the worker's without a `chown -R`
# after the source is copied: that step rewrote the whole virtualenv (several GB) into a new
# layer on every source change, which a cached build then had to export and push again
# (Phase 10H). Ownership is the same as before: /app and everything in it is the worker's,
# /models stays root's.
RUN useradd --create-home --uid 10001 worker && mkdir /app && chown worker /app
WORKDIR /app
USER worker
# The dependencies first, from the lock file alone: this heavy layer (PyTorch, Ultralytics,
# ONNX Runtime) is reused by a cached build as long as pyproject.toml and uv.lock are
# unchanged. The application itself is installed after it (below), the same way as before:
# editable, from /app/src, with no dependency of its own resolved again.
COPY --chown=worker pyproject.toml uv.lock README.md ./
# The locked application dependencies plus the pose extra (ultralytics 8.4.210, the version
# that produced the reference pose; PyTorch with its CUDA 13 libraries), then the GPU build
# of ONNX Runtime in place of the CPU one (the two cannot be installed together).
# The `llm` extra is the OpenAI SDK: the hybrid advice call is made by the worker, after the
# job is finished. No key is in the image; it arrives as a secret in the job's environment.
RUN test "$RUNTIME" = "cuda" || test "$RUNTIME" = "cpu" || (echo "RUNTIME must be cuda or cpu" && false)
RUN uv sync --locked --no-dev --extra pose --extra llm --no-install-project \
    && if [ "$RUNTIME" = "cuda" ]; then \
         uv pip uninstall onnxruntime \
         && uv pip install "onnxruntime-gpu>=1.30,<1.31"; \
       else \
         uv pip install --reinstall-package torch --reinstall-package torchvision \
           "torch==2.14.0" "torchvision==0.29.0" --index-url https://download.pytorch.org/whl/cpu \
         && (uv pip list --format freeze | cut -d= -f1 \
             | grep -E '^(nvidia-|cuda-|triton$)' | xargs -r uv pip uninstall); \
       fi
COPY --from=export /models /models
COPY --chown=worker src ./src
COPY --chown=worker scripts ./scripts
RUN uv pip install --no-deps -e .
ENV PATH="/app/.venv/bin:$PATH" \
    AQUATRACK_MODELS_DIR=/models \
    AQUATRACK_MODELS_STRICT=1 \
    AQUATRACK_POSE_SOURCE=local \
    AQUATRACK_WORKER=external \
    AQUATRACK_POSE_DEVICE=$RUNTIME \
    AQUATRACK_ORT_THREADS=4 \
    AQUATRACK_ORT_SPIN=0
# The pose model's ONNX Runtime session on the CPU (Phase 10I, docs/PHASE_10I_CPU_THREADS.md):
# 4 intra-op threads for the job's 4 vCPU, and idle threads sleep instead of spinning, so they
# leave the CPU to the detector between pose runs. Measured on the Cloud Run job: about 19%
# less time per frame, identical outputs. A job may override them (0 / 1 restore the
# library's own behaviour); the detector's PyTorch threads stay as Ultralytics sets them.
# Fails the build if the files, manifest or pose model contract are wrong. The GPU itself
# can only be checked where there is one: the same check runs again when the worker starts.
RUN AQUATRACK_POSE_DEVICE=cpu AQUATRACK_ENV=test python -m aquatrack.worker --check
# AQUATRACK_POSE_DEVICE above is the image's default execution target: what it was built
# for. A cuda image is also a CPU worker when a CPU job sets AQUATRACK_POSE_DEVICE=cpu in
# its own environment (PyTorch's CUDA build and onnxruntime-gpu both run on the CPU, which
# the check on the line above shows for the image being built). A cpu image asked for cuda
# stops at its own check. Nothing switches by itself in either direction.
# Work through whatever is queued, then exit, so nothing idles on a billed GPU. The queue
# must have stayed empty for 20 s first: a video queued as the last one finished is taken by
# this worker instead of paying for another start (docs/GPU_DISPATCH.md).
ENTRYPOINT ["python", "-m", "aquatrack.worker"]
CMD ["--drain", "--linger", "20"]
