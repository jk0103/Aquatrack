#!/usr/bin/env bash
# Phase 9C: connect the Firebase project, the API and the GPU project. PREPARED, NEVER RUN.
#
# Two Google Cloud projects (docs/PHASE_9C_INTEGRATION.md):
#   FIREBASE_PROJECT   Auth, Firestore, Storage: the swimmers' data
#   GPU_PROJECT        the worker image, the Cloud Run GPU job, the scheduler, the secret
# No service-account key is created anywhere in this script. The worker runs as its own
# service account; the API on Vercel acts as another one through workload identity
# federation; Cloud Scheduler signs its calls as a third.
#
# NOT TO BE RUN without the owner's approval of each step. Run it from Cloud Shell, one
# step at a time, in this order:
#
#   export GPU_PROJECT=...  FIREBASE_PROJECT=...  FIREBASE_BUCKET=...   # the bucket's name
#   export IMAGE=us-central1-docker.pkg.dev/$GPU_PROJECT/aquatrack-test/worker@sha256:...
#   export API_URL=https://...        # the deployed API's origin (scheduler, print-env)
#   export VERCEL_TEAM=...  VERCEL_PROJECT=...        # federation only
#   bash worker/phase9c.sh <step>
#
# Steps: check accounts firebase-access secret job job-access federation scheduler
#        print-env status pause resume
# `job` creates the worker job for TARGET (cpu by default, or gpu, which needs L4 quota) and
# nothing that runs by itself. `scheduler`
# is what makes the system live: every two minutes it asks the API whether a worker is
# needed. `pause` stops that again.
set -euo pipefail

: "${GPU_PROJECT:?set GPU_PROJECT to the Cloud Run GPU project}"
: "${FIREBASE_PROJECT:?set FIREBASE_PROJECT to the Firebase project}"
[ "${GPU_PROJECT}" != "${FIREBASE_PROJECT}" ] || { echo "GPU_PROJECT and FIREBASE_PROJECT are the same: this script is for two projects"; exit 2; }
case "${FIREBASE_PROJECT}" in aquatrack-demo-*) echo "the school demonstration's project is never used here"; exit 2 ;; esac

REGION="us-central1"                    # where the L4 quota was requested
# The worker's execution target: the same image and code on a CPU job (the default: no GPU
# quota is needed) or on a GPU job. Each has its own job name, so switching the product from
# one to the other is one setting on the API (AQUATRACK_WORKER_JOB) and nothing else.
TARGET="${TARGET:-cpu}"
GPU_FLAGS="--gpu 1 --gpu-type nvidia-l4 --no-gpu-zonal-redundancy"
case "${TARGET}" in
  cpu) JOB="aquatrack-worker-cpu"; DEVICE="cpu";  RESOURCES="";             TASK_TIMEOUT="90m" ;;
  gpu) JOB="aquatrack-worker-gpu"; DEVICE="cuda"; RESOURCES="${GPU_FLAGS}"; TASK_TIMEOUT="45m" ;;
  *) echo "TARGET must be cpu or gpu"; exit 2 ;;
esac
# One job inside one task (owner's decision for the first deployment, 2026-11-29: videos of
# up to 180 s, a 90-minute task on CPUs). The platform ends the task at TASK_TIMEOUT; the
# worker ends a job at JOB_LIMIT_S with a readable error and claims no job that could not
# finish inside the task (TASK_BUDGET_S). Every frame is analysed, so the number of frames
# is limited too: 5400 is 180 s at 30 frames per second, about 63 minutes at the one speed
# measured on Cloud Run CPUs (1.44 frames per second; docs/PHASE_9D_CPU.md).
JOB_LIMIT_S=4800
TASK_BUDGET_S=5400
MAX_VIDEO_SECONDS=180
MAX_VIDEO_FRAMES=5400
[ "${TARGET}" = "gpu" ] && { JOB_LIMIT_S=2400; TASK_BUDGET_S=2700; MAX_VIDEO_FRAMES=9000; }
SECRET="openai-api-key"
SWEEP="aquatrack-sweep"
POOL="vercel"                           # the names Vercel's Google Cloud guide uses
PROVIDER="vercel"
APP_ENV="${APP_ENV:-production}"        # AQUATRACK_ENV of the worker

WORKER_SA="aquatrack-worker@${GPU_PROJECT}.iam.gserviceaccount.com"
API_SA="aquatrack-api@${GPU_PROJECT}.iam.gserviceaccount.com"
SCHEDULER_SA="aquatrack-scheduler@${GPU_PROJECT}.iam.gserviceaccount.com"

# Never stop to ask: in a new project gcloud would otherwise wait for an answer.
export CLOUDSDK_CORE_DISABLE_PROMPTS=1
g() { gcloud --project "${GPU_PROJECT}" "$@"; }
f() { gcloud --project "${FIREBASE_PROJECT}" "$@"; }
need() { for name in "$@"; do [ -n "${!name:-}" ] || { echo "set ${name} for this step"; exit 2; }; done; }
project_number() { g projects describe "${GPU_PROJECT}" --format="value(projectNumber)"; }

case "${1:-}" in
  check)   # read-only
    g projects describe "${GPU_PROJECT}" --format="value(projectId,projectNumber,lifecycleState)"
    f projects describe "${FIREBASE_PROJECT}" --format="value(projectId,projectNumber,lifecycleState)"
    g iam service-accounts list --format="value(email)" || true
    g run jobs list --region "${REGION}" || true
    g artifacts docker images list "${REGION}-docker.pkg.dev/${GPU_PROJECT}/aquatrack-test" --include-tags --format="value(IMAGE,DIGEST)" || true
    ;;

  accounts)  # three identities in the GPU project; none of them gets a key
    g services enable iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com \
      run.googleapis.com secretmanager.googleapis.com cloudscheduler.googleapis.com \
      firestore.googleapis.com storage.googleapis.com identitytoolkit.googleapis.com
    g iam service-accounts create aquatrack-worker --display-name "AquaTrack GPU worker (reads and writes the Firebase project)"
    g iam service-accounts create aquatrack-api --display-name "AquaTrack API on Vercel (federated, no key)"
    g iam service-accounts create aquatrack-scheduler --display-name "AquaTrack sweep caller (signs a token, holds no role)"
    ;;

  firebase-access)  # grants made IN the Firebase project TO the GPU project's accounts
    need FIREBASE_BUCKET
    # Firestore: read and write documents. Nothing broader (not owner, not editor).
    f projects add-iam-policy-binding "${FIREBASE_PROJECT}" --member "serviceAccount:${WORKER_SA}" --role roles/datastore.user --condition=None
    f projects add-iam-policy-binding "${FIREBASE_PROJECT}" --member "serviceAccount:${API_SA}" --role roles/datastore.user --condition=None
    # Storage: objects of the one bucket (videos in, pose files and frames out; the API
    # deletes a video's files).
    f storage buckets add-iam-policy-binding "gs://${FIREBASE_BUCKET}" --member "serviceAccount:${WORKER_SA}" --role roles/storage.objectUser
    f storage buckets add-iam-policy-binding "gs://${FIREBASE_BUCKET}" --member "serviceAccount:${API_SA}" --role roles/storage.objectUser
    # Auth administration, for the API only: deleting an account's sign-in, access claims.
    f projects add-iam-policy-binding "${FIREBASE_PROJECT}" --member "serviceAccount:${API_SA}" --role roles/firebaseauth.admin --condition=None
    ;;

  secret)  # an empty secret; the owner adds the value, this script never sees it
    g secrets create "${SECRET}" --replication-policy automatic
    g secrets add-iam-policy-binding "${SECRET}" --member "serviceAccount:${WORKER_SA}" --role roles/secretmanager.secretAccessor
    echo "Now add the key yourself (it is read from the keyboard and never shown or stored in a file):"
    echo "  read -rs KEY && printf %s \"\$KEY\" | gcloud --project ${GPU_PROJECT} secrets versions add ${SECRET} --data-file=- && unset KEY"
    ;;

  job)     # the production worker job for TARGET (cpu by default; gpu needs L4 quota).
           # Creating it starts nothing.
    need IMAGE FIREBASE_BUCKET
    case "${IMAGE}" in *@sha256:*) ;; *) echo "IMAGE must name the image by digest (…@sha256:…), not by tag"; exit 2 ;; esac
    # shellcheck disable=SC2086  # RESOURCES is a list of flags, or nothing for the CPU
    g run jobs create "${JOB}" --region "${REGION}" --image "${IMAGE}" \
      --service-account "${WORKER_SA}" \
      ${RESOURCES} \
      --cpu 4 --memory 16Gi \
      --tasks 1 --parallelism 1 --max-retries 0 --task-timeout "${TASK_TIMEOUT}" \
      --set-env-vars "AQUATRACK_JOB_TIMEOUT_S=${JOB_LIMIT_S},AQUATRACK_TASK_BUDGET_S=${TASK_BUDGET_S},AQUATRACK_MAX_VIDEO_SECONDS=${MAX_VIDEO_SECONDS},AQUATRACK_MAX_VIDEO_FRAMES=${MAX_VIDEO_FRAMES},AQUATRACK_POSE_DEVICE=${DEVICE},AQUATRACK_ENV=${APP_ENV},AQUATRACK_ALLOW_PRODUCTION_FIREBASE=1,FIREBASE_PROJECT_ID=${FIREBASE_PROJECT},FIREBASE_STORAGE_BUCKET=${FIREBASE_BUCKET},AQUATRACK_ADVICE_PROVIDER=openai" \
      --set-secrets "OPENAI_API_KEY=${SECRET}:latest"
    ;;

  job-access)  # the API may start this one job and see its executions; nothing else
    g run jobs add-iam-policy-binding "${JOB}" --region "${REGION}" --member "serviceAccount:${API_SA}" --role roles/run.invoker
    g run jobs add-iam-policy-binding "${JOB}" --region "${REGION}" --member "serviceAccount:${API_SA}" --role roles/run.viewer
    ;;

  federation)  # Vercel's identity token may act as the API's service account, and only
               # the one Vercel project's production deployment
    need VERCEL_TEAM VERCEL_PROJECT
    SUBJECT="owner:${VERCEL_TEAM}:project:${VERCEL_PROJECT}:environment:production"
    g iam workload-identity-pools create "${POOL}" --location global --display-name "Vercel"
    g iam workload-identity-pools providers create-oidc "${PROVIDER}" --location global \
      --workload-identity-pool "${POOL}" \
      --issuer-uri "https://oidc.vercel.com/${VERCEL_TEAM}" \
      --allowed-audiences "https://vercel.com/${VERCEL_TEAM}" \
      --attribute-mapping "google.subject=assertion.sub" \
      --attribute-condition "assertion.sub == '${SUBJECT}'"
    g iam service-accounts add-iam-policy-binding "${API_SA}" \
      --role roles/iam.workloadIdentityUser \
      --member "principal://iam.googleapis.com/projects/$(project_number)/locations/global/workloadIdentityPools/${POOL}/subject/${SUBJECT}"
    ;;

  scheduler)  # THIS MAKES THE SYSTEM LIVE: every two minutes, ask the API to sweep
    need API_URL
    case "${API_URL}" in https://*) ;; *) echo "API_URL must be an https origin"; exit 2 ;; esac
    g scheduler jobs create http "${SWEEP}" --location "${REGION}" \
      --schedule "*/2 * * * *" --http-method POST \
      --uri "${API_URL%/}/internal/dispatch/sweep" \
      --oidc-service-account-email "${SCHEDULER_SA}" \
      --oidc-token-audience "${API_URL%/}" \
      --attempt-deadline 30s --max-retry-attempts 0
    ;;

  print-env)  # what to set on the API's host (Vercel). Names and identifiers, no secret.
    need FIREBASE_BUCKET API_URL
    cat <<EOF
AQUATRACK_ENV=${APP_ENV}
AQUATRACK_ALLOW_PRODUCTION_FIREBASE=1
AQUATRACK_WORKER=external
FIREBASE_PROJECT_ID=${FIREBASE_PROJECT}
FIREBASE_STORAGE_BUCKET=${FIREBASE_BUCKET}
AQUATRACK_DISPATCH=cloud_run
AQUATRACK_WORKER_PROJECT=${GPU_PROJECT}
AQUATRACK_WORKER_REGION=${REGION}
AQUATRACK_WORKER_JOB=${JOB}
AQUATRACK_DISPATCH_OIDC_AUDIENCE=${API_URL%/}
AQUATRACK_DISPATCH_OIDC_EMAIL=${SCHEDULER_SA}
AQUATRACK_MAX_VIDEO_SECONDS=${MAX_VIDEO_SECONDS}
AQUATRACK_GCP_AUTH=vercel_oidc
GCP_PROJECT_NUMBER=$(project_number)
GCP_WORKLOAD_IDENTITY_POOL_ID=${POOL}
GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID=${PROVIDER}
GCP_SERVICE_ACCOUNT_EMAIL=${API_SA}
EOF
    ;;

  status)
    g run jobs describe "${JOB}" --region "${REGION}" --format="value(metadata.name,spec.template.spec.template.spec.serviceAccountName,spec.template.spec.template.spec.containers[0].image)" || true
    g run jobs executions list --job "${JOB}" --region "${REGION}" --limit 5 || true
    g scheduler jobs describe "${SWEEP}" --location "${REGION}" --format="value(state,schedule,lastAttemptTime,status.code)" || true
    ;;

  pause)   # stop asking for workers (a running execution finishes by itself)
    g scheduler jobs pause "${SWEEP}" --location "${REGION}"
    ;;
  resume)
    g scheduler jobs resume "${SWEEP}" --location "${REGION}"
    ;;

  *)
    echo "usage: bash worker/phase9c.sh check|accounts|firebase-access|secret|job|job-access|federation|scheduler|print-env|status|pause|resume"; exit 2 ;;
esac
