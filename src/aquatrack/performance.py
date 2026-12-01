"""Swim performance: what the swimmer entered about a completed swim (distance and time), from a
video upload or from a swim logged without a video (Phase 10G).

Everything here is the swimmer's own entry and plain arithmetic on it. Nothing is estimated from
a video, a pose or a model: the clip's length is never a swim time and the pose's stroke cycles
are never a stroke count (a clip may show part of the swim). A logged swim starts no job and
calls no model; it is one document in `swim_logs`, written by the backend only.

Comparison is by the swim itself: same stroke, same distance, same purpose (sprint / endurance /
technique, or none given) and the same pool length where swims name different ones. A camera plays no part in it. Technique
measurements keep their own comparison (`analysis/comparison.py`).
"""

# ruff: noqa: E501

import re
import uuid
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from typing import Any

from aquatrack.api.store import VideoRecord, swim_type

SWIM_LOGS = "swim_logs"
PERFORMANCE_VERSION = "1.0"

STROKES = ("Freestyle", "Backstroke", "Breaststroke", "Butterfly")
POOL_LENGTHS = ("25 m", "50 m", "25 yd")
PURPOSE_TEXT = {"sprint": "Sprint", "endurance": "Endurance", "technique": "Technique"}

# What a completed swim may be. A choice to refuse typing errors, not a judgement of anyone:
# a distance from 10 m to 10 km, and a pace between 40 s and 15 min per 100 m (faster than
# 40 s per 100 m is faster than world records over any distance).
MIN_DISTANCE_M = 10.0
MAX_DISTANCE_M = 10_000.0
MIN_PACE_S = 40.0
MAX_PACE_S = 900.0
MAX_TIME_S = 6 * 3600.0
MAX_STROKES = 20_000
MAX_NOTE = 500


class PerformanceError(Exception):
    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


def parse_time(value: Any) -> float:
    """A swim time in seconds from "31.80", "1:05.20", "1:02:03.5" or a number of seconds.
    Anything else is refused, never guessed at."""
    if isinstance(value, bool):
        raise PerformanceError(422, "Enter the time like 48.20 or 1:05.20.")
    if isinstance(value, (int, float)):
        seconds = float(value)
    elif isinstance(value, str):
        text = value.strip()
        parts = text.split(":")
        if not text or len(parts) > 3 or not re.fullmatch(r"\d+(\.\d{1,2})?", parts[-1]):
            raise PerformanceError(422, "Enter the time like 48.20 or 1:05.20.")
        if any(not p.isdigit() for p in parts[:-1]):
            raise PerformanceError(422, "Enter the time like 48.20 or 1:05.20.")
        if len(parts) > 1 and float(parts[-1]) >= 60:
            raise PerformanceError(422, "Seconds after a colon must be under 60.")
        if len(parts) == 3 and int(parts[1]) >= 60:
            raise PerformanceError(422, "Minutes after the hours must be under 60.")
        seconds = 0.0
        for p in parts:
            seconds = seconds * 60 + float(p)
    else:
        raise PerformanceError(422, "Enter the time like 48.20 or 1:05.20.")
    if not seconds > 0 or seconds > MAX_TIME_S:
        raise PerformanceError(422, "Enter a swim time above zero.")
    return round(seconds, 2)


def parse_distance(value: Any) -> float:
    if isinstance(value, bool):
        raise PerformanceError(422, "Enter the distance in meters.")
    if isinstance(value, str):
        text = value.strip().lower().removesuffix("m").strip()
        try:
            value = float(text)
        except ValueError:
            raise PerformanceError(422, "Enter the distance in meters.") from None
    if not isinstance(value, (int, float)):
        raise PerformanceError(422, "Enter the distance in meters.")
    d = float(value)
    if not MIN_DISTANCE_M <= d <= MAX_DISTANCE_M:
        raise PerformanceError(422, "Enter a distance from 10 m to 10,000 m.")
    return round(d, 1)


def pace_per_100(distance_m: float, time_s: float) -> float:
    """Seconds per 100 m: time × 100 / distance."""
    return round(time_s * 100.0 / distance_m, 2)


def distance_per_stroke(distance_m: float, stroke_count: int | None) -> float | None:
    """Meters per arm stroke, from a stroke count the swimmer gave for the same swim. None
    without one: never from the pose's cycles of a clip."""
    if not stroke_count or stroke_count <= 0:
        return None
    return round(distance_m / stroke_count, 2)


def check(distance_m: float, time_s: float) -> None:
    pace = pace_per_100(distance_m, time_s)
    if not MIN_PACE_S <= pace <= MAX_PACE_S:
        raise PerformanceError(
            422,
            "That time doesn't fit that distance (it would be "
            f"{format_pace(pace)} per 100 m). Check both.",
        )


def format_pace(seconds: float) -> str:
    m, s = divmod(round(seconds, 1), 60)
    return f"{int(m)}:{s:04.1f}"


def _stroke_count(value: Any) -> int | None:
    if value in (None, ""):
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float, str)):
        raise PerformanceError(422, "Enter the stroke count as a whole number.")
    try:
        n = float(value)
    except ValueError:
        raise PerformanceError(422, "Enter the stroke count as a whole number.") from None
    if n != int(n) or not 1 <= n <= MAX_STROKES:
        raise PerformanceError(422, "Enter the stroke count as a whole number above zero.")
    return int(n)


def _choice(value: Any, allowed: tuple[str, ...], what: str) -> str:
    if value in (None, ""):
        return ""
    if value not in allowed:
        raise PerformanceError(422, f"Choose a {what} from the list.")
    return str(value)


def _purpose(value: Any) -> str:
    if value in (None, ""):
        return ""
    if not swim_type(value):
        raise PerformanceError(422, "Choose a purpose from the list.")
    return swim_type(value)


def _date(value: Any, today: date) -> str:
    if value in (None, ""):
        return today.isoformat()
    try:
        d = date.fromisoformat(str(value))
    except ValueError:
        raise PerformanceError(422, "Enter the date as YYYY-MM-DD.") from None
    # The date is the swimmer's local calendar day, which can be a day ahead of the server's
    # UTC day (Korea is UTC+9): only a day beyond that is in the future everywhere.
    if d > today + timedelta(days=1):
        raise PerformanceError(422, "The swim date can't be in the future.")
    return d.isoformat()


def clean_log(body: dict, today: date | None = None) -> dict:
    """The fields of a logged swim, checked. Distance and time are required; the rest is
    optional and left out (never filled in) when not given."""
    if not isinstance(body, dict):
        raise PerformanceError(422, "Send the swim as a JSON object.")
    if body.get("distance_m") in (None, "") or body.get("time") in (None, ""):
        raise PerformanceError(422, "Enter both the distance and the time.")
    distance = parse_distance(body.get("distance_m"))
    time_s = parse_time(body.get("time"))
    check(distance, time_s)
    note = body.get("notes") or ""
    if not isinstance(note, str) or len(note) > MAX_NOTE:
        raise PerformanceError(422, f"Keep the notes under {MAX_NOTE} characters.")
    return {
        "date": _date(body.get("date"), today or datetime.now(UTC).date()),
        "distance_m": distance,
        "time_s": time_s,
        "pace_s_per_100m": pace_per_100(distance, time_s),
        "stroke": _choice(body.get("stroke"), STROKES, "stroke"),
        "purpose": _purpose(body.get("purpose")),
        "pool_length": _choice(body.get("pool_length"), POOL_LENGTHS, "pool length"),
        "stroke_count": _stroke_count(body.get("stroke_count")),
        "notes": note.strip(),
    }


def _now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def create_log(store, uid: str, body: dict) -> dict:
    """Save a swim logged without a video. One document; no job, no model, no file."""
    fields = clean_log(body)
    log_id = uuid.uuid4().hex[:20]
    now = _now()
    doc = {
        "id": log_id,
        "uid": uid,
        "kind": "swim_log",
        "version": PERFORMANCE_VERSION,
        **fields,
        "created_at": now,
        "updated_at": now,
    }
    store.set_doc(SWIM_LOGS, log_id, doc)
    return doc


def _own(store, uid: str, log_id: str) -> dict:
    doc = store.get_doc(SWIM_LOGS, log_id)
    if doc is None or doc.get("uid") != uid:
        raise PerformanceError(404, "Swim not found.")  # someone else's reads as missing
    return doc


def get_log(store, uid: str, log_id: str) -> dict:
    return _own(store, uid, log_id)


def update_log(store, uid: str, log_id: str, body: dict) -> dict:
    stored = _own(store, uid, log_id)
    fields = clean_log(body)
    doc = {**stored, **fields, "updated_at": _now()}
    store.set_doc(SWIM_LOGS, log_id, doc)
    return doc


def delete_log(store, uid: str, log_id: str) -> dict:
    _own(store, uid, log_id)
    store.delete_doc(SWIM_LOGS, log_id)
    return {"deleted": True}


def list_logs(store, uid: str) -> list[dict]:
    return sorted(
        (d for d in store.list_docs(SWIM_LOGS, uid) if d.get("uid") == uid),
        key=lambda d: (str(d.get("date", "")), str(d.get("created_at", ""))),
    )


# ---------- one list of performance records, and the groups that may share a line ----------


@dataclass
class Record:
    id: str
    source: str  # "video" or "log"
    date: str
    stroke: str
    distance_m: float
    time_s: float
    pace: float
    purpose: str = ""
    pool_length: str = ""
    stroke_count: int | None = None
    distance_per_stroke: float | None = None
    rhythm: float | None = None  # a video's rhythm variation, only when it passed its checks
    rhythm_series: str = ""  # the technique series it belongs to (camera, clip, effort)
    label: str = ""  # file name of a video, "" for a logged swim
    saved_at: str = ""  # when it was added: orders swims of the same day
    extra: dict[str, Any] = field(default_factory=dict)

    def base(self) -> str:
        return "|".join([self.stroke, f"{self.distance_m:g}", self.purpose])


def from_log(doc: dict) -> Record | None:
    try:
        d, t = float(doc["distance_m"]), float(doc["time_s"])
    except (KeyError, TypeError, ValueError):
        return None
    if d <= 0 or t <= 0:
        return None
    count = doc.get("stroke_count") if isinstance(doc.get("stroke_count"), int) else None
    return Record(
        id=str(doc.get("id", "")),
        source="log",
        date=str(doc.get("date", "")),
        stroke=str(doc.get("stroke", "")),
        distance_m=d,
        time_s=t,
        pace=pace_per_100(d, t),
        purpose=str(doc.get("purpose", "")),
        pool_length=str(doc.get("pool_length", "")),
        stroke_count=count,
        distance_per_stroke=distance_per_stroke(d, count),
        saved_at=str(doc.get("created_at", "")),
    )


def from_video(v: VideoRecord) -> Record | None:
    """A video's own entry of the swim, when it has one (uploads from Phase 10G on). An older
    upload's clip distance and optional time are not read as a completed swim: they were not
    asked for as one."""
    p = v.performance
    if not p.get("distance_m") or not p.get("time_s"):
        return None
    d, t = float(p["distance_m"]), float(p["time_s"])
    count = p.get("stroke_count") if isinstance(p.get("stroke_count"), int) else None
    return Record(
        id=v.id,
        source="video",
        date=v.session_date or v.created_at[:10],
        stroke=v.session.stroke,
        distance_m=d,
        time_s=t,
        pace=pace_per_100(d, t),
        purpose=v.session.swim_type,
        pool_length=v.session.pool_length,
        stroke_count=count,
        distance_per_stroke=distance_per_stroke(d, count),
        label=v.file_name,
        saved_at=v.created_at,
    )


def group_label(r: Record, pool: str) -> str:
    parts = [f"{r.distance_m:g} m", r.stroke or "Any stroke"]
    if r.purpose:
        parts.append(PURPOSE_TEXT.get(r.purpose, r.purpose))
    if pool:
        parts.append(f"{pool} pool")
    return " · ".join(parts)


def _split_by_pool(rs: list[Record]) -> list[tuple[str, list[Record]]]:
    """Pool length matters (turns), but often isn't given. Swims that name different pools are
    kept apart; a swim with no pool given joins the one pool the others name, and stays on its
    own when they name several."""
    pools = sorted({r.pool_length for r in rs if r.pool_length})
    if len(pools) <= 1:
        return [(pools[0] if pools else "", rs)]
    out = [(p, [r for r in rs if r.pool_length == p]) for p in pools]
    unknown = [r for r in rs if not r.pool_length]
    return out + ([("", unknown)] if unknown else [])


def build(records: list[Record]) -> dict:
    """Records grouped by the swim (stroke, distance, purpose, pool). Only one group's records
    share a line; nothing is converted between distances or purposes. Within a group the rhythm
    line keeps to one technique series (the existing camera, clip and effort checks)."""
    by_swim: dict[str, list[Record]] = {}
    for r in sorted(records, key=lambda r: (r.date, r.saved_at, r.id)):
        by_swim.setdefault(r.base(), []).append(r)
    groups = [
        (f"{base}|{pool}", pool, rs)
        for base, all_rs in by_swim.items()
        for pool, rs in _split_by_pool(all_rs)
    ]
    out = []
    for key, pool, rs in groups:
        series_counts: dict[str, int] = {}
        for r in rs:
            if r.rhythm is not None and r.rhythm_series:
                series_counts[r.rhythm_series] = series_counts.get(r.rhythm_series, 0) + 1
        rhythm_series = max(series_counts, key=lambda k: series_counts[k]) if series_counts else ""
        out.append(
            {
                "key": key,
                "label": group_label(rs[0], pool),
                "stroke": rs[0].stroke,
                "distance_m": rs[0].distance_m,
                "purpose": rs[0].purpose,
                "pool_length": pool,
                "latest": rs[-1].date,
                "records": [
                    {
                        "id": r.id,
                        "source": r.source,
                        "date": r.date,
                        "time_s": r.time_s,
                        "pace": r.pace,
                        "stroke_count": r.stroke_count,
                        "distance_per_stroke": r.distance_per_stroke,
                        "rhythm": r.rhythm if r.rhythm_series == rhythm_series else None,
                        "label": r.label,
                    }
                    for r in rs
                ],
                "rhythm_left_out": sum(
                    1 for r in rs if r.rhythm is not None and r.rhythm_series != rhythm_series
                ),
            }
        )
    # The group to open first: the one with the most swims, then the most recent.
    out.sort(key=lambda g: (len(g["records"]), g["latest"]), reverse=True)
    return {"version": PERFORMANCE_VERSION, "groups": out}
