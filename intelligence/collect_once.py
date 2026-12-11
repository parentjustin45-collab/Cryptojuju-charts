"""Manual single pass only. Never uses owner or guardian credentials."""
import argparse
import os
import sys
import psycopg
import collector as c
from postgres_memory import persist, fetch_payload
from admission import check_file

def connect_runtime(dsn, expected):
    if expected not in ("cji_pilot","cryptojuju_tv_momentum_pilot_db"):
        raise RuntimeError("Unreviewed database")
    conn=psycopg.connect(dsn,autocommit=True,connect_timeout=5,
        options="-c statement_timeout=5000 -c lock_timeout=1000 -c idle_in_transaction_session_timeout=30000",
        application_name="cji_collect_once")
    try:
        row=conn.execute("""SELECT current_database(),current_user,
          pg_has_role(current_user,'cji_collector','USAGE'),
          NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls
          FROM pg_roles WHERE rolname=current_user""").fetchone()
        if row != (expected,"cji_ingest_login",True,True):
            raise RuntimeError("Dedicated collector login required")
        if conn.execute("SELECT pg_database_size(current_database())").fetchone()[0]>=7_000_000_000:
            raise RuntimeError("Storage safety threshold")
        return conn
    except Exception:
        conn.close()
        raise

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--expected-database",required=True)
    p.add_argument("--source",choices=[*c.SOURCES,"all"],default="all")
    p.add_argument("--approved-manual-run",action="store_true")
    a=p.parse_args()
    if not a.approved_manual_run:
        p.error("Explicit manual-run approval required")
    production=a.expected_database != 'cji_pilot'
    snapshot=os.environ.get('CJI_ADMISSION_SNAPSHOT')
    if production:
        if a.source=='all':
            p.error('Production manual runs admit one source only')
        decision=check_file(snapshot)
        if decision!='ADMIT_ONE_SOURCE':
            print('CJI deferred: '+decision)
            return 75
    failed=False
    try:
        with connect_runtime(os.environ["CJI_INGEST_DSN"],a.expected_database) as conn:
            for source in c.SOURCES if a.source=="all" else [a.source]:
                if production:
                    decision=check_file(snapshot)
                    if decision!='ADMIT_ONE_SOURCE':
                        print('CJI deferred: '+decision)
                        return 75
                try:
                    seen,added=persist(conn,source,lambda:fetch_payload(source))
                    print(f"{source}: seen={seen}, inserted={added}")
                except Exception as exc:
                    failed=True
                    print(f"{source}: {type(exc).__name__}",file=sys.stderr)
    except Exception:
        print("CJI runtime blocked",file=sys.stderr)
        return 1
    return int(failed)

if __name__=="__main__":
    raise SystemExit(main())
