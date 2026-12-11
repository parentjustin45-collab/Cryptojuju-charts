import copy
import json
import tempfile
import unittest
from datetime import datetime,timezone,timedelta
from pathlib import Path
from admission import check_file,decide
from telemetry_bridge import build,publish

NOW=datetime(2026,12,11,23,2,tzinfo=timezone.utc)
def metric(usage,limit,offset=0):
    return {"observed_at":(NOW-timedelta(seconds=offset)).isoformat(),"usage":usage,"limit":limit}
def fixture():
    return {"protocol":"CJI_TELEMETRY_V1",
      "foreman":{"version":"CJ_L6_FOREMAN_SHADOW_V1","mode":"OBSERVATION_ONLY",
        "sample":{"sampleMs":int((NOW-timedelta(seconds=20)).timestamp()*1000)},
        "storage":{"dbBytes":3699971775,"thresholdBytes":7000000000},
        "queues":[{"id":"bitunix_expansion","due":715}]},
      "api_ram":metric(100,512),"api_cpu":metric(.01,.5),
      "db_ram":metric(115,256),"db_cpu":metric(.03,.1,60),
      "scheduler":{"observed_at":NOW.isoformat(),"charts_priority_pending":False},
      "backup":{"observed_at":NOW.isoformat(),"backup_active":False}}
class BridgeTests(unittest.TestCase):
    def test_oldest_measurement_governs(self):
        s=build(fixture(),NOW)
        self.assertEqual(s["observed_at"],(NOW-timedelta(seconds=60)).isoformat())
        self.assertEqual(decide(s,NOW),"ADMIT_ONE_SOURCE")
        self.assertEqual(decide(s,NOW+timedelta(seconds=241)),"STALE_TELEMETRY")
    def test_backlog_not_lease(self):
        x=fixture();del x["scheduler"]
        self.assertIsNone(build(x,NOW))
    def test_no_backup_evidence(self):
        x=fixture();del x["backup"]
        self.assertIsNone(build(x,NOW))
    def test_missing_cpu_and_bad_limits(self):
        for key,val in [("usage",None),("usage",float("nan")),("limit",0),("limit",True)]:
            x=fixture();x["api_cpu"][key]=val
            self.assertIsNone(build(x,NOW))
    def test_stale_each_input(self):
        for k in ("api_ram","api_cpu","db_ram","db_cpu","scheduler","backup"):
            x=fixture();x[k]["observed_at"]=(NOW-timedelta(seconds=301)).isoformat()
            self.assertIsNone(build(x,NOW))
    def test_priority_and_backup(self):
        x=fixture();x["scheduler"]["charts_priority_pending"]=True
        self.assertEqual(decide(build(x,NOW),NOW),"CHARTS_PRIORITY")
        x=fixture();x["backup"]["backup_active"]=True
        self.assertEqual(decide(build(x,NOW),NOW),"BACKUP_ACTIVE")
    def test_storage_and_mode(self):
        x=fixture();x["foreman"]["storage"]["dbBytes"]=7000000000
        self.assertEqual(decide(build(x,NOW),NOW),"STORAGE_THRESHOLD")
        x["foreman"]["mode"]="EXECUTION"
        self.assertIsNone(build(x,NOW))
    def test_invalid_publish_revokes_previous(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"admission.json"
            self.assertEqual(publish(p,fixture(),NOW),"ADMIT_ONE_SOURCE")
            self.assertEqual(check_file(p,NOW),"ADMIT_ONE_SOURCE")
            x=fixture();del x["db_cpu"]
            self.assertEqual(publish(p,x,NOW),"UNKNOWN_TELEMETRY")
            self.assertIsNone(json.loads(p.read_text()))
            self.assertEqual(check_file(p,NOW),"UNKNOWN_TELEMETRY")
if __name__=="__main__":
    unittest.main(verbosity=2)
