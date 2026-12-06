"""Exercise the normal sync entry point with bare synthetic IDs and no network."""
from pathlib import Path
import runpy
import sqlite3
import unittest
import types
import sys
from unittest.mock import patch

fixture_module = runpy.run_path(str(Path(__file__).with_name("test-huddle-source-coverage.py")))


class PatientSource:
    def __init__(self, answers=None):
        self.answers = answers or {}
        self.lookups = []

    def get(self, endpoint, params=None):
        if endpoint.startswith("/v1/patients/"):
            key = endpoint.rsplit("/", 1)[1]
            self.lookups.append(key)
            status, record = self.answers.get(key, (404, {}))
            return status, {"data":record}, 0
        return 200, {"data":[]}, 0


class GapFill(unittest.TestCase):
    def setUp(self):
        # Reuse the network-denying SQLite and provider-module fixture.
        self.fixture = fixture_module["Coverage"]()
        try:
            self.fixture.setUp()
        finally:
            self.addCleanup(self.fixture.doCleanups)
        self.db = self.fixture.db
        self.sync = self.fixture.sync
        independent = types.ModuleType("ascend_service")
        independent.recompute_month = lambda *args, **kwargs: None
        patch.dict(sys.modules, {"ascend_service": independent}).start()
        self.db.execute("ALTER TABLE insurance_payments ADD COLUMN claim_location_id TEXT")
        self.db.commit()

    def charge(self, key, patient, active=1):
        with self.db:
            self.db.execute("INSERT INTO procedures(id,patient_id,ledger_type,is_active) VALUES(?,?,?,?)",
                            (key,patient,"PatientProcedureLedger",active))

    def test_complete_run_fills_and_commits_then_closes_once(self):
        self.charge("charge-a","401");self.charge("charge-a-duplicate","401")
        self.charge("null-subject",None);self.charge("inactive","inactive",0)
        with self.db:
            self.db.execute("INSERT INTO insurance_claims(id,patient_id,is_active) VALUES('claim','402',1)")
        fake=PatientSource({"401":(200,{"id":"401"}),"402":(200,{"id":"402"})})
        # Count closing of this actual SQLite connection in the ordinary sync invocation.
        lifecycle=[]
        class Tracked(sqlite3.Connection):
            def close(self):
                lifecycle.append("closed"); super().close()
        def make_conn():
            conn=sqlite3.connect(str(self.sync.DB_PATH),factory=Tracked);conn.row_factory=sqlite3.Row;return conn
        with patch.object(self.sync,"get_db",side_effect=make_conn), patch.object(self.sync,"refresh_empty_distributions",return_value={}):
            result=self.sync.sync_all(fake)
        self.assertEqual(result["patient_gap_fill"],{"filled":2,"failed":0,"total_missing":2})
        self.assertEqual(lifecycle,["closed"])
        self.assertEqual(sorted(fake.lookups),["401","402"])
        self.assertEqual(self.db.execute("SELECT count(*) FROM patients").fetchone()[0],2)
        repeat=PatientSource()
        self.assertEqual(self.sync.sync_all(repeat)["patient_gap_fill"],{"filled":0,"failed":0,"total_missing":0})
        self.assertEqual(repeat.lookups,[])

    def test_failure_and_wrong_subject_leave_target_unfilled_until_success(self):
        self.charge("charge","403")
        for answer in [(503,{}),(200,{"id":"404"})]:
            candidate=PatientSource({"403":answer})
            self.assertEqual(self.sync.sync_all(candidate)["patient_gap_fill"],{"filled":0,"failed":1,"total_missing":1})
            self.assertEqual(self.db.execute("SELECT count(*) FROM patients").fetchone()[0],0)
        with self.db:
            self.db.execute("ALTER TABLE patients ADD COLUMN preferred_location_id TEXT")
        candidate=PatientSource({"403":(200,{"id":"403","preferredLocation":{"id":"site-a"}})})
        self.assertEqual(self.sync.sync_all(candidate)["patient_gap_fill"]["filled"],1)
        self.assertEqual(self.db.execute("SELECT preferred_location_id FROM patients").fetchone()[0],"site-a")

    def test_bulk_patient_list_preserves_optional_fields_on_a_repeated_full_run(self):
        with self.db:
            self.db.execute("ALTER TABLE patients ADD COLUMN preferred_location_id TEXT")
            self.db.execute("INSERT INTO patients(id,preferred_location_id) VALUES('406','kept')")
        class ListClient(PatientSource):
            def get(inner, endpoint, params=None):
                if endpoint=="/v1/patients" and not params.get("lastId"):
                    return 200,{"data":[{"id":"406"},{"id":"407","preferredLocation":{"id":"new"}}]},0
                return super().get(endpoint,params)
        client=ListClient()
        self.assertEqual(self.sync.sync_all(client)["patients"],2)
        self.assertEqual(self.sync.sync_all(client)["patients"],0)
        values=[tuple(row) for row in self.db.execute("SELECT id,preferred_location_id FROM patients ORDER BY id")]
        self.assertEqual(values,[("406","kept"),("407","new")])
        self.assertEqual(client.lookups,[])

    def test_row_inserted_by_another_writer_is_preserved(self):
        self.charge("charge","405")
        class Concurrent(PatientSource):
            def get(inner, endpoint, params=None):
                if endpoint == "/v1/patients/405":
                    with self.db:
                        self.db.execute("INSERT INTO patients(id,raw) VALUES('405','{}')")
                    return 200,{"data":{"id":"405","location":{"id":"returned"}}},0
                return super().get(endpoint,params)
        result=self.sync.sync_all(Concurrent())
        self.assertEqual(result["patient_gap_fill"]["failed"],0)
        row=self.db.execute("SELECT location_id,raw FROM patients WHERE id='405'").fetchone()
        self.assertEqual(tuple(row),(None,"{}"))


if __name__ == "__main__":
    unittest.main()
