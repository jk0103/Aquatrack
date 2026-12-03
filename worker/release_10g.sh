#!/usr/bin/env bash
# Phase 10G release steps, run in Cloud Shell (the Mac has no gcloud). One step per call,
# each printing a few lines; everything is also appended to ~/r10g.log.
#
#   bash release_10g.sh check    # what runs now: the job's image, the live Firestore rules
#   bash release_10g.sh build    # clone the pushed branch, one Cloud Build (async)
#   bash release_10g.sh status   # the build's state, times and image digest
#   bash release_10g.sh job      # point aquatrack-worker-cpu at the new digest (SUCCESS only)
#   ROLLBACK=sha256:… bash release_10g.sh rollback   # back to an earlier digest
#   bash release_10g.sh rules    # publish firebase/firestore.rules to aquaproject-ac6ab
#   bash release_10g.sh runs     # the job's latest executions
#
# Nothing here runs an analysis, calls a model or reads stored user data.
set -euo pipefail
PROJECT=aquatrack-9b-test-516210
FIREBASE=aquaproject-ac6ab
REGION=us-central1
JOB=aquatrack-worker-cpu
BRANCH=feature/aquatrack-production
EXPECT="${EXPECT:-}"
TAG="${TAG:-cpu-10g}"
# The layer cache (worker/cloudbuild.yaml). CACHE= (empty) builds without it, as before.
CACHE="${CACHE-us-central1-docker.pkg.dev/${PROJECT}/aquatrack-test/worker-cache:cpu}"
IMAGE="us-central1-docker.pkg.dev/${PROJECT}/aquatrack-test/worker:${TAG}"
DIR="${HOME}/aq10g"
LOG="${HOME}/r10g.log"
g() { gcloud --project "${PROJECT}" --quiet "$@"; }
say() { echo "$*" | tee -a "${LOG}"; }

rules_api() { # method path [body-file]
  local token
  token="$(gcloud auth print-access-token)"
  curl -sS -X "$1" "https://firebaserules.googleapis.com/v1/projects/${FIREBASE}$2" \
    -H "Authorization: Bearer ${token}" -H "x-goog-user-project: ${FIREBASE}" \
    -H "Content-Type: application/json" ${3:+--data-binary "@$3"}
}

live_rules() { # the source of the ruleset released for Firestore
  local name
  name="$(rules_api GET /releases/cloud.firestore | python3 -c 'import json,sys; print(json.load(sys.stdin)["rulesetName"])')"
  echo "${name}" 1>&2
  curl -sS "https://firebaserules.googleapis.com/v1/${name}" \
    -H "Authorization: Bearer $(gcloud auth print-access-token)" -H "x-goog-user-project: ${FIREBASE}" |
    python3 -c 'import json,sys; print(json.load(sys.stdin)["source"]["files"][0]["content"], end="")'
}

job_image() {
  g run jobs describe "${JOB}" --region "${REGION}" --format='value(spec.template.spec.template.spec.containers[0].image)'
}

# The digest a build pushed, from its step output ("digest=sha256:…", base64 in the API).
# Builds before Phase 10H pushed through `images:`; their digest is in results.images.
built_digest() { # build-id
  local out d
  out="$(g builds describe "$1" --format='value(results.buildStepOutputs[0])')"
  d="$(printf '%s' "${out}" | base64 -d 2>/dev/null | sed -n 's/^digest=\(sha256:[0-9a-f]\{64\}\)$/\1/p')"
  [ -n "${d}" ] || d="$(g builds describe "$1" --format='value(results.images[0].digest)')"
  case "${d}" in sha256:*) echo "${d}" ;; *) return 1 ;; esac
}

clone() {
  rm -rf "${DIR}"
  git clone -q --depth 5 -b "${BRANCH}" https://github.com/jk0103/Aquatrack.git "${DIR}"
  say "source $(git -C "${DIR}" rev-parse --short HEAD) $(git -C "${DIR}" log -1 --format=%s | cut -c1-60)"
}

case "${1:-}" in
  check)
    say "job image: $(g run jobs describe "${JOB}" --region "${REGION}" --format='value(spec.template.spec.template.spec.containers[0].image)')"
    [ -d "${DIR}" ] || clone
    live_rules 2>"${HOME}/rules_name.txt" | tee "${HOME}/rules_live.txt" |
      diff -q - <(git -C "${DIR}" show e988f31:firebase/firestore.rules) >/dev/null &&
      say "live rules ($(cat "${HOME}/rules_name.txt")) = repo rules at e988f31 (before 10G)" ||
      say "live rules ($(cat "${HOME}/rules_name.txt")) DIFFER from repo rules at e988f31"
    ;;
  build)
    clone
    [ -z "${EXPECT}" ] || [ "$(git -C "${DIR}" rev-parse --short HEAD)" = "${EXPECT}" ] || { say "HEAD is not ${EXPECT}"; exit 2; }
    cd "${DIR}"
    say "build start $(date -u +%T)"
    id="$(g builds submit --config worker/cloudbuild.yaml --async --format='value(id)' \
      --substitutions="_IMAGE=${IMAGE},_ACCEPT=yes,_RUNTIME=cpu,_CACHE=${CACHE}" . 2>/dev/null | tail -1)"
    echo "${id}" | tee "${HOME}/build_id.txt"
    say "build id ${id}"
    ;;
  status)
    id="$(cat "${HOME}/build_id.txt")"
    g builds describe "${id}" --format='value(status,startTime,finishTime)' | tee -a "${LOG}"
    say "digest: $(built_digest "${id}" || echo none)"
    ;;
  job)
    # Only a build that succeeded, only the digest that build wrote after its own push and
    # registry check (worker/cloudbuild.yaml), and only when the registry still has it.
    id="$(cat "${HOME}/build_id.txt")"
    state="$(g builds describe "${id}" --format='value(status)')"
    [ "${state}" = "SUCCESS" ] || { say "build ${id} is ${state:-unknown}: job not changed"; exit 2; }
    digest="$(built_digest "${id}")" || { say "build ${id} reported no digest: job not changed"; exit 2; }
    repo="us-central1-docker.pkg.dev/${PROJECT}/aquatrack-test/worker"
    g artifacts docker images describe "${repo}@${digest}" --format='value(image_summary.digest)' >/dev/null ||
      { say "${digest} is not in the registry: job not changed"; exit 2; }
    say "job image before (rollback): $(job_image)"
    g run jobs update "${JOB}" --region "${REGION}" --image "${repo}@${digest}" --format='value(name)' >/dev/null
    say "job image now: $(job_image)"
    ;;
  rules)
    # always the pushed branch as it is now: an earlier build's clone may be older (10J found
    # this: a reused clone republished the previous rules)
    clone
    live_rules 2>/dev/null >"${HOME}/rules_before_10g.txt"
    python3 - "${DIR}/firebase/firestore.rules" >"${HOME}/ruleset.json" <<'EOF'
import json, sys
print(json.dumps({"source": {"files": [{"name": "firestore.rules", "content": open(sys.argv[1]).read()}]}}))
EOF
    name="$(rules_api POST /rulesets "${HOME}/ruleset.json" | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d.get("name") or d)')"
    case "${name}" in projects/*) ;; *) say "ruleset refused: ${name}"; exit 2 ;; esac
    printf '{"release":{"name":"projects/%s/releases/cloud.firestore","rulesetName":"%s"}}' "${FIREBASE}" "${name}" >"${HOME}/release.json"
    rules_api PATCH /releases/cloud.firestore "${HOME}/release.json" | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d.get("rulesetName"), d.get("updateTime"))' | tee -a "${LOG}"
    live_rules 2>/dev/null | diff -q - "${DIR}/firebase/firestore.rules" >/dev/null && say "rules live = $(git -C "${DIR}" rev-parse --short HEAD)" || say "rules live differ!"
    say "previous ruleset kept in ~/rules_before_10g.txt"
    ;;
  rollback)
    # Back to an earlier image by its digest (the "job image before" line of `job`), e.g.
    # ROLLBACK=sha256:008d3ad7… bash release_10g.sh rollback
    case "${ROLLBACK:-}" in sha256:*) ;; *) say "set ROLLBACK=sha256:…"; exit 2 ;; esac
    repo="us-central1-docker.pkg.dev/${PROJECT}/aquatrack-test/worker"
    g artifacts docker images describe "${repo}@${ROLLBACK}" --format='value(image_summary.digest)' >/dev/null ||
      { say "${ROLLBACK} is not in the registry: job not changed"; exit 2; }
    say "job image before: $(job_image)"
    g run jobs update "${JOB}" --region "${REGION}" --image "${repo}@${ROLLBACK}" --format='value(name)' >/dev/null
    say "job image now: $(job_image)"
    ;;
  runs)
    g run jobs executions list --job "${JOB}" --region "${REGION}" --limit 3 \
      --format='table(name,status.startTime,status.completionTime,status.succeededCount,status.failedCount)'
    ;;
  *) echo "usage: $0 check|build|status|job|rollback|rules|runs"; exit 2 ;;
esac
