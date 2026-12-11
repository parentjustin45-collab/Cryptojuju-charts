"""Build admission snapshots from trusted internal evidence; no production writes or network."""
import json
import math
import os
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from admission import MAX_AGE_SECONDS, decide

def stamp(value):
    if not isinstance(value,str):
        raise ValueError("Invalid timestamp")
    t=datetime.fromisoformat(value.replace("Z","+00:00"))
    if t.tzinfo is None:
        raise ValueError("Timezone required")
    return t.astimezone(timezone.utc)

def fresh(record, now):
    t=stamp(record["observed_at"])
    if not 0 <= (now-t).total_seconds() <= MAX_AGE_SECONDS:
        raise ValueError("Stale or future evidence")
    return t

def ratio(record):
    v,limit=record["usage"],record["limit"]
    if any(type(x) not in (int,float) or not math.isfinite(x) for x in (v,limit)) or v<0 or limit<=0:
        raise ValueError("Invalid metric")
    return v/limit

def build(evidence, now=None):
    """Caller must authenticate provenance and supply real scheduler/backup states.
    Oldest underlying timestamp governs snapshot expiry. Backlog is not a lease.
    """
    now=now or datetime.now(timezone.utc)
    try:
        if evidence["protocol"]!="CJI_TELEMETRY_V1":
            return None
        f=evidence["foreman"]
        if f["version"]!="CJ_L6_FOREMAN_SHADOW_V1" or f["mode"]!="OBSERVATION_ONLY":
            return None
        ft=datetime.fromtimestamp(f["sample"]["sampleMs"]/1000,timezone.utc)
        if not 0 <= (now-ft).total_seconds() <= MAX_AGE_SECONDS:
            return None
        storage=f["storage"]
        size=storage["dbBytes"]
        if type(size) is not int or size<0 or storage["thresholdBytes"]!=7_000_000_000:
            return None
        times=[ft]
        out={"protocol":"CJI_ADMISSION_V1","db_bytes":size}
        for key in ("api_ram","api_cpu","db_ram","db_cpu"):
            r=evidence[key]
            times.append(fresh(r,now))
            out[key+"_ratio"]=ratio(r)
        # These values must be reported by the actual scheduler/backup owner,
        # not inferred from absence of a log line or from the queue backlog.
        for field,flag in (("scheduler","charts_priority_pending"),("backup","backup_active")):
            r=evidence[field]
            times.append(fresh(r,now))
            if type(r[flag]) is not bool:
                return None
            out[flag]=r[flag]
        out["observed_at"]=min(times).isoformat()
        return out
    except (KeyError,TypeError,ValueError,OverflowError,OSError,AttributeError):
        return None

def publish(path,evidence,now=None):
    """Atomic local replacement; invalid evidence overwrites prior admission."""
    target=Path(path)
    snapshot=build(evidence,now)
    fd,temp=tempfile.mkstemp(prefix=".cji-admission-",dir=target.parent)
    try:
        with os.fdopen(fd,"w") as f:
            json.dump(snapshot,f,allow_nan=False)
            f.flush()
            os.fsync(f.fileno())
        os.replace(temp,target)
    finally:
        if os.path.exists(temp):
            os.unlink(temp)
    return decide(snapshot,now)
