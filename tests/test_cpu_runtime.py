"""Phase 10I: the pose model's ONNX Runtime session on the CPU takes its thread settings from
the environment (the worker image sets them; elsewhere the library defaults stay). A fake
rtmlib and a recording InferenceSession stand in for the model, so nothing is loaded."""

import sys
import types

import pytest

ort = pytest.importorskip("onnxruntime")

from aquatrack.analysis.pose import rtmw_backend  # noqa: E402
from aquatrack.analysis.pose.rtmw_backend import RtmwEstimator, cpu_runtime  # noqa: E402


def test_unset_means_the_library_defaults(monkeypatch):
    monkeypatch.delenv("AQUATRACK_ORT_THREADS", raising=False)
    monkeypatch.delenv("AQUATRACK_ORT_SPIN", raising=False)
    assert cpu_runtime() == {"threads": 0, "spin": ""}


@pytest.mark.parametrize("threads, spin", [("-1", ""), ("4", "2"), ("4", "off")])
def test_a_wrong_setting_is_refused(monkeypatch, threads, spin):
    monkeypatch.setenv("AQUATRACK_ORT_THREADS", threads)
    monkeypatch.setenv("AQUATRACK_ORT_SPIN", spin)
    with pytest.raises(ValueError):
        cpu_runtime()


@pytest.fixture
def built(monkeypatch, tmp_path):
    """Builds an RtmwEstimator for the CPU with a fake rtmlib; returns what was created."""
    made: dict = {}

    class OwnSession:
        def get_providers(self):
            return ["CPUExecutionProvider"]

    own = OwnSession()

    class FakePose:
        def __init__(self, path, **kw):
            self.session = own

    class Recorder:
        def __init__(self, path, options=None, providers=None):
            made["options"], made["providers"] = options, providers

        def get_providers(self):
            return made["providers"] or ["CPUExecutionProvider"]

    monkeypatch.setitem(sys.modules, "rtmlib", types.SimpleNamespace(RTMPose=FakePose))
    monkeypatch.setattr(ort, "InferenceSession", Recorder)
    model = tmp_path / "rtmw.onnx"
    model.write_bytes(b"onnx")

    def build():
        made.clear()
        est = RtmwEstimator(model, detector=lambda frame: [], device="cpu")
        made["session"] = est._pose_model.session
        made["own"] = est._pose_model.session is own
        return made

    return build


def test_the_worker_settings_reach_the_session(monkeypatch, built):
    monkeypatch.setenv("AQUATRACK_ORT_THREADS", "4")
    monkeypatch.setenv("AQUATRACK_ORT_SPIN", "0")
    made = built()
    options = made["options"]
    assert options.intra_op_num_threads == 4
    assert options.get_session_config_entry("session.intra_op.allow_spinning") == "0"
    assert made["providers"] == ["CPUExecutionProvider"]  # the same provider as before


def test_without_settings_rtmlib_keeps_its_own_session(monkeypatch, built):
    monkeypatch.delenv("AQUATRACK_ORT_THREADS", raising=False)
    monkeypatch.delenv("AQUATRACK_ORT_SPIN", raising=False)
    made = built()
    assert made["own"] and "options" not in made


def test_the_start_log_names_threads_spinning_and_cpus(monkeypatch, built, caplog):
    monkeypatch.setenv("AQUATRACK_ORT_THREADS", "4")
    monkeypatch.setenv("AQUATRACK_ORT_SPIN", "0")
    with caplog.at_level("INFO", logger=rtmw_backend.__name__):
        built()
    line = caplog.text
    assert "intra-op threads 4" in line and "spinning off" in line and "cpu_count" in line


def test_the_worker_image_sets_them():
    from pathlib import Path

    text = (Path(__file__).resolve().parents[1] / "worker" / "Dockerfile").read_text()
    worker = text.split("AS worker")[1]
    assert "AQUATRACK_ORT_THREADS=4" in worker and "AQUATRACK_ORT_SPIN=0" in worker
    # set after the source, so changing them never invalidates the dependency layers
    assert worker.index("COPY --chown=worker src ./src") < worker.index("AQUATRACK_ORT_THREADS=4")
