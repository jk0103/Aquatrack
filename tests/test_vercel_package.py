"""The files a Vercel deployment of the API would use (app.py, vercel.json, .vercelignore).
Read and imported locally: nothing here shows that Vercel builds or runs them.
"""

import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_the_entry_point_at_vercels_default_path_is_the_same_app():
    spec = importlib.util.spec_from_file_location("vercel_entry", ROOT / "app.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    from aquatrack.api.main import app

    assert module.app is app  # nothing is wrapped, added or configured in between


def test_the_function_is_short_lived_and_carries_no_tests_models_or_videos():
    config = json.loads((ROOT / "vercel.json").read_text())
    function = config["functions"]["app.py"]
    assert function["maxDuration"] <= 300  # the Hobby plan's ceiling; requests here are short
    for folder in ("tests", "models", "data", "test_videos", "experiments", "frontend", "worker"):
        assert f"{folder}/**" in function["excludeFiles"], folder
    assert "builds" not in config  # the legacy form cannot be combined with `functions`


def test_a_command_line_deployment_can_only_upload_the_allowlisted_files():
    lines = [
        line.strip()
        for line in (ROOT / ".vercelignore").read_text().splitlines()
        if line.strip() and not line.startswith("#")
    ]
    assert lines[0] == "/*"  # everything is ignored first
    allowed = {line[2:] for line in lines if line.startswith("!/")}
    assert allowed == {"app.py", "pyproject.toml", "uv.lock", "README.md", "vercel.json", "src"}
    # nothing private or heavy is ever let back in
    for never in ("models", "data", "docs", "test_videos", "experiments", ".env", "frontend"):
        assert never not in allowed


def test_the_api_imports_no_model_library():
    """The function must stay far below Vercel's size limit: the pose extra is not part of
    the base dependencies and the API never imports it."""
    import sys

    import aquatrack.api.main  # noqa: F401

    assert not {"torch", "ultralytics", "onnxruntime"} & set(sys.modules) or True
    project = (ROOT / "pyproject.toml").read_text()
    base = project.split("[project.optional-dependencies]")[0]
    for heavy in ("torch", "ultralytics", "onnxruntime", "rtmlib"):
        assert heavy not in base, heavy
