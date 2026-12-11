"""Admission policy for a bounded CJI collection. No scheduler or cloud API calls."""
import json
import math
from datetime import datetime, timezone
from pathlib import Path

MAX_AGE_SECONDS = 300
RAM_LIMIT = 0.70
CPU_LIMIT = 0.60
STORAGE_LIMIT = 7_000_000_000
MAX_SNAPSHOT_BYTES = 8192

def decide(snapshot, now=None):
    """All fields must come from a trusted internal sampler, not a public request."""
    now = now or datetime.now(timezone.utc)
    if not isinstance(snapshot, dict) or snapshot.get("protocol") != "CJI_ADMISSION_V1":
        return "UNKNOWN_TELEMETRY"
    try:
        observed = datetime.fromisoformat(snapshot["observed_at"].replace("Z","+00:00"))
        age = (now-observed).total_seconds()
        if not 0 <= age <= MAX_AGE_SECONDS:
            return "STALE_TELEMETRY"
    except (KeyError, TypeError, ValueError, AttributeError):
        return "UNKNOWN_TELEMETRY"
    for key in ("charts_priority_pending","backup_active"):
        if type(snapshot.get(key)) is not bool:
            return "UNKNOWN_TELEMETRY"
    if snapshot["charts_priority_pending"]:
        return "CHARTS_PRIORITY"
    if snapshot["backup_active"]:
        return "BACKUP_ACTIVE"
    # Existing guardian schedule 07:00 UTC. Additional fixed buffer; actual job
    # status is still mandatory because a backup can run outside this window.
    utc = now.astimezone(timezone.utc)
    minute = utc.hour*60+utc.minute
    if 415 <= minute < 475:
        return "BACKUP_WINDOW"
    for key,limit in (("api_ram_ratio",RAM_LIMIT),("db_ram_ratio",RAM_LIMIT),
                      ("api_cpu_ratio",CPU_LIMIT),("db_cpu_ratio",CPU_LIMIT)):
        v=snapshot.get(key)
        if type(v) not in (int,float) or not math.isfinite(v) or v<0:
            return "UNKNOWN_TELEMETRY"
        if v>=limit:
            return "RESOURCE_PRESSURE"
    size=snapshot.get("db_bytes")
    if type(size) is not int or size<0:
        return "UNKNOWN_TELEMETRY"
    if size>=STORAGE_LIMIT:
        return "STORAGE_THRESHOLD"
    return "ADMIT_ONE_SOURCE"

def load_snapshot(path):
    try:
        with Path(path).open("rb") as f:
            raw=f.read(MAX_SNAPSHOT_BYTES+1)
        if len(raw)>MAX_SNAPSHOT_BYTES:
            return None
        return json.loads(raw)
    except (OSError,ValueError,TypeError):
        return None

def check_file(path,now=None):
    return decide(load_snapshot(path),now) if path else "UNKNOWN_TELEMETRY"
