"""CJI-003 PostgreSQL adapter: explicitly restricted to cji_pilot."""
import argparse
import os
import sqlite3
import sys
from contextlib import closing
from urllib.request import Request, urlopen

import psycopg
import collector as c

def fetch_payload(source):
    with urlopen(Request(c.SOURCES[source], headers={
        "User-Agent": "CryptoJujuIntelligence/0.1 (pilot validation)"
    }), timeout=20) as response:
        return response.read(c.LIMIT + 1)

def persist(conn, source, payload_loader):
    # Each run is audited even if collection/validation fails.
    with conn.transaction():
        run_id = conn.execute(
            "INSERT INTO cji.collection_runs(source_id) VALUES (%s) RETURNING run_id",
            (source,)).fetchone()[0]
    try:
        with conn.transaction():
            # Serialize per source, including the fetch, to avoid out-of-order revisions.
            conn.execute("SELECT pg_advisory_xact_lock(hashtext(%s),hashtext(%s))",
                         ("cji-memory-v1", source))
            payload = payload_loader()
            observed = c.now()
            with closing(c.connect(":memory:")) as stage:
                if source == "boc":
                    seen, _ = c.ingest_valet(stage, payload, observed)
                    rows = stage.execute("SELECT series,observation_date,value,unit,source_url FROM observations").fetchall()
                    # Conflicting values for a single date in the same response are ambiguous.
                    if len({(r[0],r[1]) for r in rows}) != len(rows):
                        raise ValueError("Conflicting observations in one response")
                    added = 0
                    for series, date, value, unit, url in rows:
                        cur = conn.execute("""
                          INSERT INTO cji.observation_versions
                          (source_id,series,observation_date,value,unit,source_url,observed_at,run_id)
                          SELECT %s,%s,%s,%s,%s,%s,%s,%s
                          WHERE NOT EXISTS (
                            SELECT 1 FROM (
                              SELECT value,unit,source_url FROM cji.observation_versions
                              WHERE source_id=%s AND series=%s AND observation_date=%s
                              ORDER BY version_id DESC LIMIT 1
                            ) latest WHERE value=%s::numeric AND unit=%s AND source_url=%s
                          )""",(source,series,date,value,unit,url,observed,run_id,
                                 source,series,date,value,unit,url))
                        added += cur.rowcount
                else:
                    seen, _ = c.ingest(stage, source, payload, observed)
                    rows = stage.execute("SELECT url,title,published_raw,published_utc FROM events").fetchall()
                    added = 0
                    for url,title,raw,published in rows:
                        cur = conn.execute("""
                          INSERT INTO cji.event_versions
                          (source_id,url,title,published_raw,published_utc,observed_at,run_id)
                          SELECT %s,%s,%s,%s,%s,%s,%s
                          WHERE NOT EXISTS (
                            SELECT 1 FROM (
                              SELECT title,published_raw,published_utc FROM cji.event_versions
                              WHERE source_id=%s AND url=%s
                              ORDER BY version_id DESC LIMIT 1
                            ) latest WHERE title=%s
                              AND published_raw IS NOT DISTINCT FROM %s::text
                              AND published_utc IS NOT DISTINCT FROM %s::timestamptz
                          )""",(source,url,title,raw,published,observed,run_id,
                                 source,url,title,raw,published))
                        added += cur.rowcount
                if not rows:
                    raise ValueError("No valid records")
            conn.execute("""UPDATE cji.collection_runs SET status='success',
              finished_at=clock_timestamp(), seen=%s, inserted=%s WHERE run_id=%s""",
              (seen,added,run_id))
        return seen,added
    except Exception as exc:
        with conn.transaction():
            conn.execute("""UPDATE cji.collection_runs SET status='error',
              finished_at=clock_timestamp(), error_message=%s WHERE run_id=%s""",
              (type(exc).__name__,run_id))
        raise

def connect_pilot():
    conn = psycopg.connect(os.environ["CJI_PILOT_DSN"], autocommit=True,
                           connect_timeout=5)
    if conn.execute("SELECT current_database()").fetchone()[0] != "cji_pilot":
        conn.close()
        raise RuntimeError("Pilot adapter refuses non-pilot databases")
    return conn

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", choices=["fed","boc","all"], default="all")
    args = parser.parse_args()
    failed = False
    with connect_pilot() as conn:
        for source in c.SOURCES if args.source == "all" else [args.source]:
            try:
                seen, added = persist(conn, source, lambda: fetch_payload(source))
                print(f"{source}: seen={seen}, inserted={added}")
            except Exception as exc:
                failed = True
                print(f"{source}: {type(exc).__name__}", file=sys.stderr)
    return int(failed)

if __name__ == "__main__":
    raise SystemExit(main())
