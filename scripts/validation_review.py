"""Review of one real analysis for validation: what the detector and the pose model produced,
drawn back onto the video, and the stored measurements in one table.

    uv run python scripts/validation_review.py <run_dir> <video_file>

`run_dir` is a folder written by frontend/e2e/cloud_run.spec.ts (stored.json, raw_pose.npz,
processed_pose.npz). Writes review.json and overlay sheets (JPEG) into the same folder. It
runs no model. Everything it reports is either a count taken from the stored arrays or a
picture for a person to look at: it does not measure landmark accuracy, for which a labelled
reference would be needed.
"""

import json
import sys
from pathlib import Path

import cv2
import numpy as np

BODY = {
    5: "left_shoulder", 6: "right_shoulder", 7: "left_elbow", 8: "right_elbow",
    9: "left_wrist", 10: "right_wrist", 11: "left_hip", 12: "right_hip",
    13: "left_knee", 14: "right_knee", 15: "left_ankle", 16: "right_ankle",
}  # fmt: skip
BONES = [(5, 7), (7, 9), (6, 8), (8, 10), (5, 6), (11, 12), (5, 11), (6, 12),
         (11, 13), (13, 15), (12, 14), (14, 16)]  # fmt: skip
LEFT, RIGHT, MID = (60, 200, 255), (255, 170, 60), (255, 255, 255)  # BGR: left amber, right blue
STATES = {0: "missing", 1: "observed", 2: "interpolated", 3: "rejected"}  # contracts.JointState


def plain(value):
    """A Firestore REST value as ordinary Python."""
    kind, inner = next(iter(value.items()))
    if kind == "mapValue":
        return {k: plain(v) for k, v in inner.get("fields", {}).items()}
    if kind == "arrayValue":
        return [plain(v) for v in inner.get("values", [])]
    if kind == "integerValue":
        return int(inner)
    if kind == "nullValue":
        return None
    return inner


def documents(stored: dict, name: str) -> list[dict]:
    return [
        {"_id": d["name"].split("/")[-1], **{k: plain(v) for k, v in d.get("fields", {}).items()}}
        for d in stored.get(name, {}).get("documents", [])
    ]


def side(index: int):
    name = BODY.get(index, "")
    return LEFT if name.startswith("left") else RIGHT if name.startswith("right") else MID


def draw(frame, keypoints, box, scores, note: str):
    h, w = frame.shape[:2]
    out = frame.copy()
    if np.isfinite(box).all():
        x1, y1, x2, y2 = (int(v) for v in box)
        cv2.rectangle(out, (x1, y1), (x2, y2), (0, 255, 0), 2)
    pts = {}
    for i in BODY:
        x, y = keypoints[i, 0], keypoints[i, 1]
        if np.isfinite(x) and np.isfinite(y):
            pts[i] = (int(x * w), int(y * h))
    for a, b in BONES:
        if a in pts and b in pts:
            colour = side(a) if side(a) == side(b) else MID
            cv2.line(out, pts[a], pts[b], colour, 3, cv2.LINE_AA)
    for i, p in pts.items():
        # a hollow ring where the model's own score is low: its guess, not a seen joint
        cv2.circle(out, p, 7, side(i), -1 if scores[i] >= 3.0 else 2, cv2.LINE_AA)
    cv2.putText(out, note, (16, 40), cv2.FONT_HERSHEY_SIMPLEX, 1.1, (0, 0, 0), 5, cv2.LINE_AA)
    cv2.putText(out, note, (16, 40), cv2.FONT_HERSHEY_SIMPLEX, 1.1, (255, 255, 255), 2, cv2.LINE_AA)
    return out


def sheet(images, path: Path, columns: int, width: int = 640):
    tiles = [cv2.resize(im, (width, int(im.shape[0] * width / im.shape[1]))) for im in images]
    while len(tiles) % columns:
        tiles.append(np.zeros_like(tiles[0]))
    rows = [np.hstack(tiles[i : i + columns]) for i in range(0, len(tiles), columns)]
    cv2.imwrite(str(path), np.vstack(rows), [cv2.IMWRITE_JPEG_QUALITY, 85])


def main(run_dir: str, video_file: str) -> None:
    run = Path(run_dir)
    stored = json.loads((run / "stored.json").read_text())
    analyses = documents(stored, "analyses")
    analysis = analyses[0] if analyses else {}
    report: dict = {"run": run.name, "video_file": Path(video_file).name}

    raw = np.load(run / "raw_pose.npz", allow_pickle=False)
    meta = json.loads(str(raw["meta"]))
    kp, boxes = raw["keypoints"], raw["boxes"]
    frames, t = raw["frame_indices"], raw["timestamps_s"]
    n = len(frames)
    has_box = np.isfinite(boxes).all(axis=1)
    report["detection"] = {
        "analysed": n,
        "fps": meta.get("fps"),
        "size": [meta.get("width"), meta.get("height")],
        "with_swimmer_box": int(has_box.sum()),
        "without_box": int((~has_box).sum()),
        "box_pct": round(100 * float(has_box.mean()), 1),
        "box_source_counts": {
            str(k): int(v)
            for k, v in zip(*np.unique(raw["box_source"], return_counts=True), strict=True)
        },
        "selection_counts": {
            str(k): int(v)
            for k, v in zip(*np.unique(raw["selection"], return_counts=True), strict=True)
        },
        "frames_with_several_people": int((raw["candidates"] > 1).sum()),
        "median_box_confidence": round(float(np.nanmedian(raw["box_confidence"])), 3)
        if np.isfinite(raw["box_confidence"]).any()
        else None,
        "longest_run_without_box_frames": int(
            max((len(s) for s in "".join("0" if b else "1" for b in has_box).split("0")), default=0)
        ),
    }
    box_w = np.where(has_box, boxes[:, 2] - boxes[:, 0], np.nan)
    box_h = np.where(has_box, boxes[:, 3] - boxes[:, 1], np.nan)
    report["detection"]["median_box_px"] = [
        round(float(np.nanmedian(box_w))), round(float(np.nanmedian(box_h)))
    ]  # fmt: skip

    # The model's own scores and how far each joint moves between consecutive frames, as a
    # share of the swimmer's box diagonal. A large step is a jump to look at, not a verdict.
    diag = np.sqrt(box_w**2 + box_h**2)
    w, h = meta["width"], meta["height"]
    joints = {}
    for i, name in BODY.items():
        xy = np.stack([kp[:, i, 0] * w, kp[:, i, 1] * h], axis=1)
        step = np.linalg.norm(np.diff(xy, axis=0), axis=1) / diag[1:]
        score = kp[:, i, 2]
        joints[name] = {
            "median_score": round(float(np.nanmedian(score)), 2),
            "pct_score_at_least_3": round(100 * float(np.nanmean(score >= 3.0)), 1),
            "jumps_over_15pct_of_box": int(np.nansum(step > 0.15)),
            "largest_jump_pct_of_box": round(100 * float(np.nanmax(step)), 1)
            if np.isfinite(step).any()
            else None,
        }
    report["raw_joints"] = joints

    processed_path = run / "processed_pose.npz"
    if processed_path.exists():
        processed = np.load(processed_path, allow_pickle=False)
        state = processed["state"]
        report["processed_states_pct"] = {
            name: {
                STATES.get(int(k), str(k)): round(100 * float(v) / len(state), 1)
                for k, v in zip(*np.unique(state[:, i], return_counts=True), strict=True)
            }
            for i, name in BODY.items()
        }

    stroke = analysis.get("stroke") or {}
    cycles = stroke.get("cycles") or []
    report["stroke"] = {
        "counted_arm": stroke.get("counted_arm"),
        "counted_cycles": stroke.get("counted_cycles"),
        "cycles": [
            {k: c.get(k) for k in ("arm", "start_s", "end_s", "duration_s", "trusted", "reason")}
            for c in cycles
        ],
        "partial": stroke.get("partial"),
    }
    report["coverage"] = {
        k: (analysis.get("coverage") or {}).get(k)
        for k in ("summary", "tracking_grade", "camera_side", "view", "cycles")
    }
    report["quality"] = {
        k: (analysis.get("quality") or {}).get(k)
        for k in ("grade", "valid_pose_pct", "observed_pct", "interpolated_pct", "reasons")
    }
    report["metrics"] = [
        {
            k: m.get(k)
            for k in (
                "key",
                "value",
                "unit",
                "status",
                "low",
                "high",
                "n_cycles",
                "basis",
                "reason",
                "coverage_pct",
                "side",
            )
        }  # fmt: skip
        for m in analysis.get("metrics") or []
    ]
    report["pose_source"] = analysis.get("pose_source")
    report["models"] = {"detector": analysis.get("detector"), "pose": analysis.get("pose")}
    report["timing"] = analysis.get("timing")
    for name in ("interpretations", "feedback", "advice", "frames"):
        report[name] = documents(stored, name)

    # Pictures: evenly through the clip, and the start of every counted cycle.
    capture = cv2.VideoCapture(video_file)
    lookup = {int(f): i for i, f in enumerate(frames)}

    def picture(row: int, label: str):
        capture.set(cv2.CAP_PROP_POS_FRAMES, int(frames[row]))
        ok, image = capture.read()
        if not ok:
            return None
        text = f"{label}  t={t[row]:.2f}s  f={int(frames[row])}"
        return draw(image, kp[row], boxes[row], kp[row, :, 2], text)

    even = [picture(int(r), "even") for r in np.linspace(0, n - 1, 12).astype(int)]
    sheet([im for im in even if im is not None], run / "overlay_even.jpg", 4)
    marks = []
    for c in cycles:
        for key in ("start_s", "end_s"):
            if c.get(key) is not None:
                row = int(np.argmin(np.abs(t - float(c[key]))))
                marks.append(picture(row, f"{c.get('arm')} cycle {key[:-2]}"))
    marks = [im for im in marks if im is not None][:16]
    if marks:
        sheet(marks, run / "overlay_cycles.jpg", 4)
    # The frames with the largest wrist jumps, to see what happened there.
    worst = []
    for i in (9, 10):
        xy = np.stack([kp[:, i, 0] * w, kp[:, i, 1] * h], axis=1)
        step = np.linalg.norm(np.diff(xy, axis=0), axis=1) / diag[1:]
        for row in np.argsort(np.nan_to_num(step))[-3:]:
            if np.isfinite(step[row]) and step[row] > 0.15:
                worst.append(picture(int(row), f"{BODY[i]} before jump"))
                worst.append(picture(int(row) + 1, "after"))
    worst = [im for im in worst if im is not None]
    if worst:
        sheet(worst, run / "overlay_jumps.jpg", 4)
    capture.release()
    _ = lookup
    (run / "review.json").write_text(json.dumps(report, indent=1, default=str))
    brief = {k: report[k] for k in ("detection", "stroke", "coverage", "quality")}
    print(json.dumps(brief, indent=1, default=str)[:3500])
    for m in report["metrics"]:
        print(m["key"], m["value"], m["unit"], m["status"], "|", m.get("basis") or m.get("reason"))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
