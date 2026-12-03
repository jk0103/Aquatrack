"""Phase 10I bootstrap for the temporary benchmark job (`worker/bench_10i.sh bench-create`): runs
inside the worker image on Cloud Run, with the image's own models and libraries. It fetches
`scripts/bench_threads.py` at the commit named in BENCH_REF and the public reference clip (checked
against its SHA-256), then runs `bench_threads.py compare` with the settings in BENCH (one
process per setting). Results are printed as JSON lines (Cloud Logging). No Firebase, no model
call, nothing written outside /tmp."""

import hashlib
import os
import subprocess
import sys
import urllib.request
from pathlib import Path

REF = os.environ["BENCH_REF"]
CLIP_URL = "https://upload.wikimedia.org/wikipedia/commons/9/9b/Front_Crawl_Underwater.webm"
CLIP_SHA = "ce32d556ba1399b9dd5000f9a079475ca33377a9280cf30619a566ff8e9523c3"
HEADERS = {"User-Agent": "AquaTrack-bench/1.0 (student project; thread benchmark)"}


def fetch(url: str) -> bytes:
    with urllib.request.urlopen(urllib.request.Request(url, headers=HEADERS), timeout=120) as r:
        return r.read()


work = Path("/tmp/bench")
work.mkdir(exist_ok=True)
script = work / "bench_threads.py"
script.write_bytes(
    fetch(f"https://raw.githubusercontent.com/jk0103/Aquatrack/{REF}/scripts/bench_threads.py")
)
clip = work / "clip.webm"
clip.write_bytes(fetch(CLIP_URL))
digest = hashlib.sha256(clip.read_bytes()).hexdigest()
if digest != CLIP_SHA:
    sys.exit(f"clip checksum differs: {digest}")
cmd = [sys.executable, str(script), "compare", str(clip)]
cmd += [
    "--start",
    os.environ.get("BENCH_START", "100"),
    "--frames",
    os.environ.get("BENCH_FRAMES", "60"),
]
cmd += ["--out-dir", str(work / "out"), *os.environ["BENCH"].split()]
print(f"bench ref {REF} clip ok, settings: {os.environ['BENCH']}", flush=True)
sys.exit(subprocess.run(cmd).returncode)
