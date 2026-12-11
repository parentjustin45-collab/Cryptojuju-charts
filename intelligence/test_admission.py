import unittest
from unittest.mock import patch
from collect_once import main as collect_main
import tempfile
import json
from datetime import datetime, timezone, timedelta
from pathlib import Path
from admission import decide, check_file, MAX_SNAPSHOT_BYTES

NOW=datetime(2026,12,11,14,0,tzinfo=timezone.utc)
def sample(now=NOW,**kw):
    return dict(protocol="CJI_ADMISSION_V1",observed_at=now.isoformat(),
      charts_priority_pending=False,backup_active=False,api_ram_ratio=.2,
      db_ram_ratio=.4,api_cpu_ratio=.01,db_cpu_ratio=.11,
      db_bytes=3_672_291_007)|kw

class AdmissionTests(unittest.TestCase):
    def test_healthy(self):
        self.assertEqual(decide(sample(),NOW),"ADMIT_ONE_SOURCE")
    def test_priority(self):
        self.assertEqual(decide(sample(charts_priority_pending=True),NOW),"CHARTS_PRIORITY")
    def test_backup(self):
        self.assertEqual(decide(sample(backup_active=True),NOW),"BACKUP_ACTIVE")
        for h,m in [(6,55),(7,0),(7,54)]:
            t=NOW.replace(hour=h,minute=m)
            self.assertEqual(decide(sample(t),t),"BACKUP_WINDOW")
        t=NOW.replace(hour=7,minute=55)
        self.assertEqual(decide(sample(t),t),"ADMIT_ONE_SOURCE")
    def test_pressure(self):
        for key,limit in [("api_ram_ratio",.7),("db_ram_ratio",.7),("api_cpu_ratio",.6),("db_cpu_ratio",.6)]:
            with self.subTest(key=key):
                self.assertEqual(decide(sample(**{key:limit}),NOW),"RESOURCE_PRESSURE")
    def test_storage(self):
        self.assertEqual(decide(sample(db_bytes=7_000_000_000),NOW),"STORAGE_THRESHOLD")
    def test_stale_future(self):
        for t in [NOW-timedelta(seconds=301),NOW+timedelta(seconds=1)]:
            self.assertEqual(decide(sample(t),NOW),"STALE_TELEMETRY")
    def test_unknown(self):
        for v in [None,{},sample(api_cpu_ratio=None),sample(db_ram_ratio=float('nan')),
                  sample(api_ram_ratio=-1),sample(backup_active="false"),
                  sample(db_bytes=True),sample(observed_at="invalid")]:
            self.assertEqual(decide(v,NOW),"UNKNOWN_TELEMETRY")
        x=sample();del x["db_cpu_ratio"]
        self.assertEqual(decide(x,NOW),"UNKNOWN_TELEMETRY")
    def test_production_deferred_before_db_connection(self):
        with patch("sys.argv",["collect_once","--expected-database","cryptojuju_tv_momentum_pilot_db","--source","fed","--approved-manual-run"]), patch("collect_once.check_file",return_value="RESOURCE_PRESSURE"), patch("collect_once.connect_runtime") as connect:
            self.assertEqual(collect_main(),75)
            connect.assert_not_called()
    def test_production_rejects_multi_source(self):
        with patch("sys.argv",["collect_once","--expected-database","cryptojuju_tv_momentum_pilot_db","--source","all","--approved-manual-run"]), patch("collect_once.connect_runtime") as connect:
            with self.assertRaises(SystemExit):
                collect_main()
            connect.assert_not_called()
    def test_file(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"snapshot.json"
            self.assertEqual(check_file(p,NOW),"UNKNOWN_TELEMETRY")
            p.write_text(json.dumps(sample()))
            self.assertEqual(check_file(p,NOW),"ADMIT_ONE_SOURCE")
            p.write_text("{"+"x"*MAX_SNAPSHOT_BYTES)
            self.assertEqual(check_file(p,NOW),"UNKNOWN_TELEMETRY")

if __name__=="__main__":
    unittest.main(verbosity=2)
