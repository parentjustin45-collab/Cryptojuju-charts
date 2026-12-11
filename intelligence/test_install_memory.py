import os
import psycopg
from install_memory import install

def exists(conn):
    return conn.execute("SELECT EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='cji') OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname='cji_collector')").fetchone()[0]

with psycopg.connect(os.environ["CJI_INSTALL_DSN"], autocommit=True) as conn:
    assert conn.execute("SELECT current_database()").fetchone()[0] == "cji_pilot"
    conn.execute("CREATE SCHEMA charts_fixture")
    conn.execute("CREATE TABLE charts_fixture.keep(id integer)")
    conn.execute("INSERT INTO charts_fixture.keep VALUES (42)")
    try:
        install(conn,"wrong_database",True)
    except RuntimeError as e:
        assert str(e) == "Unexpected database"
    else:
        raise AssertionError("wrong database accepted")
    report = install(conn,"cji_pilot")
    assert report["tables"] == 4 and not report["applied"] and not exists(conn)
    report = install(conn,"cji_pilot",True)
    assert report["tables"] == 4 and report["applied"] and exists(conn)
    assert conn.execute("SELECT count(*) FROM cji.sources").fetchone()[0] == 2
    assert conn.execute("SELECT id FROM charts_fixture.keep").fetchone()[0] == 42
    try:
        install(conn,"cji_pilot",True)
    except RuntimeError as e:
        assert "already exists" in str(e)
    else:
        raise AssertionError("collision not rejected")
    assert conn.execute("SELECT count(*) FROM pg_roles WHERE rolname IN ('cji_collector','cji_reader') AND rolcanlogin").fetchone()[0] == 0
    print("CJI INSTALL PASS: wrong database rejected, dry-run rolled back, four tables committed, Charts fixture unchanged, collision rejected, no runtime login",flush=True)
