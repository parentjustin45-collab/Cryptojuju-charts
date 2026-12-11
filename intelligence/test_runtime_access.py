import os
import psycopg
from psycopg.conninfo import make_conninfo
from install_memory import install
from provision_access import provision
from collect_once import connect_runtime
from postgres_memory import persist, fetch_payload

dsn=os.environ["CJI_INSTALL_DSN"]
passwords={"cji_ingest_login":"fixture-ingest-only-"+"x"*32,"cji_readout_login":"fixture-readout-only-"+"y"*32}
def denied(conn, query):
    try:
        conn.execute(query)
    except psycopg.errors.InsufficientPrivilege:
        return
    raise AssertionError("Unexpected access")

with psycopg.connect(dsn,autocommit=True) as owner:
    install(owner,"cji_pilot",True)
    owner.execute("CREATE TABLE public.charts_fixture(id int)")
    owner.execute("INSERT INTO public.charts_fixture VALUES(42)")
    owner.execute("GRANT SELECT ON public.charts_fixture TO PUBLIC")
    try:
        provision(owner,"cji_pilot",passwords,True)
    except RuntimeError as e:
        assert "non-CJI" in str(e)
    else:
        raise AssertionError("PUBLIC grant not detected")
    owner.execute("REVOKE SELECT ON public.charts_fixture FROM PUBLIC")
    assert not provision(owner,"cji_pilot",passwords)["applied"]
    assert owner.execute("SELECT count(*) FROM pg_roles WHERE rolname IN ('cji_ingest_login','cji_readout_login')").fetchone()[0]==0
    assert provision(owner,"cji_pilot",passwords,True)["applied"]
    try:
        connect_runtime(dsn,"cji_pilot")
    except RuntimeError:
        pass
    else:
        raise AssertionError("Owner accepted by runtime")
    with connect_runtime(make_conninfo(dsn,user="cji_ingest_login",password=passwords["cji_ingest_login"]),"cji_pilot") as ingest:
        for source in ("fed","boc"):
            payload=fetch_payload(source)
            first=persist(ingest,source,lambda:payload)
            replay=persist(ingest,source,lambda:payload)
            assert first[1]>0 and replay==(first[0],0)
            print(f"{source}: first={first}; replay={replay}",flush=True)
        denied(ingest,"SELECT * FROM public.charts_fixture")
        denied(ingest,"DELETE FROM cji.event_versions")
    with psycopg.connect(make_conninfo(dsn,user="cji_readout_login",password=passwords["cji_readout_login"]),autocommit=True) as reader:
        assert reader.execute("SELECT count(*) FROM cji.event_versions").fetchone()[0]>0
        assert reader.execute("SELECT count(*) FROM cji.observation_versions").fetchone()[0]>0
        denied(reader,"INSERT INTO cji.collection_runs(source_id) VALUES ('fed')")
        denied(reader,"SELECT * FROM public.charts_fixture")
    assert owner.execute("SELECT id FROM public.charts_fixture").fetchone()[0]==42
print("CJI RUNTIME PASS: PUBLIC grant rejection, rollback, independent logins, real data, replay, denied writes and Charts access",flush=True)
