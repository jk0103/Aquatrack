"""QA demonstration data in a real Firebase project (Phase 10L, owner's approval of 2026-12-03).

Every Firebase user of the project is a test account. This tool copies stored, finished
analyses from one account to the QA demonstration account, so that account can open real
result pages. It runs nothing: no job, no queue, no worker, no model, no AI call.

    export AQUATRACK_QA_SEED=1 P="--project <id> --bucket <bucket>"
    python scripts/qa_demo_seed.py survey $P
    python scripts/qa_demo_seed.py copy $P --plan plan.json > manifest.json
    python scripts/qa_demo_seed.py clean $P --manifest manifest.json

Run it where Google credentials for that project already exist (Cloud Shell's own login);
never with a key file. `survey` only reads. `copy` takes a plan (private, not in git):

    {"uid": "<the QA account's uid>",
     "copies": [{"id": "qademo-1", "source": "<source video id>",
                 "date": "2026-11-20", "time": "10:05",
                 "swimDistanceM": 25, "swimTimeS": 31.4, "swimType": "technique",
                 "stroke": "Freestyle", "strokeCount": 22, "fileName": "..."}]}

Each copy keeps the source's documents exactly (analysis, interpretations, feedback, advice,
frames: values, statuses, versions and their own creation times), with only the owner, the
video id and the Storage paths moved to the copy; the video record also gets the swim the
plan names (distance, time, purpose, the day). Storage objects are copied under the new
owner's paths. Copy ids are fixed by the plan, so running it again rewrites the same copies
and creates nothing new. The manifest it prints lists every document and object it wrote;
`clean` removes exactly those.
"""

import argparse
import json
import os
import sys
from datetime import datetime, timedelta, timezone
from typing import Any

SUBCOLLECTIONS = ("analyses", "interpretations", "feedback", "advice", "frames")
SEOUL = timezone(timedelta(hours=9))


def _clients(project: str, bucket: str):
    from google.cloud import firestore, storage

    return firestore.Client(project=project), storage.Client(project=project).bucket(bucket)


def _moved(value: Any, swaps: list[tuple[str, str]]) -> Any:
    """`value` with every id/path in `swaps` replaced: strings, map keys, lists, nested."""
    if isinstance(value, str):
        for old, new in swaps:
            value = value.replace(old, new)
        return value
    if isinstance(value, dict):
        return {_moved(k, swaps): _moved(v, swaps) for k, v in value.items()}
    if isinstance(value, list):
        return [_moved(v, swaps) for v in value]
    return value  # numbers, booleans, None, timestamps, bytes: as stored


def _versions(db, vid: str, data: dict) -> dict:
    ref = db.collection("videos").document(vid)
    out: dict[str, Any] = {}
    aid = data.get("latestAnalysisId") or ""
    if aid:
        a = ref.collection("analyses").document(aid).get().to_dict() or {}
        metrics = a.get("metrics") or []
        out.update(
            analysis_created=a.get("created_at", ""),
            schema=a.get("schema_version", ""),
            engine=a.get("engine_version", ""),
            pose_source=a.get("pose_source", ""),
            grade=(a.get("quality") or {}).get("grade", ""),
            reliable=sum(m.get("status") == "reliable" for m in metrics),
            limited=sum(m.get("status") == "limited" for m in metrics),
            unavailable=sum(m.get("status") == "unavailable" for m in metrics),
            cycles=len(((a.get("stroke") or {}).get("cycles")) or []),
            session=a.get("session") or {},
        )
    adv = data.get("latestAdviceId") or ""
    if adv:
        d = ref.collection("advice").document(adv).get().to_dict() or {}
        out.update(
            advice_version=d.get("version", d.get("advice_version", "")),
            prompt=d.get("prompt_version", ""),
            advice_status=d.get("status", ""),
            suggestions=len(d.get("suggestions") or []),
            noted=bool(d.get("noted")),
            advice_created=d.get("created_at", ""),
        )
        f = ref.collection("frames").document(f"advice-{adv}").get()
        if f.exists:
            fd = f.to_dict() or {}
            frames = [fr for s in fd.get("suggestions") or [] for fr in s.get("frames") or []]
            frames += fd.get("frames") or []
            out.update(
                frames_version=fd.get("version", ""),
                frames=len(frames),
                thumbs=sum(bool(fr.get("thumb")) for fr in frames),
            )
    out["subdocs"] = {c: len(list(ref.collection(c).list_documents())) for c in SUBCOLLECTIONS}
    return out


def survey(db, bucket) -> None:
    rows = []
    for snap in db.collection("videos").stream():
        d = snap.to_dict() or {}
        row = {
            "id": snap.id,
            "owner": str(d.get("uid", ""))[:6],
            "status": d.get("status", ""),
            "file": d.get("fileName", ""),
            "created": str(d.get("createdAt", ""))[:19],
            "swim": [d.get(k) for k in ("swimDistanceM", "swimTimeS", "swimType", "stroke")],
            "job_keys": sorted((d.get("job") or {}).keys()),
            "image": (d.get("job") or {}).get("image", ""),
            "video_file": bool(d.get("storagePath")) and bucket.blob(d["storagePath"]).exists(),
        }
        if d.get("status") == "ready":
            row.update(_versions(db, snap.id, d))
        rows.append(row)
    rows.sort(key=lambda r: str(r.get("analysis_created") or r["created"]), reverse=True)
    with open("survey.json", "w") as f:
        json.dump(rows, f, indent=1, default=str)
    keys = ("engine", "grade", "reliable", "limited", "advice_version", "prompt")
    keys += ("suggestions", "noted", "frames", "thumbs")
    for r in rows:  # one short line per video (the full rows are in survey.json)
        head = [r["id"], r["owner"], r["status"], str(r.get("analysis_created", ""))[:16]]
        tail = [str(r.get(k, "")) for k in keys] + [str(r["video_file"]), r["file"][:20]]
        print(" ".join(head + tail))


def _seoul_iso(day: str, hhmm: str) -> datetime:
    h, m = (int(x) for x in (hhmm or "10:00").split(":"))
    return datetime.fromisoformat(day).replace(hour=h, minute=m, tzinfo=SEOUL)


def copy(db, bucket, plan: dict) -> dict:
    uid = plan["uid"]
    manifest: dict[str, Any] = {"uid": uid, "copies": []}
    for c in plan["copies"]:
        src = db.collection("videos").document(c["source"]).get()
        if not src.exists:
            raise SystemExit(f"source {c['source']} not found")
        data = src.to_dict() or {}
        if data.get("status") != "ready" or not data.get("latestAnalysisId"):
            raise SystemExit(f"source {c['source']} is not a finished analysis")
        src_uid, src_id, new_id = data["uid"], src.id, c["id"]
        swaps = [
            (f"analysis/{src_uid}/{src_id}/", f"analysis/{uid}/{new_id}/"),
            (f"videos/{src_uid}/{src_id}", f"videos/{uid}/{new_id}"),
            (src_id, new_id),
            (src_uid, uid),
        ]
        done: dict[str, Any] = {
            "id": new_id,
            "source": src_id,
            "source_owner": src_uid[:6],
            "duplicate_of_source": c["source"],
            "changed": {},
            "docs": [],
            "objects": [],
        }
        # Storage first: the record is written last, so a half copy never shows as a result.
        prefixes = [f"analysis/{src_uid}/{src_id}/"]
        paths = [b.name for p in prefixes for b in bucket.list_blobs(prefix=p)]
        if data.get("storagePath") and bucket.blob(data["storagePath"]).exists():
            paths.append(data["storagePath"])
        for path in paths:
            target = _moved(path, swaps)
            blob = bucket.blob(path)
            blob.reload()
            new = bucket.copy_blob(blob, bucket, target)
            token = "firebaseStorageDownloadTokens"  # a fresh one is made for the copy
            meta = {k: v for k, v in (blob.metadata or {}).items() if k != token}
            new.metadata = meta or None
            new.content_type = blob.content_type
            new.patch()
            done["objects"].append(target)
        ref = db.collection("videos").document(new_id)
        for name in SUBCOLLECTIONS:
            for sub in db.collection("videos").document(src_id).collection(name).stream():
                ref.collection(name).document(_moved(sub.id, swaps)).set(
                    _moved(sub.to_dict() or {}, swaps)
                )
                done["docs"].append(f"videos/{new_id}/{name}/{_moved(sub.id, swaps)}")
        record = _moved(data, swaps)
        when = _seoul_iso(c["date"], c.get("time", "10:00"))
        swim = {
            "createdAt": when,
            "sessionDate": c["date"],
            "swimDistanceM": c["swimDistanceM"],
            "swimTimeS": c["swimTimeS"],
            "swimType": c["swimType"],
            "stroke": c.get("stroke", "Freestyle"),
        }
        if c.get("strokeCount"):
            swim["strokeCount"] = int(c["strokeCount"])
        else:
            record.pop("strokeCount", None)
        if c.get("fileName"):
            swim["fileName"] = c["fileName"]
        done["changed"] = {
            k: {"was": data.get(k), "now": v if not isinstance(v, datetime) else v.isoformat()}
            for k, v in swim.items()
        }
        record.update(swim)
        record["status"] = "ready"  # as stored at the source; never queued
        ref.set(record)
        done["docs"].append(f"videos/{new_id}")
        manifest["copies"].append(done)
    return manifest


def clean(db, bucket, manifest: dict) -> None:
    for c in manifest["copies"]:
        for path in c["objects"]:
            b = bucket.blob(path)
            if b.exists():
                b.delete()
        for doc in sorted(c["docs"], key=lambda p: -p.count("/")):  # record last
            db.document(doc).delete()
        print(f"removed {c['id']}: {len(c['docs'])} documents, {len(c['objects'])} objects")


def main() -> None:
    if os.environ.get("AQUATRACK_QA_SEED") != "1":
        raise SystemExit("Set AQUATRACK_QA_SEED=1 to confirm this runs on a real project.")
    p = argparse.ArgumentParser()
    p.add_argument("command", choices=["survey", "copy", "clean"])
    p.add_argument("--project", required=True)
    p.add_argument("--bucket", required=True)
    p.add_argument("--plan")
    p.add_argument("--manifest")
    a = p.parse_args()
    db, bucket = _clients(a.project, a.bucket)
    if a.command == "survey":
        survey(db, bucket)
    elif a.command == "copy":
        manifest = copy(db, bucket, json.load(open(a.plan)))
        json.dump(manifest, sys.stdout, indent=1, default=str)
    else:
        clean(db, bucket, json.load(open(a.manifest)))


if __name__ == "__main__":
    main()
