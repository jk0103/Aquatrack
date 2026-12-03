"""Versioned data contracts shared by pose inference, processing, the API and the web app.

Flow: RawPose (model output, never edited) -> ProcessedPose (cleaned, every point labelled
observed / interpolated / rejected / missing) -> AnalysisResult (what the app stores and
shows). Raw and processed data are separate objects and separate files.

Array-carrying contracts (RawPose, ProcessedPose) are saved as .npz with a JSON `meta`
entry; everything else is plain JSON. Bump `SCHEMA_VERSION` on any breaking change.
"""

import json
import os
from datetime import UTC, datetime
from enum import IntEnum, StrEnum
from pathlib import Path
from typing import Literal

import numpy as np
from pydantic import BaseModel, ConfigDict, Field, model_validator

SCHEMA_VERSION = "1.0"  # pose files (RawPose, ProcessedPose)
# Analysis results. 1.1 adds `metrics` and `coverage` and more detail on stroke cycles; it
# only adds fields, so 1.0 results stay readable and are never rewritten. 1.2 adds the five
# exclusive arm classes (`ArmObservation.*_pct`), `coverage.view` and `Metric.excluded_cycles`.
# 1.3 adds the four technique domains. 1.4 adds `surface_reference` (experimental).
ANALYSIS_SCHEMA_VERSION = "1.4"
NUM_KEYPOINTS = 133
# RawPose files written by the student's CLI before this schema existed.
LEGACY_SCHEMA_VERSION = "0"


def _now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


# ---------- model configuration ----------


class ModelConfig(BaseModel):
    """Which models run and how. Recorded with every raw pose and analysis result.

    The defaults are the engineering baseline chosen from the detector / RTMW comparison
    (underwater side-view footage). They are a practical baseline, not proof of accuracy
    on every kind of video, and every field can be overridden.
    """

    model_config = ConfigDict(frozen=True, protected_namespaces=())

    detector_weights: str = "yolo11m.pt"
    detector_imgsz: int = Field(640, ge=32)
    detector_confidence: float = Field(0.15, ge=0, le=1)
    target_selection: Literal["tracking", "largest"] = "tracking"
    max_box_carry_s: float = Field(0.5, ge=0)
    pose_model: str = "rtmw-x"
    pose_weights: str = "rtmw_x_stock.onnx"
    pose_input_width: int = 288
    pose_input_height: int = 384
    frame_step: int = Field(1, ge=1)

    @classmethod
    def from_env(cls) -> "ModelConfig":
        """Defaults, overridden by AQUATRACK_* environment variables when set."""
        names = {
            "detector_weights": "AQUATRACK_DETECTOR_WEIGHTS",
            "detector_imgsz": "AQUATRACK_DETECTOR_IMGSZ",
            "detector_confidence": "AQUATRACK_DETECTOR_CONFIDENCE",
            "target_selection": "AQUATRACK_TARGET_SELECTION",
            "pose_weights": "AQUATRACK_POSE_WEIGHTS",
            "frame_step": "AQUATRACK_FRAME_STEP",
        }
        values = {field: os.environ[env] for field, env in names.items() if os.environ.get(env)}
        return cls(**values)


class ModelInfo(BaseModel):
    """One model as it actually ran: file name and, when known, a content hash."""

    name: str
    version: str = ""
    sha256: str | None = None


class VideoIdentity(BaseModel):
    """What ties pose data to one exact video file."""

    sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    frame_count: int = Field(ge=0)  # frames actually decoded, not the container's estimate
    fps: float = Field(gt=0)
    width: int = Field(gt=0)
    height: int = Field(gt=0)

    @property
    def duration_s(self) -> float:
        return self.frame_count / self.fps


class Provenance(BaseModel):
    """Where a pose file came from."""

    source: Literal["precomputed", "local", "remote", "legacy"]
    produced_by: str = ""  # e.g. "colab", "aquatrack cli"
    created_at: str = Field(default_factory=_now)
    notes: str = ""


# ---------- raw pose ----------


class BoxSource(IntEnum):
    NONE = 0  # no box this frame
    DETECTED = 1  # from the detector
    CARRIED = 2  # detector missed; last box carried forward


class Selection(IntEnum):
    """How the target swimmer's box was chosen among the detected people."""

    NONE = 0
    FIRST = 1  # first box of a track: largest area x confidence
    OVERLAP = 2  # overlapped the previous box
    NEAREST = 3  # no overlap; nearest to the previous box
    LARGEST = 4  # largest box (the pre-tracking rule)
    CARRIED = 5
    UNKNOWN = 6  # legacy files


class RawPoseMeta(BaseModel):
    model_config = ConfigDict(protected_namespaces=())

    schema_version: str = SCHEMA_VERSION
    video: VideoIdentity | None = None  # None only for legacy files
    video_id: str | None = None
    fps: float = Field(gt=0)  # rate of the analysed frames (video fps / frame_step)
    width: int = Field(gt=0)
    height: int = Field(gt=0)
    config: ModelConfig | None = None
    detector: ModelInfo | None = None
    pose: ModelInfo
    provenance: Provenance


class RawPose(BaseModel):
    """Unedited model output for one video.

    keypoints: (frames, 133, 3) x and y normalized to the frame, and the model's raw score.
    Frames with no swimmer box are NaN. boxes: (frames, 4) x1, y1, x2, y2 in pixels, NaN
    when there is none (or the file is legacy and never recorded them).
    """

    model_config = ConfigDict(arbitrary_types_allowed=True)

    meta: RawPoseMeta
    frame_indices: np.ndarray  # (frames,) source video frame numbers
    timestamps_s: np.ndarray  # (frames,)
    keypoints: np.ndarray
    boxes: np.ndarray
    box_confidence: np.ndarray  # (frames,) detector score, NaN when carried or unknown
    box_source: np.ndarray  # (frames,) BoxSource
    selection: np.ndarray  # (frames,) Selection
    candidates: np.ndarray  # (frames,) person boxes the detector returned; -1 unknown

    @model_validator(mode="after")
    def _check_shapes(self) -> "RawPose":
        n = len(self.frame_indices)
        if self.keypoints.shape != (n, NUM_KEYPOINTS, 3):
            raise ValueError(f"keypoints must be ({n}, {NUM_KEYPOINTS}, 3)")
        if self.boxes.shape != (n, 4):
            raise ValueError(f"boxes must be ({n}, 4)")
        for name in ("timestamps_s", "box_confidence", "box_source", "selection", "candidates"):
            if getattr(self, name).shape != (n,):
                raise ValueError(f"{name} must have one value per frame ({n})")
        if n > 1 and not (np.diff(self.frame_indices) > 0).all():
            raise ValueError("frame_indices must increase")
        return self

    def __len__(self) -> int:
        return len(self.frame_indices)

    @property
    def has_boxes(self) -> bool:
        return bool(np.isfinite(self.boxes).any())

    def save(self, path: str | Path) -> Path:
        path = Path(path)
        np.savez_compressed(
            path,
            meta=self.meta.model_dump_json(),
            frame_indices=self.frame_indices.astype(np.int64),
            timestamps_s=self.timestamps_s.astype(np.float64),
            keypoints=self.keypoints.astype(np.float32),
            boxes=self.boxes.astype(np.float32),
            box_confidence=self.box_confidence.astype(np.float32),
            box_source=self.box_source.astype(np.uint8),
            selection=self.selection.astype(np.uint8),
            candidates=self.candidates.astype(np.int16),
        )
        return path

    @classmethod
    def load(cls, path: str | Path) -> "RawPose":
        """Read a RawPose .npz, or a legacy `.wholebody.npz` from the student's CLI.

        Raises ValueError for anything else: wrong arrays, unknown schema, corrupt file.
        """
        try:
            with np.load(path, allow_pickle=False) as data:
                files = set(data.files)
                if "meta" in files:
                    meta = RawPoseMeta.model_validate_json(str(data["meta"]))
                    # "0" is a legacy file that was re-saved in this format.
                    known = (SCHEMA_VERSION.split(".")[0], LEGACY_SCHEMA_VERSION)
                    if meta.schema_version.split(".")[0] not in known:
                        raise ValueError(
                            f"unsupported RawPose schema {meta.schema_version!r} "
                            f"(this build reads {SCHEMA_VERSION})"
                        )
                    return cls(
                        meta=meta,
                        frame_indices=data["frame_indices"],
                        timestamps_s=data["timestamps_s"],
                        keypoints=data["keypoints"].astype(np.float64),
                        boxes=data["boxes"].astype(np.float64),
                        box_confidence=data["box_confidence"].astype(np.float64),
                        box_source=data["box_source"],
                        selection=data["selection"],
                        candidates=data["candidates"],
                    )
                if {"keypoints", "fps", "frame_indices", "width", "height"} <= files:
                    return cls._from_legacy(data)
        except ValueError:
            raise
        except Exception as e:  # zipfile.BadZipFile, KeyError, OSError, pydantic errors
            raise ValueError(f"not a readable pose file: {e}") from e
        raise ValueError("not a pose file: expected RawPose or legacy wholebody arrays")

    @classmethod
    def _from_legacy(cls, data) -> "RawPose":
        keypoints = data["keypoints"].astype(np.float64)
        n = len(keypoints)
        fps = float(data["fps"])
        frame_indices = data["frame_indices"]
        step = int(frame_indices[1] - frame_indices[0]) if n > 1 else 1
        return cls(
            meta=RawPoseMeta(
                schema_version=LEGACY_SCHEMA_VERSION,
                fps=fps,
                width=int(data["width"]),
                height=int(data["height"]),
                pose=ModelInfo(name=str(data["model"]) if "model" in data.files else "unknown"),
                provenance=Provenance(
                    source="legacy",
                    produced_by="aquatrack cli (.wholebody.npz)",
                    notes="No boxes, detector or video hash were recorded.",
                ),
            ),
            frame_indices=frame_indices,
            timestamps_s=frame_indices / (fps * step),
            keypoints=keypoints,
            boxes=np.full((n, 4), np.nan),
            box_confidence=np.full(n, np.nan),
            box_source=np.zeros(n, np.uint8),
            selection=np.full(n, int(Selection.UNKNOWN), np.uint8),
            candidates=np.full(n, -1, np.int16),
        )


# ---------- processed pose ----------


class JointState(IntEnum):
    MISSING = 0  # the model gave nothing here (no swimmer box, or never filled)
    OBSERVED = 1  # the model's point, kept (possibly smoothed or left/right swapped back)
    INTERPOLATED = 2  # estimated across a short gap; low confidence
    REJECTED = 3  # the model gave a point but processing threw it out


class RejectReason(IntEnum):
    """Bit flags. The first six match `cleanup.Fix`; the rest are added by processing."""

    LOW_SCORE = 1
    BAD_FRAME = 2
    IMPOSSIBLE = 4
    SPIKE = 8
    SWAPPED = 16  # not a rejection: left/right swapped back, kept for provenance
    FILLED = 32  # not a rejection: see JointState.INTERPOLATED
    OTHER_SWIMMER = 64  # frame belongs to a different person than the target swimmer


class Segment(BaseModel):
    """A run of frames that follows one person. Indices are into the analysed frames."""

    start: int
    end: int  # inclusive
    accepted: bool  # False: judged to be someone other than the target swimmer


class ProcessedPoseMeta(BaseModel):
    schema_version: str = SCHEMA_VERSION
    video_sha256: str | None = None
    raw_schema_version: str
    fps: float
    width: int
    height: int
    flipped: bool  # x mirrored so the swimmer's head points right
    segments: list[Segment] = []
    processing: dict[str, float | str] = {}  # thresholds used (see docs/POSE_PROCESSING.md)


class ProcessedPose(BaseModel):
    """Cleaned pose with per-point provenance. Coordinates are pixels in the oriented frame
    (mirrored when `meta.flipped`), NaN where state is MISSING or REJECTED."""

    model_config = ConfigDict(arbitrary_types_allowed=True)

    meta: ProcessedPoseMeta
    frame_indices: np.ndarray
    timestamps_s: np.ndarray
    xy: np.ndarray  # (frames, 133, 2)
    confidence: np.ndarray  # (frames, 133), 0-1
    state: np.ndarray  # (frames, 133) JointState
    reasons: np.ndarray  # (frames, 133) RejectReason bit flags
    trunk: np.ndarray  # (frames,) shoulder-to-hip length in pixels

    @model_validator(mode="after")
    def _check(self) -> "ProcessedPose":
        n = len(self.frame_indices)
        if self.xy.shape != (n, NUM_KEYPOINTS, 2):
            raise ValueError("xy has the wrong shape")
        for name in ("confidence", "state", "reasons"):
            if getattr(self, name).shape != (n, NUM_KEYPOINTS):
                raise ValueError(f"{name} has the wrong shape")
        usable = np.isin(self.state, (JointState.OBSERVED, JointState.INTERPOLATED))
        if np.isnan(self.xy[..., 0])[usable].any() or np.isfinite(self.xy[..., 0])[~usable].any():
            raise ValueError("coordinates and joint states disagree")
        return self

    def __len__(self) -> int:
        return len(self.frame_indices)

    def save(self, path: str | Path) -> Path:
        path = Path(path)
        np.savez_compressed(
            path,
            meta=self.meta.model_dump_json(),
            frame_indices=self.frame_indices.astype(np.int64),
            timestamps_s=self.timestamps_s.astype(np.float64),
            xy=self.xy.astype(np.float32),
            confidence=self.confidence.astype(np.float32),
            state=self.state.astype(np.uint8),
            reasons=self.reasons.astype(np.uint16),
            trunk=self.trunk.astype(np.float32),
        )
        return path

    @classmethod
    def load(cls, path: str | Path) -> "ProcessedPose":
        with np.load(path, allow_pickle=False) as data:
            return cls(
                meta=ProcessedPoseMeta.model_validate_json(str(data["meta"])),
                frame_indices=data["frame_indices"],
                timestamps_s=data["timestamps_s"],
                xy=data["xy"].astype(np.float64),
                confidence=data["confidence"].astype(np.float64),
                state=data["state"],
                reasons=data["reasons"],
                trunk=data["trunk"].astype(np.float64),
            )


# ---------- quality ----------


class QualityGrade(StrEnum):
    GOOD = "good"
    LIMITED = "limited"
    INSUFFICIENT = "insufficient"


class Unavailable(BaseModel):
    key: str
    label: str
    reason: str


class TrackingQuality(BaseModel):
    """How reliably one swimmer's box was followed."""

    recorded: bool  # False for legacy pose files without boxes
    detected_pct: float | None = None
    carried_pct: float | None = None
    no_box_pct: float | None = None
    multiple_people_pct: float | None = None  # frames where the detector saw 2+ people
    identity_breaks: int = 0  # places where the box jumped to a different person
    other_swimmer_pct: float = 0.0  # frames rejected as not the target swimmer
    # Frames where the swimmer's box reaches the left or right edge of the picture: part of
    # the body is outside it. None on results from before engine 0.2.0.
    cut_off_pct: float | None = None
    # The box moved between people while the detector saw more than one: it is not certain
    # that everything followed was the same swimmer. None before engine 0.2.0.
    subject_uncertain: bool | None = None
    # Engine 0.3.0. The same facts for the part of the clip that is analysed: the swim
    # window (the longest stretch in which the detector has the target swimmer in the
    # picture, `quality.swim_window`) and the frames from the first to the last cycle found.
    # A person change far from the swim (a camera starting above water, people on the deck)
    # says nothing about the cycles that were measured.
    swim_valid_pose_pct: float | None = None  # valid pose, of the swim window's frames
    swim_cut_off_pct: float | None = None
    swim_other_swimmer_pct: float | None = None
    # Places where the box moved to another run of frames: in the whole clip
    # (`identity_breaks`), inside the swim window or within one bridged gap of its ends,
    # and inside the stroke cycles. Only the last one holds the measurements back.
    person_changes_near_swim: int | None = None
    person_changes_in_cycles: int | None = None


class QualityReport(BaseModel):
    """How much of the clip could be trusted. Percentages are 0-100.

    Joint percentages are over the 12 limb joints (shoulders, elbows, wrists, hips, knees,
    ankles) of the analysed frames.
    """

    total_frames: int  # frames in the video
    analyzed_frames: int  # frames the pose model was run on
    frames_with_swimmer: int
    valid_pose_frames: int
    valid_pose_pct: float
    # 0.3.0: the same over the swim window only; what the tracking grade is judged on.
    swim_valid_pose_pct: float | None = None
    observed_pct: float
    interpolated_pct: float
    rejected_pct: float
    missing_pct: float
    per_joint_coverage: dict[str, float]  # usable (observed or interpolated) % per body joint
    body_part_coverage: dict[str, float]  # head, trunk, arms, legs, hands, feet
    longest_missing_s: float  # longest run without a valid pose
    tracking: TrackingQuality
    reliable_stroke_cycles: int
    grade: QualityGrade
    grade_reasons: list[str]  # which criteria decided the grade
    filming_limitations: list[str]  # known limits of this view / stroke; never affect the grade
    unavailable: list[Unavailable] = []


# ---------- analysis result ----------


class Measurement(BaseModel):
    key: str
    label: str
    value: float
    unit: str
    confidence: float | None = None  # 0-1
    basis: str = ""  # what it was computed from, e.g. "7 trusted cycles of the right arm"


class StrokeCycleOut(BaseModel):
    arm: Literal["left", "right"]
    start_s: float
    end_s: float
    duration_s: float
    trusted: bool
    reason: str = ""
    section: str = ""
    # 1.1: why an untrusted cycle is unclear: "merged" (looks like two cycles, a pull was not
    # seen), "fragment" (too short to be a cycle), "hidden" (arm not seen well enough).
    kind: str = ""
    # 1.2 (2026-11-27): the event the cycle is timed from, "upper_arm" or "wrist" ("" in
    # older results, which were always timed from the wrist).
    timed_from: str = ""


class PartialCycleOut(BaseModel):
    """Arm movement at the edge of the clip that is not a whole cycle. Never counted."""

    arm: Literal["left", "right"]
    start_s: float
    end_s: float


class SectionOut(BaseModel):
    name: str
    start_s: float
    end_s: float


class StrokeSummary(BaseModel):
    measurable: bool
    reason: str = ""  # why not, when measurable is False
    # Trusted arm cycles seen in the clip (one cycle = one full turn of one arm).
    cycle_count: dict[str, int] = {}
    # Left + right arm cycles, only when every cycle in the clip was followed; else None.
    stroke_count: int | None = None
    cycles_per_min: dict[str, float | None] = {}
    cycles: list[StrokeCycleOut] = []
    # 1.1
    partial: list[PartialCycleOut] = []
    counted_arm: str | None = None  # the arm the count and timing come from
    # Whole cycles of `counted_arm` between its first and last mid-pull, only when none of
    # them is unclear; else None. One cycle is two arm strokes (one per arm).
    counted_cycles: int | None = None


class Timing(BaseModel):
    clip_duration_s: float
    swim_start_s: float | None = None  # main stretch where the swimmer is tracked
    swim_end_s: float | None = None
    sections: list[SectionOut] = []
    median_cycle_s: float | None = None


class SessionInfo(BaseModel):
    """What the swimmer said about the clip (from the upload form)."""

    stroke: str = ""
    camera: str = ""
    distance: str = ""
    pool_length: str = ""
    # What kind of swim it was (Phase 10F, optional): "sprint", "endurance", "technique" or ""
    # when the swimmer did not say (every earlier record). Only used to keep different kinds
    # of swim off one progress line; never read as a measurement or a judgement.
    swim_type: str = ""


class ArtifactRef(BaseModel):
    kind: Literal["raw_pose", "processed_pose"]
    storage_path: str
    bytes: int | None = None


class MetricStatus(StrEnum):
    RELIABLE = "reliable"  # met every criterion set for this metric
    LIMITED = "limited"  # measured, but on thin or indirect evidence: read with the reason
    UNAVAILABLE = "unavailable"  # not shown as a number


class MetricKind(StrEnum):
    TEMPORAL = "temporal"  # timing and rhythm
    GEOMETRIC = "geometric"  # positions and angles in the picture, in body units
    PROXY = "proxy"  # a 2D stand-in for something that is really three-dimensional


class MetricSample(BaseModel):
    """One value behind a metric, usually one stroke cycle, with where to look in the video."""

    t_s: float  # a moment that shows it
    value: float
    start_s: float | None = None
    end_s: float | None = None
    label: str = ""


class Metric(BaseModel):
    """One biomechanics measurement with its own evidence and reliability.

    Definitions, criteria and limits per key: docs/BIOMECHANICS_METRICS.md.
    """

    key: str
    label: str
    group: Literal["timing", "body", "arm", "consistency"]
    kind: MetricKind
    unit: str
    description: str  # what the number means, in one sentence
    status: MetricStatus
    value: float | None = None  # median over the samples; None when unavailable
    low: float | None = None  # 25th and 75th percentile over the samples
    high: float | None = None
    n_cycles: int = 0
    excluded_cycles: int = 0  # 1.2: reliable cycles left out because of the camera view
    coverage_pct: float | None = None  # frames of those cycles where the needed joints were usable
    side: str | None = None  # the arm it was read from, for arm metrics
    samples: list[MetricSample] = []
    basis: str = ""
    reason: str = ""  # why it is limited or unavailable
    limitations: list[str] = []
    # 1.3: the technique domain it is reported under (analysis/domains.py). "" on results
    # stored before 1.3: `domains.METRIC_DOMAIN[key]` gives the same answer for those.
    domain: str = ""


class SurfaceReference(BaseModel):
    """The body line against "level" at the swimmer's own position, taken from the pool's
    lane-parallel lines with the camera's turn accounted for
    (analysis/surface_reference.py). EXPERIMENTAL (schema 1.4): reported beside
    `body_line_angle`, never in its place. `body_line_angle` keeps its meaning (the line
    against the reference named in its `basis`) and its reliability; nothing here changes
    either. The water surface itself is not detected: the reference is parallel to it only
    as far as the pool's lines are."""

    method: str = "pool_lines_vanishing_point"
    status: Literal["experimental", "unavailable"] = "unavailable"
    reason: str = ""  # why there is no value
    frames_sampled: int = 0
    frames_with_reference: int = 0
    coverage_pct: float = 0.0  # of the swim's frames that have a reference
    value: float | None = None  # degrees; median over the cycles below
    low: float | None = None
    high: float | None = None
    n_cycles: int = 0
    cycles_of_swim: int = 0  # reliable cycles there were: `n_cycles` of them have a value
    samples: list[MetricSample] = []
    compared_with: str = ""  # the reference `body_line_angle` itself used in this result
    note: str = ""


class DomainSummary(BaseModel):
    """One of the four technique domains of a result (schema 1.3). All four are always
    present, in a fixed order, also when nothing in a domain could be measured."""

    id: Literal["body_position", "arm_technique", "kick_leg_position", "stroke_rhythm"]
    label: str
    metric_keys: list[str]  # the measurements of this domain, in display order
    reliable: int = 0
    limited: int = 0
    unavailable: int = 0
    # "measured": at least one reliable measurement; "limited": values, none reliable;
    # "unavailable": nothing in this domain could be measured.
    status: Literal["measured", "limited", "unavailable"] = "unavailable"
    note: str = ""


class CameraSide(BaseModel):
    """Which arm faces the camera in a side view, and what that rests on."""

    arm: Literal["left", "right"] | None = None
    evidence: list[str] = []
    reason: str = ""  # why it could not be established


class ArmObservation(BaseModel):
    """What is known about one arm's elbow and wrist, as shares of the frames in the main
    stretch of swimming.

    Since 1.2 every frame is in exactly one of five classes, which add up to 100:
    supported, interpolated, model_only, rejected, missing. "Supported" means the model's
    points lie inside an underwater pull that was followed and have believable segment
    lengths; it is the only class arm metrics read. It is not a person confirming the arm
    was visible. `model_only` is what the model drew without anything to back it up; a high
    model score does not move a point out of it.
    """

    arm: Literal["left", "right"]
    camera_side: bool
    pulls: int  # underwater pulls seen passing straight down
    pulls_followed_back: int  # of those, followed to the end of the push
    # 1.2: exclusive classes (None in 1.1 documents)
    supported_pct: float | None = None
    interpolated_pct: float | None = None
    model_only_pct: float | None = None
    rejected_pct: float | None = None
    missing_pct: float | None = None
    # 1.2: parts of model_only, for explanation
    model_only_in_front_pct: float | None = None  # drawn stretched ahead; not confirmed
    model_only_collapsed_pct: float | None = None  # in a pull, segment impossibly short
    # 1.1 fields. They overlapped (interpolated points inside a pull counted as unverified)
    # and "in front" read as confirmed; kept filled for older readers only.
    followed_pct: float
    in_front_pct: float = 0.0
    unverified_pct: float
    not_observed_pct: float


class ViewSuitability(BaseModel):
    """1.2: whether the camera kept a steady view of the swimmer. Not a measured angle."""

    status: Literal["steady", "changing", "unknown"] = "unknown"
    smallest_size_share: float | None = None  # apparent trunk size, smallest / largest cycle
    cycles_left_out: int = 0
    cycles_checked: int = 0
    note: str = ""


class CycleCompleteness(BaseModel):
    arm: str | None = None  # the arm cycles are counted on
    detected: int = 0
    reliable: int = 0
    ambiguous: int = 0  # merged, fragment or hidden
    partial: int = 0  # at the clip edges
    count_measurable: bool = False
    status: Literal["complete", "partial", "none"] = "none"
    note: str = ""


class AnalysisCoverage(BaseModel):
    """What the analysis could and could not stand behind, level by level. Tracking quality
    (QualityReport.grade) is only the first level: a well tracked clip can still have
    unclear stroke cycles or metrics that cannot be measured."""

    tracking_grade: QualityGrade
    camera_side: CameraSide
    arms: list[ArmObservation] = []
    cycles: CycleCompleteness
    view: ViewSuitability | None = None  # 1.2
    metrics_reliable: int = 0
    metrics_limited: int = 0
    metrics_unavailable: int = 0
    summary: str = ""


class AnalysisResult(BaseModel):
    """Analysis result: stroke timing, biomechanics metrics that each carry their own
    reliability, and an account of what could not be measured.

    No posture scores, issues or corrections: a metric here is a measurement, not a judgement.
    Schema 1.0 results (Phase 1) have no `metrics` or `coverage`.
    """

    schema_version: str = ANALYSIS_SCHEMA_VERSION
    engine_version: str
    video_id: str
    video: VideoIdentity
    session: SessionInfo
    config: ModelConfig | None
    detector: ModelInfo | None
    pose: ModelInfo
    pose_source: str  # provenance.source of the raw pose
    stroke: StrokeSummary
    timing: Timing
    quality: QualityReport
    measurements: list[Measurement] = []  # 1.0 summary numbers, kept for older readers
    unavailable: list[Unavailable] = []
    metrics: list[Metric] = []  # 1.1
    coverage: AnalysisCoverage | None = None  # 1.1
    domains: list[DomainSummary] = []  # 1.3: the four technique domains; [] before 1.3
    surface_reference: SurfaceReference | None = None  # 1.4, experimental; None before
    artifacts: list[ArtifactRef] = []
    created_at: str = Field(default_factory=_now)

    def to_firestore(self) -> dict:
        return json.loads(self.model_dump_json())


# ---------- jobs ----------


class AnalysisJobStatus(StrEnum):
    UPLOADED = "uploaded"  # stored, analysis never requested
    QUEUED = "queued"
    ANALYZING = "analyzing"
    READY = "ready"
    FAILED = "failed"
    DELETING = "deleting"  # the swimmer asked for it to be deleted; nothing else may start
    CANCELED = "canceled"  # the swimmer stopped a queued or running analysis


class JobError(BaseModel):
    code: str  # stable, machine-readable
    message: str  # safe to show to the swimmer: no file paths or internals
    retryable: bool


class AnalysisJob(BaseModel):
    """Job state kept on the video's Firestore document under `job`."""

    status: AnalysisJobStatus
    attempts: int = 0
    queued_at: str | None = None
    started_at: str | None = None
    finished_at: str | None = None
    pose_source: str | None = None
    error: JobError | None = None
    analysis_id: str | None = None


# ---------- interpretation (Phase 3) ----------
# Stored apart from analysis results, one document per interpretation run, so saved
# metrics can be read again under newer rules without new pose inference and without
# rewriting anything. Analysis results stay at ANALYSIS_SCHEMA_VERSION.

INTERPRETATION_VERSION = "1.0"


class FindingEvidence(BaseModel):
    """One measurement a finding rests on, copied from the analysis it was read from."""

    metric_key: str
    label: str
    value: float | None = None
    unit: str = ""
    low: float | None = None
    high: float | None = None
    n_cycles: int = 0
    status: str = ""  # the metric's own Phase 2 status
    samples: list[MetricSample] = []  # where to look in the video
    note: str = ""


class SessionComparison(BaseModel):
    """An earlier swim of the same swimmer and whether it may be compared with this one."""

    video_id: str
    analysis_id: str = ""
    recorded_at: str = ""
    compatible: bool
    reasons: list[str] = []  # why not, when not compatible
    synthetic: bool = False  # test fixture, never real progress


class MetricChange(BaseModel):
    """This swim against one compatible earlier swim, for one metric."""

    metric_key: str
    video_id: str
    before: float
    now: float
    unit: str
    threshold: float  # the smallest difference that counts, from resolution and spread
    changed: bool


class Finding(BaseModel):
    """A structured finding. `level` separates what was observed from what may need
    attention; nothing here is a judgement against an outside standard of good technique."""

    id: str  # stable: the same finding gets the same id on every run
    rule_id: str
    level: Literal["observation", "issue_candidate"]
    category: Literal["timing", "body_position", "arm", "history"]
    title: str
    description: str
    metric_keys: list[str] = []
    evidence: list[FindingEvidence] = []
    # "measured": from metrics that passed their own checks. "context_only": from limited
    # metrics or ones kept out of issue detection; shown for information, never a trigger.
    evidence_class: Literal["measured", "context_only"] = "measured"
    context_used: list[str] = []  # personal context that went into it
    changes: list[MetricChange] = []  # comparison with earlier swims, when used
    recurrences: int = 0  # earlier compatible swims in which the same rule also triggered
    limitations: list[str] = []
    actionable: bool = False
    withheld: list[str] = []  # why nothing stronger is said


class PriorityFactor(BaseModel):
    name: str
    points: int
    detail: str


class PriorityCandidate(BaseModel):
    rank: int
    finding_id: str
    title: str
    score: int
    factors: list[PriorityFactor]


class Undetermined(BaseModel):
    """Something that could not be measured or judged, and why. Never a technique problem."""

    key: str
    title: str
    reason: str
    kind: Literal["measurement", "interpretation"] = "measurement"


class RuleStatus(BaseModel):
    """What each issue rule did on this swim, including rules that are not active yet."""

    rule_id: str
    title: str
    state: Literal[
        "triggered", "not_triggered", "suppressed", "not_applicable", "pending_validation"
    ]
    reason: str = ""


class ContextUsed(BaseModel):
    """The personal information that was available. Missing fields are never guessed."""

    swim_level: str | None = None
    personal_best_s: float | None = None  # for this clip's event, when the profile has one
    personal_best_event: str | None = None
    goals: list[str] = []
    primary_goal: str | None = None
    notes: list[str] = []


class ReferenceSwimmer(BaseModel):
    """One strong swimmer's value for a metric, measured by AquaTrack on a public clip."""

    name: str
    group: Literal["sprint", "distance"]
    value: float
    n_cycles: int
    note: str = ""  # who they are, what the clip shows


class ReferenceComparison(BaseModel):
    """The swimmer's value next to strong swimmers filmed the same way. A hint for
    orientation only: never a finding, never ranked, never a fault (owner's decision
    2026-11-18; see docs/REFERENCE_SWIMMERS.md)."""

    metric_key: str
    label: str
    unit: str
    value: float  # the swimmer's
    metric_status: str  # reliable / limited, as measured
    group: Literal["sprint", "distance"]  # which reference swimmers it is set against
    low: float  # range of those swimmers' values
    high: float
    tolerance: float  # differences smaller than this are not told apart
    position: Literal["within", "below", "above"]
    swimmers: list[ReferenceSwimmer] = []
    limitations: list[str] = []


class Interpretation(BaseModel):
    interpretation_version: str = INTERPRETATION_VERSION
    rules_version: str
    video_id: str
    analysis_id: str = ""
    analysis_schema_version: str = ""
    baseline: bool = True  # no compatible earlier swim to compare with
    context: ContextUsed = ContextUsed()
    observations: list[Finding] = []
    issue_candidates: list[Finding] = []
    priorities: list[PriorityCandidate] = []  # at most three; empty is a normal result
    priorities_note: str = ""  # why there are none, or what the ranking rests on
    undetermined: list[Undetermined] = []
    sessions: list[SessionComparison] = []
    rules: list[RuleStatus] = []
    # Added 2026-11-18: strong-swimmer reference hints, kept apart from every finding.
    reference_version: str = ""
    references: list[ReferenceComparison] = []
    summary: str = ""
    created_at: str = Field(default_factory=_now)

    def to_firestore(self) -> dict:
        return json.loads(self.model_dump_json())


# ---------- feedback (Phase 4) ----------
# Built from an Interpretation, the swimmer's goals and the evidence library. Stored as its
# own document per (interpretation, evidence version, goals, explanation source), so older
# feedback is never overwritten and the same inputs give the same document.

FEEDBACK_VERSION = "1.0"


class FeedbackReference(BaseModel):
    """A source from the evidence library, as shown to the swimmer."""

    source_id: str
    citation: str
    url: str
    kind: str  # original_study | review
    population: str
    read: str = "abstract"


class FeedbackItem(BaseModel):
    """One piece of feedback. `category` decides how it may be worded and shown; the
    categories are never mixed:

      observation   measured in this swimmer's video
      focus         a pattern in their own swimming that may deserve attention (not a fault)
      priority      a focus that is also ranked (at most three)
      education     general information for a goal they chose; NOT about their video
      insufficient  something that could not be determined, and what would help
      reference     the swimmer's value next to strong swimmers filmed the same way: a hint
                    for orientation, never a fault, never ranked (added 2026-11-18)
    """

    id: str
    category: Literal["observation", "focus", "priority", "education", "insufficient", "reference"]
    personal: bool  # False for education: it says nothing about this swimmer's swimming
    title: str
    body: str  # deterministic text; always present and always safe to show
    explained: str = ""  # optional reworded text from the language model, validated
    why_it_may_matter: str = ""  # focus / priority: from library claims, with their limits
    finding_id: str = ""  # the interpretation finding it comes from
    metric_keys: list[str] = []
    evidence: list[FindingEvidence] = []  # the measurements, with video timestamps
    claim_ids: list[str] = []  # evidence-library claims it may cite
    goal_keys: list[str] = []
    confidence: Literal["measured", "for_information", "general", "none"] = "none"
    limitations: list[str] = []
    monitor: str = ""  # priority: what could be watched next time
    rank: int | None = None
    factors: list[PriorityFactor] = []


class CheckpointBaseline(BaseModel):
    """A value measured in the video the checkpoint was made from, to compare against later."""

    metric_key: str
    label: str
    value: float
    unit: str


class Checkpoint(BaseModel):
    """Something to look at in the next video. Not a drill, a plan or a promise."""

    id: str
    title: str
    related_item_id: str = ""
    metric_keys: list[str] = []
    # Phase 5: what a later video is compared with, and where the checkpoint came from.
    reason: str = ""
    baseline: list[CheckpointBaseline] = []
    source_video_id: str = ""
    source_analysis_id: str = ""
    created_at: str = ""
    what_to_film: str
    minimum: str = ""  # video length or cycles needed
    compare_with: str = ""
    what_counts_as_a_change: str = ""  # only where a threshold is justified
    limitations: list[str] = []


# ---------- history: comparing sessions (Phase 5) ----------
# Comparisons and progress are computed from stored analysis results each time they are
# asked for. They are never stored as facts of their own, so they cannot go stale or be
# silently rewritten; the analyses they rest on are named in every result.

COMPARISON_VERSION = "1.0"

ChangeState = Literal[
    "increased", "decreased", "no_clear_change", "insufficient_evidence", "not_comparable"
]


class MetricComparison(BaseModel):
    """One metric, an earlier swim against a later one. The words are neutral on purpose:
    "increased" and "decreased" say which way a number moved, never whether that is good."""

    metric_key: str
    label: str
    unit: str = ""
    state: ChangeState
    previous: float | None = None
    current: float | None = None
    change: float | None = None  # current - previous
    relative_pct: float | None = None  # only where a ratio means something
    threshold: float | None = None  # the smallest difference that counts
    previous_status: str = ""
    current_status: str = ""
    previous_cycles: int = 0
    current_cycles: int = 0
    reasons: list[str] = []  # why it is not comparable or the evidence is insufficient
    limitations: list[str] = []


class SessionSummary(BaseModel):
    video_id: str
    analysis_id: str = ""
    recorded_at: str = ""
    stroke: str = ""
    camera: str = ""
    distance: str = ""
    pool_length: str = ""
    schema_version: str = ""
    tracking_grade: str = ""
    view_status: str = ""
    stroke_rate: float | None = None
    synthetic: bool = False
    swim_type: str = ""  # as the swimmer gave it at upload; "" when not given
    # Phase 10K: the swim as the video record names it now (swim distance, the 10J group) and
    # which of the three entries it lacks. Never the clip's distance.
    swim_distance_m: float | None = None
    group: str = ""
    group_label: str = ""
    missing: list[str] = []


class SessionComparisonResult(BaseModel):
    comparison_version: str = COMPARISON_VERSION
    previous: SessionSummary
    current: SessionSummary
    comparable: bool  # at least one metric could be compared
    session_reasons: list[str] = []  # reasons that rule out every metric
    metrics: list[MetricComparison] = []
    summary: str = ""
    # Phase 10K (the compare page): "same" when both swims are in one Progress group (swim
    # distance, stroke, purpose), "different" when an entry differs, "incomplete" when one lacks
    # an entry; "" from the earlier whole-session comparison. Within one group nothing rules out
    # every metric: each says its own reason.
    group_state: str = ""
    group_label: str = ""
    group_differences: list[str] = []


class CheckpointFollowUp(BaseModel):
    """What a later video says about a checkpoint from an earlier one. A change is reported
    as a change; it is never called an improvement here."""

    checkpoint_id: str
    title: str
    source_video_id: str = ""
    created_at: str = ""
    state: Literal[
        "not_yet_evaluated",
        "comparable_measurement_available",
        "measurable_change_observed",
        "no_clear_measurable_change",
        "cannot_evaluate",
    ]
    explanation: str = ""
    metrics: list[MetricComparison] = []


class ProgressPoint(BaseModel):
    video_id: str
    recorded_at: str = ""
    value: float
    low: float | None = None
    high: float | None = None
    cycles: int = 0
    # Phase 10J. "reliable" points make the line; "limited" ones are reference points only
    # (shown apart, never in a line, a change or a statistic), with the stored reason.
    status: str = "reliable"
    reason: str = ""
    # Points of different segments are never joined or compared (another filming angle for a
    # picture measurement, another definition of the measurement). "" when it does not apply.
    segment: str = ""


class ProgressMetric(BaseModel):
    metric_key: str
    label: str
    unit: str = ""
    points: list[ProgressPoint] = []
    # First point against last of the latest segment, when it has at least two reliable
    # points: the same neutral states.
    overall: MetricComparison | None = None
    reference_points: list[ProgressPoint] = []  # Phase 10J: limited values, for reference
    notes: list[str] = []  # Phase 10J: why some points are not joined, said once


class ProgressSeries(BaseModel):
    """Phase 10J: the swimmer's swims of one swim distance, stroke and purpose, exactly as they
    entered them (`performance.group_key`). Nothing else splits a group: not the stroke rate,
    the filming angle, the pool, the tracking grade or the analysis version. Whether a value
    may join a line is decided per measurement (points, reference points, segments)."""

    key: str
    stroke: str = ""
    camera: str = ""  # the filming angle all its sessions share, "" when they differ
    distance: str = ""  # the swim distance, "50 m" (not the clip's)
    swim_type: str = ""  # the purpose: sprint / endurance / technique
    label: str = ""  # "50 m · Freestyle · Sprint"
    distance_m: float | None = None
    sessions: list[SessionSummary] = []
    metrics: list[ProgressMetric] = []


# 1.1 (Phase 10J): series are the swimmer's own swim distance, stroke and purpose groups.
PROGRESS_VERSION = "1.1"


class Progress(BaseModel):
    progress_version: str = PROGRESS_VERSION
    videos: int = 0  # uploaded
    analyzed: int = 0
    baseline: bool = True  # no two sessions can be compared yet
    series: list[ProgressSeries] = []
    not_in_any_series: list[SessionSummary] = []
    # Phase 10J: only swims whose swim distance, stroke or purpose was never entered, with which
    # one is missing ("Swim distance not recorded", "Purpose not specified").
    not_included_reasons: dict[str, list[str]] = {}  # video id -> why
    repeated_limitations: list[str] = []
    note: str = ""


class ExplanationInfo(BaseModel):
    source: Literal["template", "llm"] = "template"
    model: str = ""
    note: str = ""  # why the model's text was not used, when it was asked and rejected


class Feedback(BaseModel):
    feedback_version: str = FEEDBACK_VERSION
    evidence_version: str
    rules_version: str
    interpretation_version: str
    video_id: str
    analysis_id: str = ""
    interpretation_id: str = ""
    goals_used: list[str] = []
    primary_goal: str | None = None
    swim_level: str | None = None
    items: list[FeedbackItem] = []
    checkpoints: list[Checkpoint] = []
    references: list[FeedbackReference] = []
    recording_tips: list[str] = []
    # Phase 5: how this video answers the checkpoints of the swimmer's previous video.
    followups: list["CheckpointFollowUp"] = []
    explanation: ExplanationInfo = ExplanationInfo()
    summary: str = ""
    created_at: str = Field(default_factory=_now)

    def to_firestore(self) -> dict:
        return json.loads(self.model_dump_json())


# ---------- problem frames ----------
# Still frames from the swimmer's own video that show what the feedback's priorities rest on.
# Chosen only from the evidence samples (cycles) of the priorities in one Feedback document,
# never for anything the feedback did not report. Stored per feedback document:
# Firestore videos/{id}/frames/{feedbackId}, images in Storage under the analysis folder.

# 1.1 adds the optional skeleton, caption and role of a frame; 1.2 the filmstrip copy (`thumb`)
PROBLEM_FRAMES_VERSION = "1.2"


class FrameArrow(BaseModel):
    """An arrow drawn over a frame, from a label to a body point the model placed in it.
    Coordinates are 0-1 of the stored image (the original, unmirrored picture)."""

    joint: str  # e.g. "right wrist"
    to: tuple[float, float]  # the point, from that frame's own pose
    label_at: tuple[float, float]  # where the label sits; the arrow starts there
    label: str  # at most six words


class FrameJoint(BaseModel):
    """A body point the pose model placed in this frame. `verified` is False when the
    analysis does not stand behind the point as a measurement (the arm outside an
    underwater pull that was followed, the far arm, the legs): it is then drawn as an
    estimate, never as a tracked position."""

    name: str  # "shoulder", "elbow", "wrist", "hip", "knee", "ankle", "head"
    at: tuple[float, float]  # 0-1 of the stored image
    verified: bool = True
    # Frames 1.5: who placed the point. "pose_estimator" (the pose model, as before) or
    # "gpt_generated" (placed by the coaching model on a frame it was shown and cited, for a
    # finding it made). A generated point shows where to look; no angle or distance is ever
    # computed from it.
    source: Literal["pose_estimator", "gpt_generated"] = "pose_estimator"
    note: str = ""  # the coaching model's own few words on the point, when it gave some


class FramePoint(BaseModel):
    x: float  # 0-1 of the stored image
    y: float


class FrameSkeleton(BaseModel):
    """The few joints a frame is about, as the pose model placed them in that frame, and
    what is drawn between them. Never an ideal or corrected position. (No list of lists:
    Firestore cannot store one.)"""

    side: str = ""  # "left" / "right": whose arm or leg
    joints: list[FrameJoint] = []
    segments: list[str] = []  # joints to connect, "shoulder-elbow"
    angle_at: str = ""  # the joint an angle is drawn at, when one is
    angle_deg: float | None = None  # as pictured in this frame (a 2-D angle)
    # The path one joint took up to this frame (the model's own points, oldest first).
    trail_of: str = ""
    trail: list[FramePoint] = []
    # Frames 1.5: where the drawn points come from as a whole: "pose_estimator", "gpt_generated"
    # or "hybrid" (some of each; each joint names its own). "" on earlier records (the pose).
    # Who placed what is drawn (frames 1.7: decided from what is drawn, not from the candidates
    # considered): the pose model's points only, the coaching model's points only, both, or
    # (frames 1.7) only the coaching model's line or area with no body point.
    source: Literal["", "pose_estimator", "gpt_generated", "hybrid", "region_only"] = ""
    # Lines or areas the coaching model marked when a point alone does not show it.
    regions: list["AnnotationRegion"] = []
    # Frames 1.6: how each candidate point was judged before drawing (analysis/joint_checks):
    # for local review and debugging; not a claim of accuracy.
    checks: list["JointCheckRecord"] = []


class JointCheckRecord(BaseModel):
    """One decision about a body point or a line of a frame: whose candidate it was
    ("pose_estimator", "gpt_generated", or "conflict" / "limb" / "line" for a decision
    between them), what became of it ("usable", "suspect", "unavailable", "suppressed", or
    the source that was drawn), and why."""

    name: str
    source: str
    status: str
    reasons: list[str] = []


class FrameHighlight(BaseModel):
    """Frames 1.6: a wide band of the swimmer ("region": the part of the body a finding is
    about, by where it lies along the swimmer) or the swimmer as a whole ("swimmer"), drawn
    when no body point can be. 0-1 of the picture; never a body point. `basis`: what located
    the swimmer ("pose_box": the pose model's points in that frame, "crop": the cut-out the
    coaching model was shown)."""

    kind: Literal["region", "swimmer"]
    box: list[float]
    part: str = ""
    basis: str = ""


class AnnotationRegion(BaseModel):
    """A line (two points or more, open) or an area (three or more, closed) marked on a
    frame, 0-1 of the stored image."""

    label: str = ""
    kind: Literal["line", "area"] = "line"
    points: list[FramePoint] = []
    source: Literal["gpt_generated"] = "gpt_generated"


class FrameCallout(BaseModel):
    """Frames 1.5: one short sentence on a frame, tied to the body point it is about.
    `source`: "model" when the coaching model wrote it for this frame, "finding" when code
    took it from the finding's own stored text. Never a number that is not in the finding."""

    text: str
    to: tuple[float, float]  # the body point, 0-1 of the stored image
    joint: str = ""  # e.g. "left elbow"
    source: Literal["model", "finding"] = "finding"
    # Frames 1.6: what it points at. "none": the swimmer was not found; it points nowhere.
    points_to: Literal["joint", "line", "region", "swimmer", "none"] = "joint"


class ProblemFrame(BaseModel):
    item_id: str  # the FeedbackItem (a priority) or the advice suggestion it illustrates
    finding_id: str = ""
    rank: int | None = None
    t_s: float  # the moment shown
    frame_index: int  # video frame number
    cycle_index: int  # 1-based, among the cycles the analysis measured
    cycle_start_s: float | None = None
    cycle_end_s: float | None = None
    image: str = ""  # Storage path of the JPEG
    width: int = 0
    height: int = 0
    arrows: list[FrameArrow] = []
    joint_confidence: float | None = None  # lowest model confidence of the joints used
    sharpness: float | None = None  # variance of the Laplacian around those joints
    # Added in 1.1; absent in older documents.
    skeleton: FrameSkeleton | None = None
    caption: str = ""  # one plain sentence on what this frame shows
    role: str = ""  # "start" / "end" of an interval, or "" for a single moment
    # Frames 1.1: the measured value this frame stands for, in words that say what kind of
    # number it is ("0.83 s after reach"). Never a video time: that is `t_s`.
    measure: str = ""
    stands_out: bool = False  # this frame's cycle is the one the comparison flags
    # Frames 1.3: unique within the document: "<finding id>-<video frame number>". The same
    # video frame may serve two findings; its image is stored once.
    frame_id: str = ""
    # Frames 1.4: the picture as filmed, with nothing drawn on it (a frame the model was
    # shown and cited). `focus`: the part of the picture to look at, 0-1.
    plain: bool = False
    focus: list[float] = []
    # Frames 1.5: what a frame of a seen finding says, on the frame itself.
    callout: FrameCallout | None = None
    # Frames 1.6: drawn when no body point can be (both pose sources failed the checks).
    highlight: FrameHighlight | None = None
    # Frames 1.8 (problem frames 1.2): Storage path of a small copy of the same picture for the
    # filmstrip (256 px wide). "" in every earlier document: the page then uses `image`.
    thumb: str = ""


class ProblemFrames(BaseModel):
    frames_version: str = PROBLEM_FRAMES_VERSION
    video_id: str
    analysis_id: str = ""
    feedback_id: str = ""
    frames: list[ProblemFrame] = []  # at most five
    # Why there are none: "no_issue" (no priority), "no_frame_rule" (the priority is not
    # something a single frame can show), "no_trusted_frame" (no frame passed the checks).
    empty_reason: Literal["", "no_issue", "no_frame_rule", "no_trusted_frame"] = ""
    created_at: str = Field(default_factory=_now)

    def to_firestore(self) -> dict:
        return json.loads(self.model_dump_json())


# Frames for the suggestions of one Advice document: the moments are chosen by code from the
# stroke events and the per-cycle values the suggestion cites, never by the model. Stored at
# videos/{id}/frames/advice-{adviceId}, images beside the problem frames.

# 1.1: frames say which measured value they stand for. 1.2: observations have frames too.
# 1.3: every finding (any number) has its group, with kind, domain and frame ids.
# 1.4: a finding that rests on what was seen has the frames the model cited, as filmed.
# 1.5: those frames are annotated: the pose model's points where it has usable ones, the
# coaching model's own points where it does not (each point names its source), a callout.
# 1.6: every drawn point passes anatomy and time checks against the clip (joint_checks);
# disagreeing candidates are resolved or left out; a band of the swimmer when nothing else.
# 1.7: labels from what is drawn (`drawn_source`). 1.8: each frame names a small copy of its
# picture for the filmstrip (`thumb`); earlier documents have none and keep working.
ADVICE_FRAMES_VERSION = "1.8"


class SuggestionFrames(BaseModel):
    """The frames of one finding. `suggestion_id` is the finding's id: a suggestion's ("s1")
    or an observation's ("n1"), the same id as in `Advice.findings`."""

    suggestion_id: str
    # Frames 1.3: what kind of finding the frames belong to, its technique domain and the
    # measurement it is about ("" when it is not one of the twelve, or on earlier records).
    kind: Literal["recommendation", "observation", ""] = ""
    domain: str = ""
    metric_key: str = ""
    feature: str = ""  # the cited value the frames were chosen from
    shows: str = ""  # what the frames show, in one plain sentence
    # How far the frames can be relied on: "tracked" (every drawn joint is one the analysis
    # stands behind), "estimated" (some are the pose model's estimate only), "exploratory"
    # (leg positions, never a verified measurement).
    # 1.4: "visual": the frames the model cited for what it saw (annotated from 1.5).
    evidence: Literal["tracked", "estimated", "exploratory", "visual"] = "tracked"
    frames: list[ProblemFrame] = []  # at most three
    # Why there are none: "no_frame_rule" (what the suggestion cites cannot be shown in a
    # still frame), "no_cycles" (no measured cycle to take a moment from),
    # "no_trusted_frame" (no frame passed the checks).
    empty_reason: Literal["", "no_frame_rule", "no_cycles", "no_trusted_frame"] = ""


class AdviceFrames(BaseModel):
    frames_version: str = ADVICE_FRAMES_VERSION
    kind: Literal["advice"] = "advice"
    video_id: str
    analysis_id: str = ""
    advice_id: str = ""
    suggestions: list[SuggestionFrames] = []
    created_at: str = Field(default_factory=_now)

    def to_firestore(self) -> dict:
        return json.loads(self.model_dump_json())


# ---------- hybrid advice (deterministic measurement + model interpretation) ----------

# 1.1: timing needs three reliable cycles; limited evidence and tracking faults make a
# suggestion tentative.
# 1.2: only a change of person inside the measured cycles makes a suggestion tentative for
# that reason (profile 1.3).
# 1.3: a suggestion carries its measured comparison, computed by code; a value that stands
# out next to a mis-tracked cycle makes the suggestion tentative.
# 1.4: a measured difference is stored as an observation of its own (`noted`), with frames,
# whether or not there is a suggestion.
# 1.5: any number of suggestions and observations, one per underlying measurement, each
# with its technique domain; `findings` lists them in order.
# 1.6: a reference into `measurement_comparisons_by_cycle.<metric>` counts as a reference to
# that measurement (before, such a reference was refused as not in the data); a sentence may
# name only stroke cycles the profile has; a refused piece is kept as written (`piece`); the
# model's summary is replaced by one of the shown findings when a suggestion was refused.
# 1.7: the model is shown frames of the video (`visual`), and a finding says where its
# evidence comes from (`evidence_source`: what was seen, what was measured, or both). What
# was seen is checked against the frames that were sent, not against a measurement.
# 1.8: a named measurement counts as support only when it measures the claim's body part at
# the claim's moment; the card's headline comparison is about the claim's own cycles; how
# sure a finding is is stored in four parts (`assessment`).
# 1.9: the model marks the body on the frames it cites (`annotations`), so that what it saw
# can be drawn where the pose model has no usable point. Checked like the rest of the answer.
# 1.10: a short headline, observation and cue for the card (`headline`, `observed`, `cue`).
ADVICE_VERSION = "1.10"

AdviceCategory = Literal[
    "timing", "arm_path", "body_alignment", "legs", "head", "breathing", "other"
]


class AdviceObservation(BaseModel):
    """Something the measurements show. Every number in it was found in the motion profile."""

    statement: str
    evidence_refs: list[str] = []  # metric keys or motion-profile fields
    times_s: list[float] = []
    frames: list[str] = []  # 1.7: ids of the frames it was seen in, when it was seen


class AdviceComparisonValue(BaseModel):
    cycle: int  # as the motion profile and the frames number them
    value: float
    # For a time between two moments of the stroke: the video times of those moments. For
    # anything else: the cycle's own start and end. Video times, never to be read as the value.
    start_s: float | None = None
    end_s: float | None = None
    flagged: bool = False  # the one cycle that differs from the others


class AdviceComparison(BaseModel):
    """The measured values behind a suggestion, computed by code from the motion profile
    (analysis/advice_evidence.py), over the trusted cycles of the followed arm. `kind` says
    what the numbers are: "elapsed" (time between two moments of the stroke, never a video
    time), "angle" or "distance". A flagged cycle differs from the others by more than they
    differ among themselves: a difference, not a fault. `caveats` are reasons from the
    tracking to doubt it. `summary` is the whole comparison as one stored sentence."""

    feature: str
    label: str
    unit: str
    kind: Literal["elapsed", "angle", "distance"]
    arm: str = ""
    values: list[AdviceComparisonValue] = []
    typical: float  # the median: of the other cycles when one is flagged, else of all
    flagged_cycle: int | None = None
    flagged_value: float | None = None
    difference: float | None = None  # flagged value minus typical
    caveats: list[str] = []
    summary: str = ""
    # Advice 1.5. `metric_key`: the one of the twelve measurements compared ("" when the
    # comparison is of a per-cycle feature of the motion profile that is not one of them).
    # `status`: that measurement's reliability in this clip ("reliable" / "limited"), "" for
    # a per-cycle feature. `domain`: the technique domain (analysis/domains.py).
    metric_key: str = ""
    status: str = ""
    domain: str = ""


class AdviceNoted(BaseModel):
    """A measured difference between the swimmer's own stroke cycles that is worth looking
    at, found by code (analysis/advice_evidence.py), whether or not any coaching was
    suggested. It is an observation: what was measured, what it could mean, why it is not
    confirmed. It is never a fault and never a recommendation, and it can have frames of
    its own. Every sentence is written by code from the comparison."""

    id: str  # "n1": also the id of its frames
    title: str  # "One left-arm reach-to-catch time was measured longer than the others"
    comparison: AdviceComparison
    could_mean: str = ""  # a possibility, worded as one
    conclusion: str = ""  # that no technique change is recommended from this alone
    domain: str = ""  # 1.5: the technique domain
    metric_key: str = ""  # 1.5: the measurement it is about, when it is one of the twelve


class AdviceSuggestion(BaseModel):
    """An AI coaching suggestion: an interpretation of the motion, never a confirmed fault.
    It passed the checks in analysis/advice.py (numbers, references, times, repeated in at
    least two cycles, joints usable)."""

    id: str
    title: str
    category: AdviceCategory
    noticed: str  # what was noticed in the motion
    why_it_may_matter: str
    try_this: str  # something to try in the water
    drill_id: str = ""  # an activity of the training library, when one fits
    drill_name: str = ""
    drill_how: str = ""
    check_next_time: str = ""
    confidence: Literal["low", "medium", "high"] = "low"  # the model's own; not evidence
    cycles_supporting: int = 0
    evidence_refs: list[str] = []
    times_s: list[float] = []
    # Set by the checks, not by the model: the suggestion rests on few stroke cycles or on
    # timing differences close to what one video frame can resolve. Shown as "tentative".
    tentative: bool = False
    tentative_reasons: list[str] = []
    # "measured": rests on values the analysis stands behind. "exploratory": rests on raw
    # joint positions that are not a verified measurement (the legs and the kick); always
    # tentative, shown as a question to look at.
    evidence_basis: Literal["measured", "exploratory"] = "measured"
    # Advice 1.3: the measured comparison this suggestion rests on, set by the checks.
    # None on earlier records and when what it cites has no per-cycle series.
    comparison: AdviceComparison | None = None
    # Advice 1.5, set by the checks. `domain`: the technique domain (the model's own when it
    # named a valid one, else derived from what it cites). `metric_keys`: which of the
    # twelve measurements it cites, with `metric_status` their reliability in this clip.
    domain: str = ""
    metric_keys: list[str] = []
    metric_status: dict[str, str] = {}
    # Advice 1.7. Where the evidence comes from: "measured" (the analysis's numbers, as
    # before), "visual" (seen by the model in frames it was sent), "both". `visual_frames`:
    # the ids of those frames (`Advice.visual.frames`). `visual_confidence`, set by the
    # checks from how the frames support it ("clear" / "tentative"; "" when nothing was
    # seen): it says how well the claim is pictured, not how reliable a measurement is, and
    # neither decides the other. `pattern`: a held position ("posture"), a movement within a
    # stroke ("movement") or a difference between cycles ("between_cycles"). `agreement`:
    # what the model said of the measurement next to what it saw. `limitations`: what the
    # frames or the measurement cannot show for this finding.
    evidence_source: Literal["measured", "visual", "both"] = "measured"
    body_part: str = ""
    visual_frames: list[str] = []
    visual_confidence: Literal["", "clear", "tentative"] = ""
    pattern: Literal["", "posture", "movement", "between_cycles"] = ""
    agreement: Literal["", "agrees", "disagrees", "no_measurement"] = ""
    limitations: list[str] = []
    # Advice 1.8 (analysis/claim_evidence.py), set by code. `claim_cycles`: the stroke
    # cycles the claim is about (its frames, the cycles its text names). `measurement_links`:
    # how each named measurement relates to the claim ("direct" / "context" / "unrelated");
    # only a direct one makes a finding "seen and measured". `comparison_role`: whether
    # `comparison` is the card's headline ("primary") or shown as context ("supplementary");
    # "" on earlier records (shown as before). `focus_cycles`: the comparison's cycles to
    # emphasise. `assessment`: visibility, strength of what was seen, the measurement's
    # standing and the certainty of the interpretation, kept apart.
    claim_cycles: list[int] = []
    measurement_links: list["AdviceMeasurementLink"] = []
    comparison_role: Literal["", "primary", "supplementary"] = ""
    focus_cycles: list[int] = []
    assessment: "AdviceAssessment | None" = None
    # Advice 1.9: where the coaching model marked the body on the frames it cited, so that
    # the finding can be shown on the frame even where the pose model has no usable point.
    annotations: list["AdviceAnnotation"] = []
    # Advice 1.10: what the card leads with, written by the model for the swimmer and checked
    # like its other sentences: a short headline, one sentence on what was seen, the one cue
    # to try. "" when not given or refused (older records: the page uses title, noticed and
    # try_this as stored).
    headline: str = ""
    observed: str = ""
    cue: str = ""


class AnnotationPoint(BaseModel):
    """A body point the coaching model placed, 0-1 of the whole picture (mapped by code from
    the cut-out it was shown)."""

    name: str  # head, shoulder, elbow, wrist, hand, hip, knee, ankle, foot
    x: float
    y: float
    note: str = ""


class AdviceAnnotation(BaseModel):
    """Advice 1.9: the coaching model's marks on one frame it cited for a finding. Checked by
    code: the frame was sent and is cited by the finding, every point lies in the picture,
    names are from the list, and the callout passes the same text checks as the finding."""

    frame: str  # the id of the frame that was sent ("F08")
    frame_index: int = 0  # video frame number
    t_s: float = 0.0
    body_part: str = ""
    side: str = ""  # "left" / "right" when the model named one
    callout: str = ""  # "" when it failed the checks or none was given
    points: list[AnnotationPoint] = []
    connections: list[str] = []  # "shoulder-elbow"
    regions: list[AnnotationRegion] = []
    certainty: Literal["clear", "likely", "unsure"] = "likely"
    source: Literal["gpt_generated"] = "gpt_generated"


class AdviceMeasurementLink(BaseModel):
    key: str
    relation: Literal["direct", "context", "unrelated"]
    why: str = ""


class AdviceAssessment(BaseModel):
    """How sure a finding is, in four separate parts (advice 1.8). None of them is a proof
    of accuracy; no automatic rule replaces a coach looking at the swim."""

    visibility: Literal["clear", "partial", "not_visible", "unknown"] = "unknown"
    visual_strength: Literal["strong", "moderate", "weak"] = "weak"
    measurement: Literal["direct_reliable", "direct_limited", "none"] = "none"
    interpretation: Literal["likely", "possible"] = "possible"
    doubts: list[str] = []
    note: str = ""  # one plain sentence, written by code


class AdviceVisualFrame(BaseModel):
    """One frame of the video that was shown to the model: where it is in the video and why
    it was chosen (analysis/visual_frames.py). `crop`: the part of the picture that was
    sent, 0-1. The picture itself is not stored here."""

    id: str  # "F07"
    frame_index: int
    t_s: float
    kind: str = ""  # "sequence" | "kick" | "overview" | "spread"
    sequence: str = ""  # "C2": consecutive frames of stroke cycle 2; "K"; "O"
    cycle: int | None = None
    phase: str = ""
    crop: list[float] = []


class AdviceVisual(BaseModel):
    """What the model was shown (advice 1.7). Absent when no frame was sent."""

    version: str = ""
    images: int = 0
    max_side: int = 0
    detail: str = ""
    frames: list[AdviceVisualFrame] = []
    note: str = ""  # why no frame was sent, when none was


class AdviceAreaReview(BaseModel):
    """What the model reported for one area of the stroke after looking at the frames,
    whether or not it suggests anything there. `visibility` is the model's own statement of
    how well the area can be seen. A description, never a finding."""

    area: str  # body_alignment | head_position | arm_technique | kick_leg_position | stroke_rhythm
    domain: str = ""  # the technique domain it is shown under
    visibility: Literal["clear", "partial", "not_visible"] = "partial"
    seen: str = ""
    frames: list[str] = []


class AdviceFinding(BaseModel):
    """One entry of `Advice.findings`: a recommendation (an AI suggestion that passed the
    checks) or an observation (a measured difference, `Advice.noted`). `id` is the id of
    that suggestion or observation and of its group in the frames document
    (`SuggestionFrames.suggestion_id`)."""

    id: str
    kind: Literal["recommendation", "observation"]
    domain: str = ""  # "" when it belongs to none of the four
    title: str = ""
    metric_keys: list[str] = []
    order: int = 0  # 1-based position in the document


class AdvicePractice(BaseModel):
    """General practice from the training library. Not based on a detected problem."""

    activity_id: str
    name: str
    purpose: str
    instructions: list[str] = []
    reason: str = ""


class AdviceRejected(BaseModel):
    """A piece of the model's answer that failed a check and is not shown."""

    kind: Literal["observation", "consistent", "suggestion"]
    title: str
    reasons: list[str]
    # 1.6: the piece as the model wrote it, kept so that a refusal can be examined later.
    # Never shown: a refused piece is not coaching.
    piece: dict = {}


class Advice(BaseModel):
    """Advice for one analysis (`videos/{id}/advice/{adviceId}`; a new document per source
    and per set of inputs, older ones are never rewritten).

    `source` "ai": a model interpreted the motion profile and what is stored passed the
    checks. "deterministic": no model answer was used (not enabled, nothing measurable, the
    call failed or nothing passed); the result page then relies on the Feedback document.
    """

    advice_version: str = ADVICE_VERSION
    video_id: str
    analysis_id: str
    source: Literal["ai", "deterministic"]
    fallback_reason: str = ""
    # provenance
    model: str = ""
    reasoning_effort: str = ""
    prompt_version: str = ""
    profile_version: str = ""
    profile_sha256: str = ""  # the exact measurements the interpretation was made from
    analysis_schema_version: str = ""
    engine_version: str = ""
    library_version: str = ""
    usage: dict[str, int] = {}
    trusted_cycles: int = 0  # of the followed arm: how much swimming the advice rests on
    # content
    summary: str = ""
    data_quality: list[str] = []
    observations: list[AdviceObservation] = []
    consistent: list[AdviceObservation] = []  # what looks consistent: never a problem
    suggestions: list[AdviceSuggestion] = []  # at most three
    # Advice 1.4: measured differences shown as observations, independent of the
    # suggestions (and of whether a model was used at all). 1.5: as many as the evidence
    # supports, one per underlying measurement, strongest first.
    noted: list[AdviceNoted] = []
    # Advice 1.5: every finding of this document in display order, recommendations first:
    # the one list a page needs to lay out findings by domain and find their frames.
    findings: list[AdviceFinding] = []
    general_practice: list[AdvicePractice] = []
    rejected: list[AdviceRejected] = []
    limitations: list[str] = []
    # Advice 1.7: the frames the model was shown, and what it reported area by area.
    visual: AdviceVisual | None = None
    area_review: list[AdviceAreaReview] = []
    # 1.7: the model's whole structured answer as it came, kept in this owner-only
    # document so that every check can be replayed later without asking again. Never
    # shown: only what passed the checks (the fields above) is.
    model_answer: dict = {}
    created_at: str = Field(default_factory=_now)

    def to_firestore(self) -> dict:
        return json.loads(self.model_dump_json())


AdviceSuggestion.model_rebuild()
FrameSkeleton.model_rebuild()
ProblemFrame.model_rebuild()
