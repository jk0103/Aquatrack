#!/usr/bin/env bash
# Phase 9B: the first real GPU inference test, as commands. PREPARED, NEVER RUN.
#
# NOT TO BE RUN without the owner's separate approval of the provider, the permitted model
# use, the billing exposure, the resources created and the execution itself
# (docs/PHASE_9B_EXECUTION.md). Run it from Google Cloud Shell, not from the owner's Mac:
# the Mac has neither gcloud nor docker, and nothing is downloaded to it.
#
#   export PROJECT_ID=...            # the GPU project (created by the owner)
#   export ACCEPT_MODEL_TERMS=yes    # the owner's acceptance; without it nothing builds
#   bash worker/phase9b.sh <step>
#
# Steps, one at a time, in this order: check setup build create run status fetch
#                                      stop cleanup verify   (delete-image: only on purpose)
# Every paid step is bounded: one task, no retries, 15 minutes, one L4, one region.
set -euo pipefail

: "${PROJECT_ID:?set PROJECT_ID to the dedicated test project}"
REGION="us-central1"                      # the only region this script will use
REPO="aquatrack-test"
IMAGE="${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO}/worker:9b"
JOB="aquatrack-acceptance"
BUCKET="gs://${PROJECT_ID}-acceptance-out"
# The job's own identity: it may write the result bucket and nothing else. Without it the
# job would run as the project's default identity, which is an editor of the whole project.
SA_NAME="aquatrack-acceptance"
SA="${SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"
VIDEO_URL="https://upload.wikimedia.org/wikipedia/commons/9/9b/Front_Crawl_Underwater.webm"
VIDEO_SHA256="ce32d556ba1399b9dd5000f9a079475ca33377a9280cf30619a566ff8e9523c3"
MAX_EXECUTIONS=5                          # in total, failed starts included
TASK_TIMEOUT="15m"

# Never stop to ask: in a new project gcloud would otherwise wait for an answer.
export CLOUDSDK_CORE_DISABLE_PROMPTS=1
g() { gcloud --project "${PROJECT_ID}" "$@"; }

executions_so_far() { g run jobs executions list --job "${JOB}" --region "${REGION}" --format="value(name)" 2>/dev/null | wc -l | tr -d " "; }

case "${1:-}" in
  check)   # read-only: what project, what billing, what already exists. In a new project
           # the last line reports that the Cloud Run API is off, which `setup` turns on.
    g config list 2>/dev/null || true
    gcloud billing projects describe "${PROJECT_ID}"
    g run jobs list --region "${REGION}" || true
    ;;
  setup)   # enables APIs, creates the image repository and the output bucket
    g services enable run.googleapis.com artifactregistry.googleapis.com cloudbuild.googleapis.com storage.googleapis.com iam.googleapis.com
    g artifacts repositories create "${REPO}" --repository-format=docker --location="${REGION}"
    g storage buckets create "${BUCKET}" --location="${REGION}" --uniform-bucket-level-access
    g iam service-accounts create "${SA_NAME}" --display-name "AquaTrack acceptance test (result bucket only)"
    # A new service account is not known everywhere at once: the first real run answered
    # "does not exist" here seconds after creating it. Ask again for up to a minute.
    for _ in 1 2 3 4 5 6; do
      g storage buckets add-iam-policy-binding "${BUCKET}" --member "serviceAccount:${SA}" --role roles/storage.objectUser && break
      sleep 10
    done
    ;;
  build)   # one Cloud Build, at most 45 minutes; uploads only the .gcloudignore allowlist
    [ "${ACCEPT_MODEL_TERMS:-no}" = "yes" ] || { echo "ACCEPT_MODEL_TERMS is not yes"; exit 2; }
    g builds submit --config worker/cloudbuild.yaml \
      --substitutions="_IMAGE=${IMAGE},_ACCEPT=yes" .
    ;;
  create)  # the job: 1 L4, 4 vCPU, 16 GiB, 1 task, no retries, 15 minutes. A mounted
           # bucket belongs to root unless told otherwise (Google's volume-mount page), and
           # the worker is user 10001: the mount is given to that user so it can write.
    g run jobs create "${JOB}" --region "${REGION}" --image "${IMAGE}" \
      --service-account "${SA}" \
      --gpu 1 --gpu-type nvidia-l4 --no-gpu-zonal-redundancy \
      --cpu 4 --memory 16Gi \
      --tasks 1 --parallelism 1 --max-retries 0 --task-timeout "${TASK_TIMEOUT}" \
      --add-volume "name=out,type=cloud-storage,bucket=${BUCKET#gs://},mount-options=uid=10001;gid=10001" \
      --add-volume-mount "volume=out,mount-path=/out" \
      --set-env-vars "AQUATRACK_ENV=test,AQUATRACK_POSE_DEVICE=cuda,AQUATRACK_MODELS_STRICT=1" \
      --command python \
      --args "scripts/gpu_acceptance.py,--video-url,${VIDEO_URL},--video-sha256,${VIDEO_SHA256},--out-dir,/out"
    ;;
  run)     # one execution; refuses once the agreed number has been used
    n="$(executions_so_far)"
    [ "${n}" -lt "${MAX_EXECUTIONS}" ] || { echo "already ${n} executions: the agreed maximum is ${MAX_EXECUTIONS}"; exit 2; }
    g run jobs execute "${JOB}" --region "${REGION}" --wait
    ;;
  status)
    g run jobs executions list --job "${JOB}" --region "${REGION}"
    # start-up time = startTime - createTime; set the report's started_at against them
    for e in $(g run jobs executions list --job "${JOB}" --region "${REGION}" --format="value(name)" 2>/dev/null); do
      g run jobs executions describe "${e}" --region "${REGION}" \
        --format="table(name,createTime,startTime,completionTime,succeededCount,failedCount)"
    done
    ;;
  fetch)   # the report and the new RawPose (a few hundred kB) to ./phase9b-out
    mkdir -p phase9b-out
    g storage cp "${BUCKET}/acceptance.json" "${BUCKET}/${VIDEO_SHA256}.rawpose.npz" phase9b-out/
    g logging read "resource.type=cloud_run_job AND resource.labels.job_name=${JOB} AND textPayload:ACCEPTANCE_REPORT" --limit 5 --format="value(textPayload)" > phase9b-out/log-report.txt || true
    ls -la phase9b-out
    ;;
  stop)    # EMERGENCY STOP: end anything running, then remove the job
    for e in $(g run jobs executions list --job "${JOB}" --region "${REGION}" --format="value(name)" 2>/dev/null); do
      g run jobs executions cancel "${e}" --region "${REGION}" --quiet || true
    done
    g run jobs delete "${JOB}" --region "${REGION}" --quiet || true
    ;;
  cleanup) # everything this script created. Not the project, and not its billing link
    g run jobs delete "${JOB}" --region "${REGION}" --quiet || true
    g storage rm --recursive "${BUCKET}" || true
    g storage rm --recursive "gs://${PROJECT_ID}_cloudbuild" || true
    g iam service-accounts delete "${SA}" --quiet || true
    echo "Now: bash worker/phase9b.sh verify"
    # The project itself stays (owner's decision, 2026-11-29: it becomes AquaTrack's GPU
    # project). Its billing link is not touched and it is never deleted from here.
    ;;
  delete-image)  # the image repository: kept by `cleanup`, because the production worker
                 # job runs the same image. Rebuilding it takes about half an hour.
    g artifacts repositories delete "${REPO}" --location "${REGION}" --quiet
    ;;
  verify)  # what still exists
    g run jobs list --region "${REGION}" || true
    g run services list || true
    g artifacts repositories list || true
    g iam service-accounts list || true
    g storage buckets list --format="value(name)" || true
    g compute instances list 2>/dev/null || true
    gcloud billing projects describe "${PROJECT_ID}" || true
    ;;
  *)
    echo "usage: PROJECT_ID=... bash worker/phase9b.sh check|setup|build|create|run|status|fetch|stop|cleanup|delete-image|verify"; exit 2 ;;
esac
