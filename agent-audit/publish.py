"""Publish fixed Executive Overview aggregates. Run privately on the source host."""
import ast
import hashlib
import json
import math
import os
import sqlite3
import sys
import tempfile
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from typing import Optional
from zoneinfo import ZoneInfo

OFFICES = {
    "Barnegat": "14000000000434", "Brick": "14000000000435",
    "Eatontown": "14000000000433", "Staten Island": "14000000000432",
}
METHODS = {
    "get_production_summary": "2ff09fa717458db998bd7928427b267cd4e109db9def25cf4557b71b85935db0",
    "get_collections_summary": "9044935ee198af361822ffe2311caa70683b6e47dd8759a5b159b2fe3ee44eed",
}
TABLES = {"procedures", "adjustments", "patient_payments", "insurance_payments", "distribution_lines"}


def canonical_methods(source, connection):
    # Compile only the two reviewed definitions. Importing the backend module would
    # run application initialization and bring provider credentials into scope.
    def summary_query(sql, params):
        cursor = connection.execute(sql, params)
        if [d[0] for d in cursor.description] not in (["total", "cnt"], ["total"]):
            raise ValueError("Unexpected summary projection")
        rows = cursor.fetchmany(2)
        if len(rows) != 1:
            raise ValueError("Expected one aggregate")
        return rows

    def has_data(table):
        if table not in TABLES:
            raise ValueError("Unexpected source")
        return bool(connection.execute(f"SELECT EXISTS(SELECT 1 FROM {table})").fetchone()[0])

    namespace = dict(Optional=Optional, _cache_key=lambda *args: None,
                     _cache_get=lambda key: None, _cache_set=lambda *args, **kwargs: None,
                     _db_query=summary_query, _db_has_data=has_data)
    functions = {}
    for node in ast.walk(ast.parse(source)):
        if not isinstance(node, ast.FunctionDef) or node.name not in METHODS:
            continue
        segment = ast.get_source_segment(source, node)
        if node.name in functions or hashlib.sha256(segment.encode()).hexdigest() != METHODS[node.name]:
            raise ValueError("Dashboard calculation changed or is ambiguous")
        exec(compile(ast.Module(body=[node], type_ignores=[]), "<verified-summary>", "exec"), namespace)
        functions[node.name] = namespace[node.name]
    if set(functions) != set(METHODS):
        raise ValueError("Missing dashboard calculation")
    service = SimpleNamespace()
    for name, fn in functions.items():
        setattr(service, name, fn.__get__(service))
    return service


def validate_amount(value):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise ValueError("Invalid aggregate")
    return value


def snapshot(folder):
    day = datetime.now(ZoneInfo("America/New_York")).date()
    first = day.replace(day=1)
    previous = first - timedelta(days=1)
    ranges = {"last_complete_month": (previous.replace(day=1), previous), "month_to_date": (first, day)}
    uri = (folder / "ascend.db").resolve(strict=True).as_uri() + "?mode=ro"
    with sqlite3.connect(uri, uri=True, timeout=2) as db:
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA query_only=ON")
        db.execute("PRAGMA trusted_schema=OFF")
        db.execute("BEGIN")
        deadline = time.monotonic() + 75
        db.set_progress_handler(lambda: int(time.monotonic() > deadline), 10000)
        service = canonical_methods((folder / "ascend_service.py").read_text(), db)
        watermarks = {}
        for key, sql in [
            ("production", "SELECT MAX(entry_date) FROM procedures"),
            ("collections", "SELECT MAX(transaction_date) FROM distribution_lines"),
        ]:
            value = db.execute(sql).fetchone()[0]
            watermarks[key] = date.fromisoformat(str(value)[:10]).isoformat()
        reports = {}
        for period, (start, end) in ranges.items():
            offices = {}
            for office, loc in OFFICES.items():
                p = service.get_production_summary(start.isoformat(), end.isoformat(), loc)
                c = service.get_collections_summary(start.isoformat(), end.isoformat(), loc)
                if p["source"] != "sqlite" or c["source"] != "sqlite":
                    raise ValueError("Dashboard source unavailable")
                # Do not return granular counts or partial amounts from thin activity.
                publish = p["procedureCount"] >= 11 and c["patientPaymentCount"] + c["insurancePaymentCount"] >= 11
                offices[office] = ({"netProduction": validate_amount(p["netProduction"]),
                                    "totalCollections": validate_amount(c["totalCollections"])}
                                   if publish else None)
            reports[period] = dict(start=start.isoformat(), end=end.isoformat(), offices=offices)
    return dict(schema=1, generated=datetime.now(timezone.utc).isoformat(),
                latest_source_transaction_date=watermarks, reports=reports)


def publish(folder, target):
    result = snapshot(folder)
    raw = json.dumps(result, sort_keys=True, allow_nan=False).encode()
    fd, name = tempfile.mkstemp(dir=target.parent)
    try:
        with os.fdopen(fd, "wb") as out:
            out.write(raw)
            out.flush()
            os.fsync(out.fileno())
        os.replace(name, target)
    finally:
        Path(name).unlink(missing_ok=True)


if __name__ == "__main__":
    publish(Path(sys.argv[1]), Path(sys.argv[2]))
