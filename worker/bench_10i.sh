#!/usr/bin/env bash
# Phase 10I, run in Cloud Shell (the Mac has no gcloud): read the CPU worker job's settings.
# Nothing here changes the job, runs an analysis or calls a model.
#
#   bash bench_10i.sh job     # command, resources, task settings, env var NAMES (no values)
set -euo pipefail
PROJECT=aquatrack-9b-test-516210
REGION=us-central1
JOB=aquatrack-worker-cpu

case "${1:-}" in
  job)
    gcloud --project "${PROJECT}" run jobs describe "${JOB}" --region "${REGION}" --format=json >"${HOME}/job.json"
    python3 - "${HOME}/job.json" <<'EOF'
import json, sys
j = json.load(open(sys.argv[1]))
t = j["spec"]["template"]
s = t["spec"]["template"]["spec"]
c = s["containers"][0]
print("image", c.get("image"))
print("command", c.get("command"), "args", c.get("args"))
print("resources", c.get("resources"))
print("tasks", t["spec"].get("taskCount"), "parallelism", t["spec"].get("parallelism"))
print("timeout", s.get("timeoutSeconds"), "retries", s.get("maxRetries"), "sa", s.get("serviceAccountName"))
print("annotations", {k: v for k, v in t["metadata"].get("annotations", {}).items() if "secret" not in k})
print("env names", sorted(e["name"] for e in c.get("env", [])))
print("env with plain values that set threads or devices:",
      {e["name"]: e.get("value") for e in c.get("env", [])
       if any(w in e["name"] for w in ("THREAD", "DEVICE", "OMP", "MKL", "STEP"))})
EOF
    ;;
  *) echo "usage: $0 job"; exit 2 ;;
esac
