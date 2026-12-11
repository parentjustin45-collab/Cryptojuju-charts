"""Disposable PostgreSQL role tests only. No production access."""
from pathlib import Path
from psycopg.errors import InsufficientPrivilege
from postgres_memory import connect_pilot, persist
from test_postgres_memory import rss, valet

def denied(conn, sql):
    try:
        with conn.transaction():
            conn.execute(sql)
    except InsufficientPrivilege:
        return
    raise AssertionError("Unexpected permission: " + sql)

def main():
    with connect_pilot() as conn:
        base = Path(__file__).parent / "postgres"
        conn.execute((base / "001_memory.sql").read_text())
        conn.execute((base / "002_permissions.sql").read_text())
        conn.execute((base / "002_permissions.sql").read_text())
        conn.execute("CREATE SCHEMA IF NOT EXISTS charts_private_fixture")
        conn.execute("CREATE TABLE IF NOT EXISTS charts_private_fixture.secret_fixture(id int)")
        conn.execute("REVOKE ALL ON SCHEMA charts_private_fixture FROM PUBLIC")
        conn.execute("SET statement_timeout='30s'")
        conn.execute("SET lock_timeout='3s'")
        conn.execute("SET ROLE cji_collector")
        assert persist(conn,"fed",lambda:rss("Role test")) == (1,1)
        assert persist(conn,"fed",lambda:rss("Role test")) == (1,0)
        assert persist(conn,"boc",lambda:valet("2.5")) == (1,1)
        denied(conn,"DELETE FROM cji.event_versions")
        denied(conn,"UPDATE cji.observation_versions SET value=0")
        denied(conn,"UPDATE cji.sources SET approved_recurring=true")
        denied(conn,"UPDATE cji.collection_runs SET source_id='fed'")
        denied(conn,"CREATE TABLE cji.forbidden(id int)")
        denied(conn,"SELECT * FROM charts_private_fixture.secret_fixture")
        conn.execute("RESET ROLE")
        conn.execute("SET ROLE cji_reader")
        assert conn.execute("SELECT count(*) FROM cji.event_versions").fetchone()[0] == 1
        assert conn.execute("SELECT count(*) FROM cji.observation_versions").fetchone()[0] == 1
        denied(conn,"INSERT INTO cji.collection_runs(source_id) VALUES ('fed')")
        denied(conn,"UPDATE cji.collection_runs SET status='error'")
        denied(conn,"DELETE FROM cji.event_versions")
        denied(conn,"SELECT * FROM charts_private_fixture.secret_fixture")
        denied(conn,"CREATE TABLE cji.forbidden(id int)")
        conn.execute("RESET ROLE")
        print("CJI permissions PASS: collector writes/replay, reader reads, 11 forbidden operations rejected",flush=True)

if __name__ == "__main__":
    main()
