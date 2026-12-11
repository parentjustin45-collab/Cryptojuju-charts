"""One-time CJI schema installer. Owner session only; never use backup credentials."""
import argparse
import json
import os
from pathlib import Path
import psycopg

ROOT = Path(__file__).parent / "postgres"
PILOT_GUARD = """ IF current_database() <> 'cji_pilot' THEN
   RAISE EXCEPTION 'Pilot migration refuses non-pilot database';
 END IF;
"""
class DryRunRollback(Exception):
    pass

def migration_body(path):
    sql = path.read_text()
    begin, end = sql.index("BEGIN;"), sql.rindex("COMMIT;")
    return sql[begin+len("BEGIN;"):end]

def install(conn, expected, apply=False):
    # Connection identity must be independently verified by the operator.
    if conn.execute("SELECT current_database()").fetchone()[0] != expected:
        raise RuntimeError("Unexpected database")
    if expected not in ("cji_pilot", "cryptojuju_tv_momentum_pilot_db"):
        raise RuntimeError("Unreviewed database")
    result = {}
    try:
        with conn.transaction():
            conn.execute("SET LOCAL statement_timeout='15s'")
            conn.execute("SET LOCAL lock_timeout='2s'")
            conn.execute("SELECT pg_advisory_xact_lock(hashtext('cji-install-v1'))")
            if conn.execute("SELECT EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='cji') OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('cji_collector','cji_reader','cji_ingest_login'))").fetchone()[0]:
                raise RuntimeError("CJI schema or role already exists; review, do not overwrite")
            db_bytes = conn.execute("SELECT pg_database_size(current_database())").fetchone()[0]
            if db_bytes >= 7_000_000_000:
                raise RuntimeError("Logical storage threshold reached")
            conn.execute(migration_body(ROOT / "001_memory.sql"))
            permissions = migration_body(ROOT / "002_permissions.sql")
            if permissions.count(PILOT_GUARD) != 1:
                raise RuntimeError("Unexpected permissions migration")
            conn.execute(permissions.replace(PILOT_GUARD, ""))
            count = conn.execute("SELECT count(*) FROM information_schema.tables WHERE table_schema='cji' AND table_type='BASE TABLE'").fetchone()[0]
            if count != 4:
                raise RuntimeError("Unexpected table count")
            # No login or secret creation; an independently audited runtime login is a later step.
            result = {"database_bytes_before":db_bytes,"tables":count,
                      "group_roles":2,"runtime_login_created":False,"applied":apply}
            if not apply:
                raise DryRunRollback()
    except DryRunRollback:
        pass
    return result

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--expected-database", required=True)
    parser.add_argument("--apply", action="store_true", help="Commit DDL; default rehearses and rolls back")
    args = parser.parse_args()
    with psycopg.connect(os.environ["CJI_INSTALL_DSN"], autocommit=True, connect_timeout=5) as conn:
        print(json.dumps(install(conn,args.expected_database,args.apply)))

if __name__ == "__main__":
    main()
