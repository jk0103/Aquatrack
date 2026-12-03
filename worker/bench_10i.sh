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
  logs) # EXECUTION: the worker's own log lines of one execution, with their times
    gcloud --project "${PROJECT}" logging read \
      "resource.type=\"cloud_run_job\" AND labels.\"run.googleapis.com/execution_name\"=\"$2\"" \
      --order=asc --limit=2000 --format='value(timestamp,textPayload)' >"${HOME}/exec_$2.log"
    wc -l <"${HOME}/exec_$2.log"
    grep -vE "^\S+\s*$" "${HOME}/exec_$2.log" | cut -c1-150 | head -60
    ;;
  bench-create) # a TEMPORARY job: the worker's current image, same 4 vCPU / 16 GiB, gen2,
    # no secrets and no AquaTrack settings; it only runs worker/bench_10i_boot.py
    REF="${REF:?commit of scripts/bench_threads.py}"
    image="$(gcloud --project "${PROJECT}" run jobs describe "${JOB}" --region "${REGION}" \
      --format='value(spec.template.spec.template.spec.containers[0].image)')"
    gcloud --project "${PROJECT}" run jobs create aquatrack-bench-10i --region "${REGION}" \
      --image "${image}" --cpu 4 --memory 16Gi --tasks 1 --max-retries 0 --task-timeout 1500 \
      --execution-environment gen2 \
      --service-account "aquatrack-worker@${PROJECT}.iam.gserviceaccount.com" \
      --command python \
      --args="-c,exec(__import__('urllib.request').request.urlopen('https://raw.githubusercontent.com/jk0103/Aquatrack/${REF}/worker/bench_10i_boot.py').read())" \
      --set-env-vars "BENCH_REF=${REF}" --format='value(name)'
    echo "bench job uses ${image}"
    ;;
  bench-run) # BENCH="base t2:torch=2 ..." [FRAMES=60]
    gcloud --project "${PROJECT}" run jobs execute aquatrack-bench-10i --region "${REGION}" --wait \
      --update-env-vars "^@^BENCH=${BENCH:?settings}@BENCH_FRAMES=${FRAMES:-60}${REF:+@BENCH_REF=${REF}}" \
      --format='value(metadata.name)' | tee "${HOME}/bench_exec.txt"
    ;;
  bench-logs)
    ex="${2:-$(cat "${HOME}/bench_exec.txt")}"
    gcloud --project "${PROJECT}" logging read \
      "resource.type=\"cloud_run_job\" AND labels.\"run.googleapis.com/execution_name\"=\"${ex}\"" \
      --order=asc --limit=500 --format=json >"${HOME}/bench_${ex}.json"
    python3 - "${HOME}/bench_${ex}.json" <<'EOF'
import json, sys
# Cloud Run stores a printed JSON line as jsonPayload, anything else as textPayload
entries = json.load(open(sys.argv[1]))
lines = [json.dumps(e["jsonPayload"]) if "jsonPayload" in e else e.get("textPayload", "") for e in entries]
for line in lines:
    line = line.strip()
    if not line.startswith("{"):
        if line.startswith(("bench", "Traceback", "Error")) or "rror" in line[:40]:
            print(line[:160])
        continue
    d = json.loads(line)
    if "error" in d:
        print(d["label"], "ERROR", d["error"][-300:]); continue
    m = d["machine"]
    v = {k: (round(x, 6) if isinstance(x, float) else x) for k, x in d.get("vs_base", {}).items()}
    print(f"{d['label']:5} torch={d['torch_threads']}(ul {d['ultralytics_set']}) ort={d['ort_threads']} "
          f"thr={d['os_threads']} load={d['load_s']} dec={d['decode_s']} warm={d['warm_s']} "
          f"wall={d['wall_s']} pf={d['per_frame_s']} det={d['detect_per_frame_s']} "
          f"pose={d['pose_per_frame_s']} busy={d['cpu_busy']} mb={d['peak_mb']} p={d['process_s']}")
    if d["label"] == "base":
        print("   machine", m)
    if v:
        print("   vs base", v)
EOF
    ;;
  bench-delete)
    gcloud --project "${PROJECT}" run jobs delete aquatrack-bench-10i --region "${REGION}" --quiet
    ;;
  *) echo "usage: $0 job|logs EXECUTION|bench-create|bench-run|bench-logs|bench-delete"; exit 2 ;;
esac
