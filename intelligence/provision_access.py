"""Owner-only CJI access provisioning, dry-run by default; no secrets printed."""
import argparse
import json
import os
import psycopg
from psycopg import sql
from install_memory import DryRunRollback

LOGINS = {"cji_ingest_login": "cji_collector", "cji_readout_login": "cji_reader"}
DATABASES = {"cji_pilot", "cryptojuju_tv_momentum_pilot_db"}

def provision(conn, expected, passwords, apply=False):
    if expected not in DATABASES or conn.execute("SELECT current_database()").fetchone()[0] != expected:
        raise RuntimeError("Unexpected database")
    if set(passwords) != set(LOGINS) or any(len(p)<32 for p in passwords.values()) or len(set(passwords.values())) != 2:
        raise RuntimeError("Separate strong credentials required")
    try:
        with conn.transaction():
            conn.execute("SET LOCAL statement_timeout='15s'")
            conn.execute("SET LOCAL lock_timeout='2s'")
            conn.execute("SELECT pg_advisory_xact_lock(hashtext('cji-install-v1'))")
            for role,group in LOGINS.items():
                if conn.execute("SELECT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=%s)",(role,)).fetchone()[0]:
                    raise RuntimeError("Login already exists; review instead of overwriting")
                safe=conn.execute("""SELECT NOT rolcanlogin AND NOT rolsuper AND NOT rolcreaterole
                    AND NOT rolcreatedb AND NOT rolreplication AND NOT rolbypassrls
                    AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member=r.oid)
                    FROM pg_roles r WHERE rolname=%s""",(group,)).fetchone()
                if not safe or not safe[0]:
                    raise RuntimeError("Unsafe or missing CJI group")
                conn.execute(sql.SQL("CREATE ROLE {} LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 1 PASSWORD {} IN ROLE {}").format(sql.Identifier(role),sql.Literal(passwords[role]),sql.Identifier(group)))
                conn.execute(sql.SQL("ALTER ROLE {} IN DATABASE {} SET statement_timeout='5s'").format(sql.Identifier(role),sql.Identifier(expected)))
                conn.execute(sql.SQL("ALTER ROLE {} IN DATABASE {} SET lock_timeout='1s'").format(sql.Identifier(role),sql.Identifier(expected)))
                # Detect effective table grants outside CJI, including PUBLIC grants.
                outside=conn.execute("""SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
                  WHERE n.nspname NOT IN ('cji','pg_catalog','information_schema')
                    AND left(n.nspname,3) <> 'pg_' AND c.relkind IN ('r','p','v','m','f','S')
                    AND has_schema_privilege(%s,n.oid,'USAGE')
                    AND CASE WHEN c.relkind='S' THEN has_sequence_privilege(%s,c.oid,'USAGE,SELECT,UPDATE')
                        ELSE has_table_privilege(%s,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
                         OR has_any_column_privilege(%s,c.oid,'SELECT,INSERT,UPDATE,REFERENCES') END""",(role,role,role,role)).fetchone()[0]
                if outside:
                    raise RuntimeError("Effective non-CJI data privileges detected")
                if conn.execute("""SELECT count(*) FROM pg_namespace WHERE left(nspname,3) <> 'pg_'
                  AND nspname NOT IN ('information_schema','cji') AND has_schema_privilege(%s,oid,'CREATE')""",(role,)).fetchone()[0]:
                    raise RuntimeError("Effective non-CJI schema creation privilege detected")
            if not apply:
                raise DryRunRollback()
    except DryRunRollback:
        pass
    return {"logins":2,"applied":apply,"secret_output":False}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--expected-database",required=True)
    p.add_argument("--apply",action="store_true")
    a=p.parse_args()
    passwords={"cji_ingest_login":os.environ["CJI_INGEST_PASSWORD"],"cji_readout_login":os.environ["CJI_READOUT_PASSWORD"]}
    try:
        with psycopg.connect(os.environ["CJI_INSTALL_DSN"],autocommit=True,connect_timeout=5) as conn:
            print(json.dumps(provision(conn,a.expected_database,passwords,a.apply)))
    except Exception:
        # Avoid printing server diagnostics that could include a credential-bearing SQL statement.
        raise SystemExit("CJI access provisioning blocked; review owner-side permissions securely")

if __name__=="__main__":
    main()
