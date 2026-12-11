import unittest
from datetime import datetime,timezone,timedelta
from render_telemetry import metric_pairs,backup_state
NOW=datetime(2026,12,11,23,10,tzinfo=timezone.utc)
R="srv-fixture"
def series(instance,value,age=0):
    return {"labels":[{"field":"resource","value":R},{"field":"instance","value":instance}],"unit":"cpu",
      "values":[{"timestamp":(NOW-timedelta(seconds=age)).isoformat(),"value":value}]}
def metrics(usage,limits):
    return {"metrics":[{"type":"cpu_usage","data":usage},{"type":"cpu_limit","data":limits}]}
def event(kind,age=0,status=None):
    return {"type":"cron_job_run_"+kind,"timestamp":(NOW-timedelta(seconds=age)).isoformat(),
      "details":{"cronJobRunId":"fixture","status":status}}
class Tests(unittest.TestCase):
    def test_multiple_instances(self):
        r=metric_pairs(metrics([series("a",.1),series("b",.4,60)],[series("b",.5),series("a",.5)]),"cpu",NOW,R)
        self.assertEqual(r["usage"]/r["limit"],.8)
        self.assertEqual(r["observed_at"],(NOW-timedelta(seconds=60)).isoformat())
    def test_mismatched(self):
        self.assertIsNone(metric_pairs(metrics([series("a",.1)],[series("b",.5)]),"cpu",NOW,R))
    def test_stale_and_skew(self):
        for age in (91,301,-1):
            self.assertIsNone(metric_pairs(metrics([series("a",.1,age)],[series("a",.5)]),"cpu",NOW,R))
    def test_missing_and_invalid(self):
        for cap in (0,None,float("nan")):
            self.assertIsNone(metric_pairs(metrics([series("a",.1)],[series("a",cap)]),"cpu",NOW,R))
        self.assertIsNone(metric_pairs(metrics([],[]),"cpu",NOW,R))
    def test_backup_active(self):
        self.assertTrue(backup_state([event("started")],NOW.isoformat(),NOW)["backup_active"])
    def test_backup_finished(self):
        self.assertFalse(backup_state([event("ended",0,"successful"),event("started",60)],NOW.isoformat(),NOW)["backup_active"])
    def test_backup_unknown(self):
        for events in ([],[event("ended",0,"unknown")],[event("started",-1)]):
            self.assertIsNone(backup_state(events,NOW.isoformat(),NOW))
        self.assertIsNone(backup_state([event("started")],(NOW-timedelta(seconds=301)).isoformat(),NOW))
if __name__=="__main__":
    unittest.main(verbosity=2)
