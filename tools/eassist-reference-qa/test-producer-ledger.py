"""Run the real producer batch functions with synthetic mail and in-memory transports."""
import argparse
import ast

import datetime as dt
import hashlib
import json
import logging
import re
import shutil
import subprocess
import sys
import tempfile
import types
import uuid
from pathlib import Path
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
DAY = dt.date(2030, 1, 7)
OFFICES = ("Barnegat", "Brick", "Eatontown")
SELECTED = {"EassistConflictStoreError", "process_email", "insert_missing_placeholder", "run_ingestion",
            "record_eassist_dispute", "eassist_missing_state"}
def require(condition, message):
    if not condition:
        raise AssertionError(message)

def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def load_functions(capture):
    p15 = json.loads((HERE / "producer-receipt.json").read_text())
    p21 = json.loads((HERE / "producer-ledger-pins.json").read_text())
    require(digest(capture) == p15["sourceSha256"], "unrecognized producer capture")
    with tempfile.TemporaryDirectory() as tmp:
        target = Path(tmp) / "scripts/eassist_ingest_daily.py"
        target.parent.mkdir()
        shutil.copyfile(capture, target)
        patches = [("eassist-ingestion-identity.patch",p15), ("producer-ledger.patch",p21)]
        for name, pins in patches:
            require(digest(HERE/name) == pins["patchSha256"], "unrecognized patch")
            subprocess.run(["git","-c","core.autocrlf=false","apply","--unidiff-zero",
                            str(HERE/name)], cwd=tmp, check=True)
            require(digest(target) == pins["candidateSha256"], "candidate differs")
        tree = ast.parse(target.read_bytes())
        for name, pins in reversed(patches):
            subprocess.run(["git","-c","core.autocrlf=false","apply","--unidiff-zero","--reverse",
                            str(HERE/name)], cwd=tmp, check=True)
        require(digest(target) == digest(capture), "inverse differs")
    return ast.Module(body=[n for n in tree.body if isinstance(n,(ast.FunctionDef,ast.ClassDef)) and n.name in SELECTED],
                      type_ignores=[])

class FixedDate(dt.date):
    @classmethod
    def today(cls):
        return cls(2030,1,8)

def rehearse(capture):
    nodes = load_functions(capture)
    ledger, normal, summary, checks = {}, {}, [], []
    messages = [{"subject":"Daily Report from Brick","id":"synthetic-1","date":"Tue, 8 Jan 2030 09:00:00 +0000"}]
    def record(label, condition):
        require(condition,label)
        checks.append(label)
    state = {"down":False, "bad":False, "unknown_date":False}
    def rpc(name, args):
        if state["down"]:
            raise ns["EassistConflictStoreError"]("synthetic outage")
        if state["bad"]:
            return True
        if name=="eassist_record_identity_dispute":
            require(not any("amount" in k for k in args), "metric on control request")
            require(args["p_attachment_hash"] is None, "invented attachment hash")
            require(args["p_received"]=="2030-01-08T09:00:00+00:00", "incorrect received time")
            inserted=0
            for office in args["p_offices"]:
                identity = (office,args["p_day"],args["p_message"])
                if identity not in ledger:
                    ledger[identity]="pending"
                    inserted += 1
            return inserted
        require(name=="eassist_missing_state","unexpected endpoint")
        scope = (args["p_office"],args["p_day"])
        if any(identity[:2]==scope and status!="rejected" for identity,status in ledger.items()):
            return "disputed"
        if scope in normal:
            return normal[scope]
        if args["p_placeholder"] is None:
            return "absent"
        normal[scope]="missing"
        return "created"
    def sb_get(table, query):
        if table=="eassist_ingest_log":
            return [{"id":"synthetic-log"}]
        if table=="eassist_daily_reports":
            office = next((o for o in OFFICES if o in query), None)
            m = re.search(r"report_date=eq\.(\d{4}-\d{2}-\d{2})",query)
            if office and m and normal.get((office,m[1])):
                return [{"parser_status":normal[(office,m[1])]}]
        return []
    sync=types.ModuleType("sync_logger")
    sync.start_sync_run=sync.finish_sync_run=sync.fail_sync_run=lambda *a,**k:None
    ns=dict(datetime=dt.datetime, date=FixedDate, timedelta=dt.timedelta, uuid=uuid,
            log=logging.getLogger("synthetic"), EXPECTED_OFFICES=OFFICES, LOCATION_ID_MAP={},
            OFFICE_ID_MAP={}, PARSER_VERSION="synthetic", checked_eassist_rpc=rpc,
            gmail_search=lambda *a:list(messages), gmail_read=lambda *a:"synthetic body",
            extract_office_from_subject=lambda s:"Brick", extract_office_from_body=lambda s:"Eatontown",
            parse_report_date_from_subject=lambda s:None if state["unknown_date"] else DAY,
            parse_report_date_from_body=lambda s:None, compute_report_hash=lambda fs:"a"*64,
            sb_insert=lambda *a:True, sb_get=sb_get, sb_update=lambda t,i,row:summary.append(row))
    field_assign=next(n for n in ast.walk(nodes) if isinstance(n,ast.Assign) and isinstance(n.targets[0],ast.Name) and n.targets[0].id=="parsed_fields")
    ns["parse_structured_report"]=lambda _: {field_assign.value.slice.value:{}}
    exec(compile(nodes,"isolated-reviewed-functions","exec"),ns)
    with patch.dict(sys.modules,{"sync_logger":sync}), patch.object(sys,"path",list(sys.path)):
        r=ns["run_ingestion"]("primary")
        record("both conflicting offices persisted",len(ledger)==2)
        record("one dispute counted",r["conflict"]==1)
        record("remaining office alone received a placeholder",normal=={("Barnegat",DAY.isoformat()):"missing"})
        record("neither disputed office is classified missing",set(summary[-1]["offices_missing"])=={"Barnegat"})
        r=ns["run_ingestion"]("retry")
        record("duplicate receipt does not rewrite or count new conflict",r["duplicate"]==1 and len(ledger)==2 and r["conflict"]==0)
        messages.clear()
        normal[("Brick",DAY.isoformat())]="missing"
        r=ns["run_ingestion"]("missing_alert")
        record("older placeholder does not issue disputed alert",r["missing"]==0 and "Brick" not in summary[-1]["offices_missing"])
        r=ns["run_ingestion"]("backfill",DAY,DAY)
        record("backfill also observes durable dispute",r["missing"]==0)
        normal.pop(("Brick",DAY.isoformat()))
        ledger[("Brick",DAY.isoformat(),"synthetic-1")]="rejected"
        r=ns["run_ingestion"]("primary")
        record("rejection releases only that office",normal.get(("Brick",DAY.isoformat()))=="missing" and ("Eatontown",DAY.isoformat()) not in normal)
        ledger[("Eatontown",DAY.isoformat(),"synthetic-1")]="validated"
        ns["run_ingestion"]("primary")
        record("validated conflict never automatically replays report",("Eatontown",DAY.isoformat()) not in normal)
        messages.append({"subject":"Daily Report from Brick","id":"synthetic-1","date":"Tue, 8 Jan 2030 09:00:00 +0000"})
        r=ns["run_ingestion"]("retry")
        record("reread does not mask the rejected office's missing day","Brick" in summary[-1]["offices_missing"] and "Eatontown" not in summary[-1]["offices_missing"])
        messages.clear()
        normal[("Barnegat",DAY.isoformat())]="reported"
        ns["run_ingestion"]("retry")
        record("prior report counts as covered without seeing mail again",summary[-1]["offices_covered"]==["Barnegat"] and "Barnegat" not in summary[-1]["offices_missing"])
        next_day=DAY+dt.timedelta(days=1)
        normal[("Barnegat",next_day.isoformat())]="reported"
        ns["run_ingestion"]("backfill",DAY,next_day)
        record("dispute on day one cannot hide missing day two","Eatontown" in summary[-1]["offices_missing"] and normal.get(("Eatontown",next_day.isoformat()))=="missing")
        record("all-days coverage uses observed source records",summary[-1]["offices_covered"]==["Barnegat"])
        messages.append({"subject":"Daily Report from Brick","id":"synthetic-2","date":"Tue, 8 Jan 2030 09:00:00 +0000"})
        before=ledger.copy(),normal.copy()
        ns["run_ingestion"]("primary",dry_run=True)
        record("dry run writes no office state",(ledger,normal)==before)
        for key in ("down","bad"):
            state[key]=True
            try:
                ns["run_ingestion"]("primary")
            except RuntimeError:
                record("batch stops before missing scan on "+key,(ledger,normal)==before)
                record("failed run marked partial on "+key,summary[-1].get("status")=="partial")
            else:
                raise AssertionError("expected batch stop")
            state[key]=False
    return checks

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("capture",type=Path)
    checks=rehearse(parser.parse_args().capture)
    print(json.dumps({"passed":len(checks),"checks":checks},indent=2))
