"""Run exclusively against the disposable cji_pilot database."""
import json
from pathlib import Path
from postgres_memory import connect_pilot, persist, fetch_payload

def valet(value):
    return json.dumps({"seriesDetail":{"V39079":{}},
        "observations":[{"d":"1900-01-01","V39079":{"v":value}}]}).encode()

def rss(title):
    return f"""<rss><channel><item><title>{title}</title>
      <link>https://example.org/cji-fixture</link>
      <pubDate>Fri, 11 Dec 2026 09:00:00 GMT</pubDate>
      </item></channel></rss>""".encode()

def main():
    with connect_pilot() as conn:
        schema = (Path(__file__).parent / "postgres/001_memory.sql").read_text()
        conn.execute(schema)
        conn.execute(schema)  # repeatable migration
        assert persist(conn,"fed",lambda:rss("A")) == (1,1)
        assert persist(conn,"fed",lambda:rss("A")) == (1,0)
        assert persist(conn,"fed",lambda:rss("B")) == (1,1)
        assert persist(conn,"fed",lambda:rss("A")) == (1,1)
        assert conn.execute("SELECT title FROM cji.event_versions ORDER BY version_id").fetchall() == [("A",),("B",),("A",)]
        for value,expected in [("2.50",1),("2.5",0),("2.75",1),("2.5",1)]:
            assert persist(conn,"boc",lambda:valet(value)) == (1,expected)
        assert [float(r[0]) for r in conn.execute("SELECT value FROM cji.observation_versions ORDER BY version_id")] == [2.5,2.75,2.5]
        try:
            persist(conn,"fed",lambda:b"invalid xml")
        except Exception:
            pass
        else:
            raise AssertionError("invalid payload accepted")
        assert conn.execute("SELECT count(*) FROM cji.collection_runs WHERE status='error'").fetchone()[0] == 1
        assert conn.execute("SELECT count(*) FROM cji.event_versions").fetchone()[0] == 3
        print("CJI PostgreSQL fixtures PASS: migration replay, zero duplicate inserts, A-B-A revisions, error audit", flush=True)
    # Reconnect: data must survive connection closure.
    with connect_pilot() as conn:
        assert conn.execute("SELECT count(*) FROM cji.observation_versions").fetchone()[0] == 3
        for source in ("fed","boc"):
            payload = fetch_payload(source)
            first = persist(conn,source,lambda:payload)
            replay = persist(conn,source,lambda:payload)
            print(f"{source}: first={first}, replay={replay}",flush=True)
            assert first[1] > 0 and replay == (first[0],0)
        assert conn.execute("SELECT count(*) FROM cji.collection_runs WHERE status='running'").fetchone()[0] == 0
        print("CJI PostgreSQL live persistence and reconnect PASS",flush=True)

if __name__ == "__main__":
    main()
