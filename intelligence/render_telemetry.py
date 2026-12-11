"""Normalize Render connector responses for shadow observations. No network or DB writes."""
import math
from telemetry_bridge import stamp, fresh

def labels(series):
    return tuple(sorted((x["field"],x["value"]) for x in series["labels"]))

def latest(series,now):
    points=series["values"]
    if not points:
        raise ValueError("No measurements")
    point=max(points,key=lambda p:stamp(p["timestamp"]))
    record={"observed_at":point["timestamp"],"value":point["value"]}
    fresh(record,now)
    v=record["value"]
    if type(v) not in (int,float) or not math.isfinite(v) or v<0:
        raise ValueError("Invalid measurement")
    return record

def metric_pairs(response,kind,now,resource):
    """Match usage/limit by full labels; missing/stale series must not admit work."""
    try:
        entries={m["type"]:m["data"] for m in response["metrics"]}
        result={}
        for suffix in ("usage","limit"):
            series=entries[kind+"_"+suffix]
            mapped={}
            for s in series:
                key=labels(s)
                if dict(key).get("resource")!=resource or key in mapped:
                    return None
                mapped[key]=s
            result[suffix]=mapped
        if not result["usage"] or set(result["usage"])!=set(result["limit"]):
            return None
        pairs=[]
        for key,s in result["usage"].items():
            l=result["limit"][key]
            if s["unit"]!=l["unit"] or s["unit"]!=("cpu" if kind=="cpu" else "bytes"):
                return None
            u=latest(s,now);cap=latest(l,now)
            if cap["value"]<=0 or abs((stamp(u["observed_at"])-stamp(cap["observed_at"])).total_seconds())>90:
                return None
            pairs.append({"observed_at":min(stamp(u["observed_at"]),stamp(cap["observed_at"])).isoformat(),
                          "usage":u["value"],"limit":cap["value"]})
        # Preserve worst utilization and oldest timestamp across instances.
        worst=max(pairs,key=lambda p:p["usage"]/p["limit"])
        return {**worst,"observed_at":min(stamp(p["observed_at"]) for p in pairs).isoformat()}
    except (KeyError,TypeError,ValueError,AttributeError,OverflowError):
        return None

def backup_state(events,checked_at,now):
    """An authoritative successful event query is required; errors/empty are unknown."""
    try:
        fresh({"observed_at":checked_at},now)
        relevant=[e for e in events if e["type"] in ("cron_job_run_started","cron_job_run_ended")]
        if not relevant:
            return None
        last=max(relevant,key=lambda e:stamp(e["timestamp"]))
        if stamp(last["timestamp"])>stamp(checked_at):
            return None
        run=last["details"]["cronJobRunId"]
        if not isinstance(run,str) or not run:
            return None
        if last["type"]=="cron_job_run_ended" and last["details"]["status"] not in ("successful","failed","canceled","cancelled"):
            return None
        return {"observed_at":checked_at,"backup_active":last["type"]=="cron_job_run_started"}
    except (KeyError,TypeError,ValueError,AttributeError):
        return None
