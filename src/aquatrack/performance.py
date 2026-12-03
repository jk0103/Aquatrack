"""Swim performance: what the swimmer entered about a completed swim (distance and time), from a
video upload or from a swim logged without a video (Phase 10G).

Everything here is the swimmer's own entry and plain arithmetic on it. Nothing is estimated from
a video, a pose or a model: the clip's length is never a swim time and the pose's stroke cycles
are never a stroke count (a clip may show part of the swim). A logged swim starts no job and
calls no model; it is one document in `swim_logs`, written by the backend only.

Grouping (Phase 10J): the swim distance, the stroke and the purpose (sprint / endurance /
technique practice), exactly as the swimmer entered them, and nothing else: not the time, the
stroke rate, the camera, the pool, the tracking grade or the analysis. The same key groups the
technique trends (`analysis/comparison.build_progress`). A swim missing one of the three is not
put in any group; it is listed with what is missing, for the swimmer to add.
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
PURPOSE_TEXT = {"sprint": "Sprint", "endurance": "Endurance", "technique": "Technique practice"}
PERFORMANCE_GROUPING = "distance-stroke-purpose"  # Phase 10J
NO_DISTANCE = "Swim distance not recorded"
NO_PURPOSE = "Purpose not specified"
NO_STROKE = "Stroke not recorded"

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


def swim_distance(value: Any) -> float | None:
    """A recorded swim distance in meters, the same number however it was written (50, 50.0,
    "50", "50 m"), or None when there is none. Never from a clip."""
    if isinstance(value, bool) or value in (None, ""):
        return None
    if isinstance(value, str):
        value = value.strip().lower().removesuffix("m").strip()
    try:
        d = float(value)
    except (TypeError, ValueError):
        return None
    return round(d, 1) if d > 0 and d == d and d != float("inf") else None


def stroke_name(value: Any) -> str:
    """One of STROKES, whatever its case; "" otherwise."""
    text = str(value or "").strip().lower()
    return next((s for s in STROKES if s.lower() == text), "")


def missing(distance_m: float | None, stroke: str, purpose: str) -> list[str]:
    """Which of the three grouping entries a swim lacks (Phase 10J)."""
    out = []
    if distance_m is None:
        out.append(NO_DISTANCE)
    if not stroke_name(stroke):
        out.append(NO_STROKE)
    if not swim_type(purpose):
        out.append(NO_PURPOSE)
    return out


def group_key(distance_m: Any, stroke: Any, purpose: Any) -> str | None:
    """The group a swim belongs to: its swim distance, stroke and purpose as entered, or None
    when one is missing. Stable: 50, 50.0 and "50 m" give the same key."""
    d, st, pu = swim_distance(distance_m), stroke_name(stroke), swim_type(purpose)
    if d is None or not st or not pu:
        return None
    return f"{d:g}|{st}|{pu}"


def group_name(distance_m: float, stroke: str, purpose: str) -> str:
    """ "50 m · Freestyle · Sprint" """
    return " · ".join([f"{distance_m:g} m", stroke_name(stroke), PURPOSE_TEXT[swim_type(purpose)]])


def _choice(value: Any, allowed: tuple[str, ...], what: str) -> str:
    if value in (None, ""):
        return ""
    if value not in allowed:
        raise PerformanceError(422, f"Choose a {what} from the list.")
    return str(value)


def _purpose(value: Any) -> str:
    """Required since Phase 10J: Sprint, Endurance or Technique practice, chosen by the swimmer.
    Nothing is assumed when it is missing."""
    if not swim_type(value):
        raise PerformanceError(422, "Choose a purpose: Sprint, Endurance or Technique practice.")
    return swim_type(value)


def _stroke(value: Any) -> str:
    if not stroke_name(value) or value not in STROKES:
        raise PerformanceError(422, "Choose a stroke from the list.")
    return str(value)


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
    """The fields of a logged swim, checked. Distance, time, stroke and purpose are required (the
    last two since Phase 10J: they place the swim in its group); the rest is optional and left
    out (never filled in) when not given. Only new entries and edits are checked this way; a
    stored swim is read as it is."""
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
        "stroke": _stroke(body.get("stroke")),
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
    distance_m: float | None  # the swim distance as entered; None when it never was
    time_s: float | None  # the swim time as entered; None when it never was
    pace: float | None  # only from a distance and a time both entered for this swim
    purpose: str = ""
    pool_length: str = ""
    stroke_count: int | None = None
    distance_per_stroke: float | None = None
    rhythm: float | None = None  # a video's rhythm variation, only when it passed its checks
    label: str = ""  # file name of a video, "" for a logged swim
    saved_at: str = ""  # when it was added: orders swims of the same day
    extra: dict[str, Any] = field(default_factory=dict)

    def key(self) -> str | None:
        return group_key(self.distance_m, self.stroke, self.purpose)

    def missing(self) -> list[str]:
        return missing(self.distance_m, self.stroke, self.purpose)


def _positive(value: Any) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    v = float(value)
    return v if v > 0 and v == v and v != float("inf") else None


def from_log(doc: dict) -> Record | None:
    d, t = swim_distance(doc.get("distance_m")), _positive(doc.get("time_s"))
    if d is None or t is None:
        return None  # a logged swim always had both; anything else is not a swim
    count = doc.get("stroke_count") if isinstance(doc.get("stroke_count"), int) else None
    return Record(
        id=str(doc.get("id", "")),
        source="log",
        date=str(doc.get("date", "")),
        stroke=stroke_name(doc.get("stroke")),
        distance_m=d,
        time_s=t,
        pace=pace_per_100(d, t),
        purpose=swim_type(doc.get("purpose")),
        pool_length=str(doc.get("pool_length", "")),
        stroke_count=count,
        distance_per_stroke=distance_per_stroke(d, count),
        saved_at=str(doc.get("created_at", "")),
    )


def from_video(v: VideoRecord) -> Record:
    """A video as a swim: its swim distance, time, stroke and purpose as the swimmer entered
    them (at upload, or added later). An older upload's clip distance ("Distance shown in the
    clip") and the clip's length are never read as the swim's."""
    d, t = v.swim_distance_m, v.swim_time_s
    count = v.performance.get("stroke_count")
    count = count if isinstance(count, int) else None
    return Record(
        id=v.id,
        source="video",
        date=v.session_date or v.created_at[:10],
        stroke=stroke_name(v.session.stroke),
        distance_m=d,
        time_s=t,
        pace=pace_per_100(d, t) if d and t else None,
        purpose=v.session.swim_type,
        pool_length=v.session.pool_length,
        stroke_count=count,
        distance_per_stroke=distance_per_stroke(d, count) if d else None,
        label=v.file_name,
        saved_at=v.created_at,
    )


def _row(r: Record) -> dict:
    return {
        "id": r.id,
        "source": r.source,
        "date": r.date,
        "time_s": r.time_s,
        "pace": r.pace,
        "stroke_count": r.stroke_count,
        "distance_per_stroke": r.distance_per_stroke,
        "rhythm": r.rhythm,
        "label": r.label,
        "pool_length": r.pool_length,
    }


def build(records: list[Record]) -> dict:
    """Records grouped by swim distance, stroke and purpose (Phase 10J), each group oldest
    first. Within a group each measurement has a point only where that swim has the value: a
    logged swim never has a rhythm, a swim without a counted stroke has no distance per stroke.
    A swim missing one of the three entries is in no group; it is listed with what is missing."""
    by_key: dict[str, list[Record]] = {}
    incomplete = []
    for r in sorted(records, key=lambda r: (r.date, r.saved_at, r.id)):
        key = r.key()
        if key is None:
            incomplete.append(r)
        else:
            by_key.setdefault(key, []).append(r)
    out = []
    for key, rs in by_key.items():
        first = rs[0]
        out.append(
            {
                "key": key,
                "label": group_name(first.distance_m, first.stroke, first.purpose),
                "stroke": first.stroke,
                "distance_m": first.distance_m,
                "purpose": first.purpose,
                "latest": rs[-1].date,
                "records": [_row(r) for r in rs],
                "rhythm_left_out": 0,  # kept for earlier pages; nothing is left out since 10J
            }
        )
    # The group to open first: the one with the most swims, then the most recent.
    out.sort(key=lambda g: (len(g["records"]), g["latest"]), reverse=True)
    return {
        "version": PERFORMANCE_VERSION,
        "grouping": PERFORMANCE_GROUPING,
        "groups": out,
        "incomplete": [
            {
                **_row(r),
                "stroke": r.stroke,
                "distance_m": r.distance_m,
                "purpose": r.purpose,
                "missing": r.missing(),
            }
            for r in incomplete
        ],
    }
