"""The worker image's build order (post-10G): the pose-model export stage copies only the files
its two scripts import, and the worker stage installs the locked dependencies before the
application's source, so that a cached build can reuse the heavy layers. Checked without
Docker: the export stage's own COPY lines are replayed into a temporary folder and both scripts
are imported from there."""

import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DOCKERFILE = (ROOT / "worker" / "Dockerfile").read_text()


def stage(name: str) -> str:
    parts = re.split(r"^FROM .*$", DOCKERFILE, flags=re.M)
    heads = re.findall(r"^FROM .* AS (\w+)$", DOCKERFILE, flags=re.M)
    return parts[1 + heads.index(name)]


def test_the_export_stage_copies_exactly_what_its_scripts_import(tmp_path):
    for line in re.findall(r"^COPY (.+)$", stage("export"), flags=re.M):
        *sources, dest = line.split()
        target = tmp_path / dest.lstrip("./")
        target.mkdir(parents=True, exist_ok=True)
        for src in sources:
            shutil.copy(ROOT / src, target / Path(src).name)
    code = (
        "import importlib.util, sys\n"
        "for n in ('fetch_models', 'export_rtmw_onnx'):\n"
        f"    s = importlib.util.spec_from_file_location(n, r'{tmp_path}/scripts/' + n + '.py')\n"
        "    m = importlib.util.module_from_spec(s); s.loader.exec_module(m)\n"
        "import aquatrack.analysis.pose.manifest as mf\n"
        f"assert mf.__file__.startswith(r'{tmp_path}'), mf.__file__\n"
    )
    done = subprocess.run(
        [sys.executable, "-I", "-c", f"import sys; sys.path.insert(0, r'{tmp_path}/src')\n" + code],
        capture_output=True,
        text=True,
        cwd=tmp_path,
    )
    assert done.returncode == 0, done.stderr[-2000:]


def test_the_worker_stage_installs_dependencies_before_the_source():
    worker = stage("worker")
    sync = worker.index("uv sync --locked")
    assert "--no-install-project" in worker[sync : worker.index("\n", sync)]
    src = worker.index("COPY --chown=worker src ./src")
    assert sync < src < worker.index("uv pip install --no-deps -e .")
    assert worker.index("COPY --chown=worker pyproject.toml uv.lock") < sync
