"""CJI-001: standalone, manual RSS ingestion pilot. Python 3.10+."""
import argparse
import sqlite3
import sys
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

SOURCES = {
    "fed": "https://www.federalreserve.gov/feeds/press_monetary.xml",
    "boc": "https://www.bankofcanada.ca/content_type/press-releases/feed/",
}
LIMIT = 2_000_000

def now():
    return datetime.now(timezone.utc).isoformat()

def published_utc(raw):
    if not raw:
        return None
    try:
        dt = parsedate_to_datetime(raw)
        return dt.astimezone(timezone.utc).isoformat() if dt.tzinfo else None
    except (ValueError, TypeError, OverflowError):
        return None

def connect(path):
    db = sqlite3.connect(path)
    db.execute("""CREATE TABLE IF NOT EXISTS events (
      source TEXT NOT NULL, url TEXT NOT NULL, title TEXT NOT NULL,
      published_raw TEXT, published_utc TEXT, first_seen_utc TEXT NOT NULL,
      PRIMARY KEY (source, url))""")
    return db

def ingest(db, source, payload, observed):
    if len(payload) > LIMIT or b"<!DOCTYPE" in payload.upper() or b"<!ENTITY" in payload.upper():
        raise ValueError("Oversized or unsafe XML")
    root = ET.fromstring(payload)
    channel = root.find("channel")
    if channel is None:
        raise ValueError("Expected RSS channel")
    seen = added = 0
    with db:
        for item in channel.findall("item"):
            title = (item.findtext("title") or "").strip()
            url = (item.findtext("link") or "").strip()
            if not title or urlsplit(url).scheme != "https" or not urlsplit(url).hostname:
                continue
            raw = (item.findtext("pubDate") or "").strip()
            seen += 1
            cur = db.execute("""INSERT INTO events VALUES (?, ?, ?, ?, ?, ?)
              ON CONFLICT(source, url) DO NOTHING""",
              (source, url, title, raw or None, published_utc(raw), observed))
            added += cur.rowcount
    return seen, added

def collect(db, source):
    req = Request(SOURCES[source], headers={"User-Agent": "CryptoJujuIntelligence/0.1 (RSS pilot)"})
    with urlopen(req, timeout=20) as response:
        payload = response.read(LIMIT + 1)
    return ingest(db, source, payload, now())

def self_test():
    payload = b"""<rss><channel><item><title>Test rate decision</title>
      <link>https://example.org/decision</link>
      <pubDate>Thu, 10 Dec 2026 14:00:00 GMT</pubDate>
      </item><item><title>Missing date</title><link>https://example.org/second</link></item>
      </channel></rss>"""
    with connect(":memory:") as db:
        assert ingest(db, "fixture", payload, "2026-12-10T15:00:00+00:00") == (2, 2)
        assert ingest(db, "fixture", payload, "2026-12-10T16:00:00+00:00") == (2, 0)
        rows = db.execute("SELECT published_utc, first_seen_utc FROM events ORDER BY url").fetchall()
        assert rows == [("2026-12-10T14:00:00+00:00", "2026-12-10T15:00:00+00:00"),
                        (None, "2026-12-10T15:00:00+00:00")]
        try:
            ingest(db, "fixture", b"<!DOCTYPE rss><rss/>", now())
        except ValueError:
            pass
        else:
            raise AssertionError("unsafe XML was accepted")
    print("CJI self-test passed")

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db", help="Explicit local SQLite file; never use production DB")
    parser.add_argument("--source", choices=[*SOURCES, "all"], default="all")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        self_test()
        return 0
    if not args.db:
        parser.error("--db is required for network collection")
    failed = False
    db = connect(args.db)
    try:
        for source in SOURCES if args.source == "all" else [args.source]:
            try:
                seen, added = collect(db, source)
                print(f"{source}: valid={seen}, inserted={added}, duplicates={seen-added}")
            except Exception as exc:
                failed = True
                print(f"{source}: ERROR {exc}", file=sys.stderr)
    finally:
        db.close()
    return int(failed)

if __name__ == "__main__":
    raise SystemExit(main())
