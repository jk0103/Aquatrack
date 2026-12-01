"""A worksheet for a person to review one real AI coaching result against its frames.

Reads the documents of one analysed video as saved by `frontend/e2e/cloud_run.spec.ts`
(`docs/private/validation/<name>/stored.json`) and the original video file, and writes into
that folder:

    review/<finding>_frames.jpg   the frames each finding cites, as the model was shown them
    review/area_<area>.jpg        the frames each area review cites
    review/WORKSHEET.md           one section per finding and area, with the stored claim,
                                  its frames and times, the measurement links and the
                                  questions a reviewer answers (left blank)

Nothing is sent anywhere and nothing is judged here: the answers are the reviewer's. The
folder is private (docs/private is ignored by git).

    uv run python scripts/review_sheet.py docs/private/validation/<name> <video file>
"""

import json
import sys
from pathlib import Path

import cv2
import numpy as np

QUESTIONS = [
    "Seen directly: what does a person see in these frames for this part of the body?",
    "Measured: what do the pipeline's numbers say (value, status, which cycles)?",
    "Reported: what does the model say it saw?",
    "Frames support it: clearly / plausible but uncertain / not supported / cannot be assessed",
    "Correction appropriate: yes / partly / no, and why",
    "Uncertain: what remains open (camera, occlusion, refraction, one cycle, tracking)?",
]


def plain(x):
    k, v = next(iter(x.items()))
    if k == "mapValue":
        return {a: plain(b) for a, b in v.get("fields", {}).items()}
    if k == "arrayValue":
        return [plain(y) for y in v.get("values", [])]
    if k == "integerValue":
        return int(v)
    return None if k == "nullValue" else v


def strip(cap, frames: list[dict], path: Path, cols: int = 3) -> None:
    tiles = []
    for f in frames:
        cap.set(cv2.CAP_PROP_POS_FRAMES, int(f["frame_index"]))
        ok, img = cap.read()
        if not ok:
            continue
        h, w = img.shape[:2]
        x0, y0, x1, y1 = f.get("crop") or [0, 0, 1, 1]
        img = img[round(y0 * h) : round(y1 * h), round(x0 * w) : round(x1 * w)]
        img = cv2.resize(img, (768, 432))
        label = f"{f['id']}  t={f['t_s']:.2f}s  cycle {f.get('cycle')}  {f.get('phase') or ''}"
        cv2.putText(img, label, (10, 28), cv2.FONT_HERSHEY_SIMPLEX, 0.75, (255, 255, 255), 2)
        tiles.append(img)
    if not tiles:
        return
    while len(tiles) % cols:
        tiles.append(np.zeros_like(tiles[0]))
    rows = [np.hstack(tiles[k : k + cols]) for k in range(0, len(tiles), cols)]
    cv2.imwrite(str(path), np.vstack(rows), [cv2.IMWRITE_JPEG_QUALITY, 88])


def marks(m: dict) -> str:
    """One mark of the model's (advice 1.9) in a line: the frame, its points, its callout."""
    points = ", ".join(p["name"] for p in m.get("points") or [])
    regions = f" + {len(m['regions'])} line/area" if m.get("regions") else ""
    return f'{m["frame"]}: {points or "no point"}{regions} — "{m.get("callout") or ""}"'


def main(folder: Path, video: Path) -> None:
    stored = json.loads((folder / "stored.json").read_text())
    advice = {k: plain(v) for k, v in stored["advice"]["documents"][0]["fields"].items()}
    analysis = {k: plain(v) for k, v in stored["analyses"]["documents"][0]["fields"].items()}
    frames = {f["id"]: f for f in (advice.get("visual") or {}).get("frames") or []}
    out = folder / "review"
    out.mkdir(exist_ok=True)
    cap = cv2.VideoCapture(str(video))
    lines = [
        "# Review worksheet",
        "",
        f"Advice {advice.get('advice_version')}, prompt {advice.get('prompt_version')}, "
        f"model {advice.get('model')}; analysis schema {analysis.get('schema_version')}, "
        f"engine {analysis.get('engine_version')}. {len(frames)} frames were sent.",
        "",
        "The model's confidence is not evidence. Answer from the frames and the numbers.",
        "",
        "## Measurements",
        "",
    ]
    for m in analysis.get("metrics") or []:
        lines.append(
            f"- {m['key']} ({m.get('domain')}): {m.get('value')} {m.get('unit')}, "
            f"{m.get('status')}{' — ' + m['reason'] if m.get('reason') else ''}"
        )
    for s in advice.get("suggestions") or []:
        cited = [frames[i] for i in s.get("visual_frames") or [] if i in frames]
        strip(cap, cited, out / f"{s['id']}_frames.jpg")
        listed = ", ".join(f"{f['id']} ({f['t_s']:.2f} s)" for f in cited) or "none"
        a = s.get("assessment") or {}
        lines += [
            "",
            f"## {s['id']} · {s.get('domain')} · {s['title']}",
            "",
            f"- Source: {s.get('evidence_source')}; body part: {s.get('body_part')}; "
            f"pattern: {s.get('pattern')}; claim cycles: {s.get('claim_cycles')}",
            f"- Frames: {listed} — see `{s['id']}_frames.jpg`",
            f"- Measurement links: {s.get('measurement_links') or 'none'}",
            f"- Comparison: {(s.get('comparison') or {}).get('label')} "
            f"({s.get('comparison_role')}, focus {s.get('focus_cycles')})",
            f"- Assessment (code): {a.get('visibility')}, {a.get('visual_strength')}, "
            f"{a.get('measurement')}, {a.get('interpretation')}",
            "- Model's marks (advice 1.9): "
            + ("; ".join(marks(m) for m in s.get("annotations") or []) or "none")
            + " (check each point against the frame: is it on that body part?)",
            f"- Noticed: {s['noticed']}",
            f"- Try this: {s['try_this']}",
            f"- Drill: {s.get('drill_name')} — {s.get('drill_how')}",
            "",
        ]
        lines += [f"{k + 1}. {q}\n   - " for k, q in enumerate(QUESTIONS)]
    for r in advice.get("area_review") or []:
        cited = [frames[i] for i in r.get("frames") or [] if i in frames]
        strip(cap, cited, out / f"area_{r['area']}.jpg")
        lines += [
            "",
            f"## Area: {r['area']} ({r.get('visibility')})",
            "",
            f"- Reported: {r.get('seen') or '(nothing)'}",
            f"- Frames: {', '.join(r.get('frames') or []) or 'none'} — see `area_{r['area']}.jpg`",
            "",
        ]
        lines += [f"{k + 1}. {q}\n   - " for k, q in enumerate(QUESTIONS)]
    for n in advice.get("noted") or []:
        c = n.get("comparison") or {}
        lines += [
            "",
            f"## {n['id']} · observation by code · {n['title']}",
            "",
            f"- {c.get('summary')}",
            "- Is the difference visible in the frames shown on the page? Is it the swimmer or "
            "the tracking?",
            "   - ",
        ]
    cap.release()
    (out / "WORKSHEET.md").write_text("\n".join(lines) + "\n")
    print(f"wrote {out}")


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
