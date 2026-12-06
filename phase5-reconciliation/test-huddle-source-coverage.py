"""Offline ordinary Huddle handler and cached-source tests. All rows are synthetic."""
import ast
import contextlib
import datetime as dt
import json
import logging
from pathlib import Path
import socket
import sqlite3
import sys
import tempfile
import types
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
TEMPLATES = ROOT / "recovered-backend/templates/middleware"
LOG = logging.getLogger("synthetic")


def selected(name, names, bindings):
    source = ast.parse((TEMPLATES / (name + ".py.in")).read_text(encoding="utf8"))
    nodes = []
    for item in source.body:
        if getattr(item, "name", None) in names:
            item.decorator_list = []
            nodes.append(item)
        elif isinstance(item, ast.Assign) and any(isinstance(v, ast.Name) and v.id in names for v in item.targets):
            nodes.append(item)
    exec(compile(ast.Module(body=nodes, type_ignores=[]), name, "exec"), bindings)
    return bindings


class Pages:
    def __init__(self, *responses):
        self.responses = iter(responses)

    def get(self, endpoint, params):
        next_page = next(self.responses)
        if isinstance(next_page, Exception):
            raise next_page
        return next_page[0], next_page[1], 0


class Coverage(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.TemporaryDirectory()
        self.addCleanup(self.d.cleanup)
        self.addCleanup(patch.stopall)
        patch.object(socket, "create_connection", side_effect=AssertionError("network disabled")).start()
        patch.object(socket.socket, "connect", side_effect=AssertionError("network disabled")).start()

        client = types.ModuleType("ascend_client")
        client.AscendClient = type("UnusedAscendClient", (), {})
        mirror = types.ModuleType("supabase_service")
        self.audits = []
        for name in ("upsert_patient", "upsert_appointment", "upsert_transaction", "upsert_provider", "upsert_location"):
            setattr(mirror, name, lambda *args, **kwargs: self.fail("Provider mirror must remain disabled"))
        mirror.write_sync_audit = lambda **kwargs: self.audits.append(kwargs["status"])
        patch.dict(sys.modules, {"ascend_client": client, "supabase_service": mirror}).start()
        self.sync = types.ModuleType("sync")
        self.sync.__file__ = str(Path(self.d.name) / "sync.py")
        src = (TEMPLATES / "sync.py.in").read_text(encoding="utf8")
        exec(compile(src, self.sync.__file__, "exec"), self.sync.__dict__)
        self.sync.DB_PATH = Path(self.d.name) / "synthetic.sqlite"
        self.sync.SUPABASE_SYNC_ENABLED = False
        self.sync.PAGE_SIZE = 2
        self.sync.init_db()
        self.db = self.sync.get_db()
        self.addCleanup(self.db.close)
        patch.dict(sys.modules, {"sync": self.sync}).start()
        asc = (TEMPLATES / "ascend_service.py.in").read_text(encoding="utf8")
        # Only reviewed, top-level configuration slots can be replaced in this fixture.
        records = json.loads((ROOT / "recovered-backend/source-manifest.json").read_text(encoding="utf8"))
        empty = {"dict": "{}", "list": "[]", "str": "''", "tuple": "()", "int": "0", "float": "0.0", "set": "set()"}
        for row in records:
            if row.get("file") == "middleware/ascend_service.py" and "marker" in row:
                asc = asc.replace(row["marker"], empty.get(row.get("literal_type"), "None"))
        self.asc = {"__name__": "offline_ascend", "__file__": str(Path(self.d.name) / "service.py")}
        exec(compile(asc, "fixture_ascend_service", "exec"), self.asc)
        self.service = self.asc["AscendService"]()
        self.api = selected("main_candidate", {"_HUDDLE_METRIC_SOURCES","_huddle_source_status","_huddle_observed_amount","_huddle_fetch_actuals","huddle_prefill"}, {
            "get_huddle_cache_status": self.sync.get_huddle_cache_status,
            "verified_huddle_read": self.asc["verified_huddle_read"], "get_service": lambda: self.service,
            "logger": LOG, "datetime": dt.datetime, "timezone": dt.timezone, "ZoneInfo": lambda key: dt.timezone(dt.timedelta(hours=-5)),  # explicit February fixture date
            "Optional": __import__("typing").Optional, "Query": lambda *a, **kw: None,
            "OFFICE_UUID_TO_LOCATION_ID": {"office": "qa-location"}, "_OFFICE_NAMES": {"office":"QA"},
            "_huddle_working_days": lambda *a, **k: [1, 2], "_huddle_month_holidays": lambda *a: [],
            "_FRONT_DESK_CHECKLIST": [], "_BACK_OFFICE_CHECKLIST": [],
            "_sb_query": lambda table, fields: [{"production_goal":60,"collections_goal":40,"new_patients_goal":2}] if table=="goals" else [],
        })

    def fetch(self):
        return self.api["huddle_prefill"]("office", "2026-02-18")

    def scan(self, *results, name="procedures"):
        return self.sync._sync_table(Pages(*results), self.db, "/synthetic", name,
            lambda item: (str(item["id"]), "2026-02-18", 10, "p", "qa-location", "u", "type", 1, "", "{}"))

    def complete_all(self):
        for name in self.sync.HUDDLE_CACHE_SOURCES:
            self.sync._record_cache_scan(self.db, name, 1000, "complete")

    def replace_metric_services(self, monthly=0, today=0):
        self.service.get_production_by_provider = lambda *args: {"netProduction":15, "source":"sqlite", "providers":[]}
        self.service.get_collections_summary = lambda *args: {"totalCollections":0, "source":"sqlite"}
        self.service.get_patients_summary = lambda start,end,location: {"newPatients": today if start==end else monthly,"source":"sqlite"}

    def test_existing_cursor_is_not_a_successful_poll(self):
        with self.db: self.sync._save_sync_state(self.db, "procedures", "previous", 1)
        initial = self.sync.get_huddle_cache_status()["procedures"]
        self.assertEqual(initial["status"], "unknown")
        self.assertIsNotNone(initial["last_page_write_at"])
        data=self.fetch()
        self.assertIsNone(data["sync"]["data_as_of"])
        self.assertIsNone(data["office_totals"]["new_patients"]["actual_today"])
        self.assertEqual(data["sync"]["sources"]["procedures"]["status"],"unknown")

    def test_completed_unchanged_poll_advances_success_without_inventing_write(self):
        self.scan((200, {"data":[]}))
        prior=self.sync.get_huddle_cache_status()["procedures"]
        self.assertEqual(prior["status"],"complete")
        self.assertIsNone(prior["last_page_write_at"])
        self.scan((200, []))
        now=self.sync.get_huddle_cache_status()["procedures"]
        self.assertGreaterEqual(now["last_completed_at"],prior["last_completed_at"])
        self.assertEqual(self.audits,["nodata","nodata"])

    def test_bad_page_after_success_retains_last_complete_and_advances_only_valid_page(self):
        self.scan((200, []))
        before=self.sync.get_huddle_cache_status()["procedures"]["last_completed_at"]
        self.scan((200, {"data":[{"id":"a"},{"id":"b"}]}), (503,{}))
        after=self.sync.get_huddle_cache_status()["procedures"]
        self.assertEqual((after["status"],after["last_completed_at"]),("failed",before))
        self.assertIsNotNone(after["last_page_write_at"])
        self.assertEqual(self.sync._get_last_id(self.db,"procedures"),"b")
        self.scan((200, {"data":[]}))
        self.assertEqual(self.sync.get_huddle_cache_status()["procedures"]["status"],"complete")

    def test_malformed_or_failed_source_never_certifies_empty(self):
        for result in ({}, {"data":None}, "bad", [{"bad":"shape"}]):
            self.scan((200,result))
            state=self.sync.get_huddle_cache_status()["procedures"]
            self.assertEqual((state["status"],state["last_completed_at"]),("failed",None))
        with self.assertRaises(TimeoutError):
            self.scan(TimeoutError("synthetic transport"))
        self.assertEqual(self.sync.get_huddle_cache_status()["procedures"]["status"],"failed")

    def test_repeated_cursor_and_failed_mapper_never_certify_complete(self):
        self.scan((200,[{"id":"a"},{"id":"b"}]), (200,[{"id":"b"}]))
        self.assertEqual(self.sync.get_huddle_cache_status()["procedures"]["status"],"failed")
        self.sync._sync_table(Pages((200,[{"id":"c"}])),self.db,"/synthetic","procedures",lambda item: (1,))
        self.assertEqual(self.sync._get_last_id(self.db,"procedures"),"b")
        self.assertEqual(self.audits[-1],"partial")

    def test_route_propagates_observed_zero_and_derived_unavailable_separately(self):
        self.complete_all()
        self.replace_metric_services(0,0)
        result=self.fetch()
        totals=result["office_totals"]
        self.assertEqual((totals["production"]["actual_mtd"],totals["collections"]["actual_mtd"],totals["collections"]["collection_rate_pct"]),(15,0,0))
        self.assertEqual((totals["new_patients"]["actual_today"],totals["new_patients"]["plus_minus"]),(0,-2))
        self.assertTrue(result["sync"]["data_as_of"].endswith("Z"))
        self.assertEqual(result["sync"]["metrics"]["new_patients_mtd"]["coverage"],"reported")
        self.service.get_production_by_provider=lambda *args: {"netProduction":None,"source":"sqlite"}
        self.service.get_patients_summary=lambda start,end,location: {"newPatients":0, "source":"unavailable" if start==end else "sqlite"}
        result=self.fetch();totals=result["office_totals"]
        self.assertIsNone(totals["production"]["actual_mtd"]);self.assertIsNone(totals["production"]["plus_minus"])
        self.assertEqual(totals["production"]["expected_mtd"],60)
        self.assertEqual(totals["collections"]["actual_mtd"],0);self.assertIsNone(totals["collections"]["collection_rate_pct"])
        self.assertIsNone(totals["new_patients"]["actual_today"]);self.assertEqual(totals["new_patients"]["actual_mtd"],0)
        self.assertIsNone(result["sync"]["data_as_of"]);self.assertIn("New patients today data unavailable",result["warnings"])

    def test_mid_read_change_can_only_invalidate_affected_metrics(self):
        self.complete_all();self.replace_metric_services()
        def changed(*args):
            self.sync._record_cache_scan(self.db,"appointments",2000,"in_progress")
            return {"newPatients":5,"source":"sqlite"}
        self.service.get_patients_summary=changed
        result=self.fetch()
        self.assertEqual(result["sync"]["metrics"]["production_mtd"]["coverage"],"reported")
        self.assertEqual(result["sync"]["metrics"]["new_patients_today"]["coverage"],"unavailable")
        self.assertIsNone(result["sync"]["data_as_of"])
        self.assertIsNotNone(result["sync"]["sources"]["appointments"]["last_complete_scan_at"])

    def test_static_directory_requires_success_and_exhaustion(self):
        # Run the real sync_all entry and stop before any transaction endpoint.
        class EndStatic(Exception):
            pass
        class StaticClient:
            def __init__(self, provider_page):
                self.provider_page = provider_page
            def get(self, endpoint, params):
                if endpoint == "/v1/providers":
                    return 200, self.provider_page, 0
                if endpoint == "/v1/locations":
                    return 200, {"data":[]}, 0
                raise EndStatic
        with self.assertRaises(EndStatic):
            self.sync.sync_all(StaticClient({"data":[]}))
        before = self.sync.get_huddle_cache_status()["providers"]["last_completed_at"]
        with self.assertRaises(EndStatic):
            self.sync.sync_all(StaticClient({"data":[{"id":str(i)} for i in range(500)]}))
        after = self.sync.get_huddle_cache_status()
        self.assertEqual(after["locations"]["status"],"complete")
        self.assertEqual((after["providers"]["status"],after["providers"]["last_completed_at"]),("failed",before))

    def test_concurrent_scan_callers_cannot_interleave(self):
        import threading
        entered, release, second = threading.Event(),threading.Event(),threading.Event()
        def synthetic_scan(tag, connection):
            if tag == "first":
                entered.set()
                if not release.wait(2): raise TimeoutError("first worker fixture timeout")
            else:
                second.set()
        with patch.object(self.sync,"_sync_all_locked",side_effect=synthetic_scan):
            from concurrent.futures import ThreadPoolExecutor
            with ThreadPoolExecutor(2) as pool:
                first=pool.submit(self.sync.sync_all,"first");self.assertTrue(entered.wait(2))
                another=pool.submit(self.sync.sync_all,"second")
                self.assertFalse(second.wait(.05))
                release.set();first.result(timeout=3);another.result(timeout=3);self.assertTrue(second.is_set())

    def test_failed_link_materialization_replays_the_page(self):
        def make_row(item):
            return ("pay","","",0,"","","",0,"","")
        with patch.object(self.sync,"_rebuild_distribution_lines_for_item",side_effect=sqlite3.DatabaseError("synthetic")):
            self.sync._sync_table(Pages((200,[{"id":"pay"}])),self.db,"/synthetic","patient_payments",make_row)
        self.assertFalse(self.sync._get_last_id(self.db,"patient_payments"))
        self.assertEqual(self.sync.get_huddle_cache_status()["patient_payments"]["status"],"failed")
        self.sync._sync_table(Pages((200,[{"id":"pay"}])),self.db,"/synthetic","patient_payments",make_row)
        self.assertEqual(self.sync.get_huddle_cache_status()["patient_payments"]["status"],"complete")

    def test_real_cached_report_helpers_read_confirmed_empty_and_office_scoped_observations(self):
        self.complete_all()
        with self.db:
            # Schema upgrades present on the running cache, separate from its legacy init_db.
            for table in ("procedures","adjustments","patient_payments","insurance_payments"):
                self.db.execute("ALTER TABLE "+table+" ADD COLUMN entry_date TEXT")
        result=self.fetch()
        self.assertTrue(all(m["coverage"]=="reported" for m in result["sync"]["metrics"].values()))
        self.assertEqual(result["office_totals"]["collections"]["actual_mtd"],0.0)
        with self.db:
            for loc, suffix in (("qa-location","own"),("other","other")):
                self.db.execute("INSERT INTO procedures(id,provider_id,patient_id,location_id,entry_date,transaction_date,ledger_type,is_active,amount,raw) VALUES(?,?,?,?,?,?,?,?,?,?)",
                    ("proc-"+suffix,"provider","patient-"+suffix,loc,"2026-02-18","2026-02-18","PatientProcedureLedger",1,25,"{}"))
                self.db.execute("INSERT INTO patient_payments(id,location_id,entry_date,transaction_date,ledger_type,is_active,amount,raw) VALUES(?,?,?,?,?,?,?,?)",
                    ("payment-"+suffix,loc,"2026-02-18","2026-02-18","PatientProcedurePayment",1,-12,"{}"))
                self.db.execute("INSERT INTO appointments(id,patient_id,location_id,start_time) VALUES(?,?,?,?)",
                    ("appointment-"+suffix,"patient-"+suffix,loc,"2026-02-18"))
        result=self.fetch()
        self.assertEqual(result["office_totals"]["production"]["actual_mtd"],25)
        self.assertEqual(result["office_totals"]["collections"]["actual_mtd"],12)
        self.assertEqual(result["office_totals"]["new_patients"]["actual_today"],1)
        self.assertEqual(result["office_totals"]["collections"]["collection_rate_pct"],48)

    def test_actual_patient_query_and_unreadable_cache_do_not_share_fallback(self):
        self.complete_all()
        with self.db:
            self.db.execute("INSERT INTO appointments(id,patient_id,location_id,start_time) VALUES (?,?,?,?)",("ap1","synthetic-1","qa-location","2026-02-05"))
        result=self.fetch()
        self.assertEqual((result["office_totals"]["new_patients"]["actual_mtd"],result["office_totals"]["new_patients"]["actual_today"]),(1,0))
        # Previously cached non-Huddle callers keep their existing behavior.
        cached=self.service.get_patients_summary("2026-02-01","2026-02-18","qa-location")
        self.assertEqual(cached["newPatients"],1)
        with self.db: self.db.execute("DROP TABLE appointments")
        result=self.fetch()
        self.assertIsNone(result["office_totals"]["new_patients"]["actual_today"])
        self.assertIsNone(result["office_totals"]["new_patients"]["actual_mtd"])
        self.assertEqual(self.service.get_patients_summary("2026-02-01","2026-02-18","qa-location"),cached)


if __name__ == "__main__":
    unittest.main()
