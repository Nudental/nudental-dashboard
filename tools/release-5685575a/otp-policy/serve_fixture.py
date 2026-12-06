"""JSON-lines adapter between the offline browser test and the in-process candidate."""
import contextlib, json, sys
from test_candidate import Rehearsal, DEFAULT

fixture = None
try:
    for line in sys.stdin:
        request = json.loads(line)
        op = request["operation"]
        if op == "reset":
            if fixture:
                fixture.doCleanups()
            fixture = Rehearsal()
            fixture.setUp()
            result = {"ok": True}
        elif op == "mode":
            mode = request["value"]
            assert mode in ("challenge", "exempt", "outage")
            fixture.store.profile["role"] = "regional_manager" if mode == "exempt" else "staff"
            fixture.store.unavailable = {"site_settings"} if mode == "outage" else set()
            result = {"ok": True}
        elif op in ("check", "send", "verify"):
            route = {"check":"check-trusted-device", "send":"send-login-otp", "verify":"verify-login-otp"}[op]
            if op == "verify":
                assert request.get("code") == "031249"
            body = {"otp_code":"031249", "trust_device":False} if op == "verify" else None
            response = fixture.call(route, body)
            result = {"body":response.json(), "status":response.status_code}
        else:
            raise ValueError("Unknown test operation")
        print(json.dumps(result), flush=True)
finally:
    if fixture:
        fixture.doCleanups()
