"""The worker image's Cloud Build (Phase 10H), checked without Docker or gcloud: the build
pushes once, straight from BuildKit, and writes the digest it pushed as its step output only
after the build, the push and a registry check have all succeeded; the release script moves
the job only to that digest of a build whose status is SUCCESS. A fake `gcloud` stands in for
Google Cloud, so nothing here talks to a real project."""

import base64
import os
import re
import stat
import subprocess
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[1]
BUILD = yaml.safe_load((ROOT / "worker" / "cloudbuild.yaml").read_text())
SCRIPT = BUILD["steps"][0]["args"][1]
DOCKERFILE = (ROOT / "worker" / "Dockerfile").read_text()
DIGEST = "sha256:" + "ab" * 32


def substituted(cache: str) -> str:
    """The step's script as Cloud Build hands it to bash: `$$` is a literal `$`, and the
    build's own substitutions are filled in."""
    values = {
        "_CACHE": cache,
        "_IMAGE": "us-central1-docker.pkg.dev/p/aquatrack-test/worker:t",
        "_ACCEPT": "yes",
        "_RUNTIME": "cpu",
    }
    text = SCRIPT.replace("$$", "\0")
    text = re.sub(r"\$\{(_[A-Z]+)\}", lambda m: values[m.group(1)], text)
    assert "$" not in text, "a bare $ would be read by Cloud Build as a substitution"
    return text.replace("\0", "$")


def test_every_dollar_in_the_step_is_escaped_or_a_build_substitution():
    for cache in ("", "us-central1-docker.pkg.dev/p/aquatrack-test/worker-cache:cpu"):
        done = subprocess.run(
            ["bash", "-n"], input=substituted(cache), text=True, capture_output=True
        )
        assert done.returncode == 0, done.stderr


def test_the_cached_build_pushes_once_from_buildkit_and_keeps_the_layer_cache():
    cached = SCRIPT.split("else")[0]
    assert "--push" in cached and "--load" not in SCRIPT
    assert "--provenance=false" in cached and "--sbom=false" in cached  # one plain manifest
    assert "--cache-from=type=registry,ref=${_CACHE}" in cached
    assert "--cache-to=type=registry,ref=${_CACHE},mode=max,image-manifest=true" in cached
    assert "containerimage.digest" in cached and "--metadata-file=" in cached
    # no `images:` list: Cloud Build would push the tag a second time from the local daemon,
    # where a direct push leaves no image at all
    assert "images" not in BUILD
    assert BUILD["timeout"] == "2700s" and BUILD["substitutions"]["_ACCEPT"] == "no"


def test_the_digest_is_written_last_and_only_after_the_registry_agrees():
    lines = [x.strip() for x in SCRIPT.strip().splitlines()]
    assert lines[0] == "set -euo pipefail"  # any failing command ends the step: no output
    assert lines[-1].startswith("printf 'digest=%s\\n'") and "$$BUILDER_OUTPUT/output" in lines[-1]
    out = SCRIPT.index("BUILDER_OUTPUT")
    assert SCRIPT.index("imagetools inspect") < out
    assert SCRIPT.index('[ "$${remote}" = "$${digest}" ]') < out
    assert SCRIPT.index('case "$${digest}" in sha256:*)') < out
    # the plain build (no cache) pushes in the same step and is checked the same way
    plain = SCRIPT.split("else\n")[1].split("\nfi\n")[0]
    assert "docker push ${_IMAGE}" in plain and "RepoDigests" in plain


def test_no_layer_after_the_source_rewrites_the_dependencies():
    worker = DOCKERFILE.split("AS worker")[1]
    code = "\n".join(x for x in worker.splitlines() if not x.lstrip().startswith("#"))
    assert "chown -R" not in code
    user, sync = worker.index("USER worker"), worker.index("uv sync --locked")
    assert worker.index("useradd --create-home --uid 10001 worker") < user < sync
    assert (
        "COPY --chown=worker src ./src" in worker
        and "COPY --chown=worker scripts ./scripts" in worker
    )
    assert sync < worker.index("COPY --chown=worker src ./src")
    # the image still ends with the model and dependency check, as the worker user
    assert worker.rstrip().count("python -m aquatrack.worker --check") == 1
    assert worker.index("USER worker") < worker.index("python -m aquatrack.worker --check")


# ---- worker/release_10g.sh against a fake gcloud

FAKE = r"""#!/usr/bin/env bash
echo "$*" >> "$HOME/calls.txt"
case "$*" in
  *"builds describe"*"value(status)"*) echo "$FAKE_STATUS" ;;
  *"builds describe"*"value(status,startTime,finishTime)"*) echo "$FAKE_STATUS 0 1" ;;
  *"builds describe"*"buildStepOutputs"*) echo "$FAKE_OUTPUT" ;;
  *"builds describe"*"results.images"*) echo "$FAKE_IMAGES" ;;
  *"artifacts docker images describe"*) exit "${FAKE_AR_RC:-0}" ;;
  *"run jobs describe"*) cat "$HOME/job_image.txt" ;;
  *"run jobs update"*) a="$*"; a="${a##*--image }"
    echo "${a%% *}" > "$HOME/job_image.txt"; echo name ;;
  *) echo "unexpected: $*" >&2; exit 9 ;;
esac
"""
BEFORE = (
    "us-central1-docker.pkg.dev/aquatrack-9b-test-516210/aquatrack-test/worker@sha256:" + "00" * 32
)


@pytest.fixture
def cloud(tmp_path):
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    fake = bin_dir / "gcloud"
    fake.write_text(FAKE)
    fake.chmod(fake.stat().st_mode | stat.S_IEXEC)
    (tmp_path / "build_id.txt").write_text("b-1\n")
    (tmp_path / "job_image.txt").write_text(BEFORE + "\n")

    def run(step: str, **env: str):
        done = subprocess.run(
            ["bash", str(ROOT / "worker" / "release_10g.sh"), step],
            capture_output=True,
            text=True,
            env={
                "PATH": f"{bin_dir}:{os.environ['PATH']}",
                "HOME": str(tmp_path),
                "FAKE_STATUS": "SUCCESS",
                "FAKE_OUTPUT": "",
                "FAKE_IMAGES": "",
                **env,
            },
        )
        calls = (tmp_path / "calls.txt").read_text() if (tmp_path / "calls.txt").exists() else ""
        image = (tmp_path / "job_image.txt").read_text().strip()
        return done, calls, image

    return run


def out(digest: str) -> str:
    return base64.b64encode(f"digest={digest}\n".encode()).decode()


def test_a_successful_build_moves_the_job_to_the_digest_it_reported(cloud):
    done, calls, image = cloud("job", FAKE_OUTPUT=out(DIGEST))
    assert done.returncode == 0, done.stderr
    assert image.endswith(f"/aquatrack-test/worker@{DIGEST}")
    assert "artifacts docker images describe" in calls  # checked in the registry first
    assert f"job image before (rollback): {BEFORE}" in done.stdout


@pytest.mark.parametrize("status", ["FAILURE", "WORKING", "TIMEOUT", "CANCELLED", ""])
def test_a_build_that_did_not_succeed_never_touches_the_job(cloud, status):
    done, calls, image = cloud("job", FAKE_STATUS=status, FAKE_OUTPUT=out(DIGEST))
    assert done.returncode != 0 and "job not changed" in done.stdout
    assert "run jobs update" not in calls and image == BEFORE


def test_no_reported_digest_or_one_missing_from_the_registry_leaves_the_job(cloud):
    for env in ({"FAKE_OUTPUT": ""}, {"FAKE_OUTPUT": out("sha256:short")}):
        done, calls, image = cloud("job", **env)
        assert done.returncode != 0 and "run jobs update" not in calls and image == BEFORE
    done, calls, image = cloud("job", FAKE_OUTPUT=out(DIGEST), FAKE_AR_RC="1")
    assert done.returncode != 0 and "not in the registry" in done.stdout
    assert "run jobs update" not in calls and image == BEFORE


def test_a_build_from_before_10h_still_gives_its_digest(cloud):
    done, _, image = cloud("job", FAKE_IMAGES=DIGEST)  # pushed by `images:`, no step output
    assert done.returncode == 0 and image.endswith(f"@{DIGEST}")


def test_rollback_goes_back_to_a_named_digest_in_the_registry_only(cloud):
    done, calls, image = cloud("rollback")
    assert done.returncode != 0 and "run jobs update" not in calls
    done, calls, image = cloud("rollback", ROLLBACK=DIGEST, FAKE_AR_RC="1")
    assert done.returncode != 0 and "run jobs update" not in calls and image == BEFORE
    done, _, image = cloud("rollback", ROLLBACK=DIGEST)
    assert done.returncode == 0 and image.endswith(f"@{DIGEST}")


# ---- the step script itself, run against a fake docker that answers as the real one did

FAKE_DOCKER = r"""#!/usr/bin/env bash
echo "docker $*" >> "$CALLS"
case "$*" in
  "buildx create"*) echo aqcache ;;
  "buildx build"*)
    for a in "$@"; do case "$a" in --metadata-file=*) f="${a#--metadata-file=}" ;; esac; done
    printf '{\n  "buildx.build.ref": "aqcache/x",\n' > "$f"
    printf '  "containerimage.digest": "%s"\n}\n' "$BUILT" >> "$f" ;;
  "build "*) ;;
  "push "*) ;;
  "inspect "*) echo "us-central1-docker.pkg.dev/p/aquatrack-test/worker@$BUILT" ;;
  # what `docker buildx imagetools inspect` printed in build 20841bb3 (2026-12-02), with or
  # without --format: the plain listing of a single image manifest
  "buildx imagetools inspect"*)
    printf 'Name:      %s\n' "${@: -1}"
    printf 'MediaType: application/vnd.oci.image.manifest.v1+json\n'
    printf 'Digest:    %s\n' "$REMOTE" ;;
  *) echo "unexpected docker $*" >&2; exit 9 ;;
esac
"""


@pytest.mark.parametrize(
    "cache", ["", "us-central1-docker.pkg.dev/p/aquatrack-test/worker-cache:cpu"]
)
@pytest.mark.parametrize("same", [True, False])
def test_the_step_reports_the_digest_only_when_the_registry_agrees(tmp_path, cache, same):
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    fake = bin_dir / "docker"
    fake.write_text(FAKE_DOCKER)
    fake.chmod(fake.stat().st_mode | stat.S_IEXEC)
    out = tmp_path / "out"
    out.mkdir()
    script = substituted(cache).replace("/workspace/", f"{tmp_path}/")
    done = subprocess.run(
        ["bash", "-c", script],
        capture_output=True,
        text=True,
        env={
            "PATH": f"{bin_dir}:{os.environ['PATH']}",
            "BUILDER_OUTPUT": str(out),
            "CALLS": str(tmp_path / "calls.txt"),
            "BUILT": DIGEST,
            "REMOTE": DIGEST if same else "sha256:" + "cd" * 32,
        },
    )
    calls = (tmp_path / "calls.txt").read_text()
    if same:
        assert done.returncode == 0, done.stdout + done.stderr
        assert (out / "output").read_text() == f"digest={DIGEST}\n"
    else:
        assert done.returncode != 0 and not (out / "output").exists()
    assert ("--push" in calls) == bool(cache) and "--load" not in calls
    assert ("docker push" in calls) == (not cache)  # one upload either way
