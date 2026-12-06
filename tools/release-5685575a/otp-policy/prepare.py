"""Prepare an offline OTP candidate. The original inputs and configured recovery template are never edited."""
from pathlib import Path
import argparse, ast, hashlib, json, re

HERE = Path(__file__).resolve().parent
TEMPLATE = "7b3cf216f229157c2c323c9193fd2152577cc33845b2414c788a03566e52ec80"
CAPTURED = "c97d66935708e9b4a13151a73167d2f189e73645ed3d1ba6937e09d8aea4529e"

LOGIN_CHECK = '''    try:
        user, profile, config = _login_context(request)
        verdict = login_policy.decide(config, profile, user, request.cookies.get(COOKIE_NAME),
                                      _sha256, _login_rows, _mark_login_device, _mask_email,
                                      datetime.now(timezone.utc))
        event = "device_trust_check_pass" if verdict["trusted"] else "device_trust_check_fail"
        reason = verdict.get("reason", "verified_device" if verdict["trusted"] else "challenge_required")
        if not _audit_log(user["id"], event, {"reason": reason}, _get_client_ip(request)):
            raise login_policy.DecisionUnavailable()
        return login_policy.reply(verdict)
    except login_policy.DecisionUnavailable as exc:
        return login_policy.reply({"trusted": False, "reason": exc.reason}, 503)
'''

LOGIN_HELPERS = '''def _login_response_rows(response):
    if response.status_code != 200:
        raise login_policy.DecisionUnavailable()
    rows = response.json()
    if not isinstance(rows, list) or any(not isinstance(row, dict) for row in rows):
        raise login_policy.DecisionUnavailable()
    return rows


def _login_rows(table, params):
    try:
        response = http_requests.get(_sb_url(table), params=params, headers=_sb_headers(), timeout=10)
        return _login_response_rows(response)
    except (http_requests.RequestException, ValueError):
        raise login_policy.DecisionUnavailable() from None


def _mark_login_device(table, params, body):
    try:
        response = http_requests.patch(_sb_url(table), params=params, json=body,
                                       headers={**_sb_headers(), "Prefer": "return=representation"}, timeout=10)
        return _login_response_rows(response)
    except (http_requests.RequestException, ValueError):
        raise login_policy.DecisionUnavailable() from None


def _login_context(request):
    try:
        user = _get_user_from_request(request)
    except (http_requests.RequestException, ValueError):
        raise login_policy.DecisionUnavailable() from None
    user_id = user["id"]
    rows = _login_rows("user_profiles", {
        "id": "eq." + user_id, "select": "id,email,role,is_active,is_approved,status", "limit": "2",
    })
    if not rows:
        raise HTTPException(status_code=403, detail="Account is not active")
    if len(rows) != 1 or rows[0].get("id") != user_id:
        raise login_policy.DecisionUnavailable()
    profile = rows[0]
    if not _is_active_approved(profile) or profile.get("role") not in login_policy.KNOWN_ROLES:
        raise HTTPException(status_code=403, detail="Account is not approved for this action")
    return user, profile, login_policy.policy(_login_rows)


'''


def replace_once(source, old, new):
    if source.count(old) != 1:
        raise ValueError("Pinned OTP adapter context is not unique")
    return source.replace(old, new, 1)


def bind_context(field):
    return f'''    try:
        user, profile, config = _login_context(request)
    except login_policy.DecisionUnavailable as exc:
        return login_policy.reply({{"{field}": False, "reason": exc.reason}}, 503)
    user_id = user["id"]
    ip = _get_client_ip(request)
'''


def prepare(original):
    digest = hashlib.sha256(original).hexdigest()
    if digest not in (TEMPLATE, CAPTURED):
        raise ValueError("Unrecognized OTP input; no files prepared")
    text = original.decode("utf-8")
    modified = dict()
    for name in ("check_trusted_device", "send_login_otp", "verify_login_otp", "_audit_log"):
        fn = next(n for n in ast.parse(text).body if getattr(n, "name", None) == name)
        lines = text.splitlines(keepends=True)
        before = "".join(lines[fn.lineno-1:fn.end_lineno])
        start = before.index("    user = _get_user_from_request(request)") if name != "_audit_log" else None
        if name == "check_trusted_device":
            after = before[:start] + LOGIN_CHECK
        elif name == "send_login_otp":
            end = before.index('    if not config.get("otp_enabled"):', start)
            after = before[:start] + bind_context("sent") + before[end:]
            after = replace_once(after, 'logger.info(f"[DRY-RUN] OTP for user {user_id} ({email}): code={otp_code} — NOT sent")',
                                'logger.info("OTP delivery skipped in dry-run mode")')
            after = replace_once(after, 'OTP email not sent (dry-run mode). Check server logs for code.', 'OTP email not sent (dry-run mode).')
        elif name == "verify_login_otp":
            end = before.index('    if not config.get("otp_enabled"):', start)
            after = before[:start] + bind_context("verified") + before[end:]
            pos = '    # Sanitize OTP input'
            after = replace_once(after, pos, '''    if profile["role"] not in config["otp_enforced_roles"]:
        return {"verified": False, "error": "role_exempt"}

'''+pos)
        else:
            after = replace_once(before, '            logger.error(f"Audit log write failed: {r.status_code} — {r.text[:200]}")',
                                 '            logger.error("OTP audit write returned status %s", r.status_code)\n            return False\n        return True')
            after = replace_once(after, 'logger.error(f"Audit log exception: {e}")', 'logger.error("OTP audit store unavailable")\n        return False')
        modified[name] = (before, after)
    output = text
    for before, after in modified.values():
        output = replace_once(output, before, after)
    output = replace_once(output, 'from fastapi.responses import JSONResponse\n', 'from fastapi.responses import JSONResponse\nimport login_otp_policy as login_policy\n')
    output = replace_once(output, 'def _get_otp_config() -> dict:', LOGIN_HELPERS + 'def _get_otp_config() -> dict:')
    if sorted(re.findall(r"__NUDASHBOARD_CONFIG_LITERAL_\d+__", output)) != sorted(re.findall(r"__NUDASHBOARD_CONFIG_LITERAL_\d+__", text)):
        raise ValueError("Recovery configuration slots differ")
    ast.parse(output)
    pins = json.loads((HERE / 'source-receipt.json').read_bytes())['output']
    expected = pins['template_sha256' if digest == TEMPLATE else 'captured_variant_sha256']
    if hashlib.sha256(output.encode('utf-8')).hexdigest() != expected:
        raise ValueError('Candidate output differs from reviewed hash')
    if hashlib.sha256((HERE / 'login_otp_policy.py').read_bytes()).hexdigest() != pins['helper_sha256']:
        raise ValueError('Candidate policy helper differs from reviewed hash')
    return output.encode("utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("output_dir", type=Path)
    args = parser.parse_args()
    original = args.input.read_bytes()
    result = prepare(original)
    # All input proofs must pass before this new local output directory is created.
    output = args.output_dir.resolve()
    if output == args.input.resolve().parent or output.exists():
        raise SystemExit("Use a new, private offline output directory")
    output.mkdir(mode=0o700)
    (output / "otp_auth.py").write_bytes(result)
    (output / "login_otp_policy.py").write_bytes((HERE / "login_otp_policy.py").read_bytes())
    print(json.dumps({"input_sha256": hashlib.sha256(original).hexdigest(),
                      "candidate_sha256": hashlib.sha256(result).hexdigest(),
                      "source_type": "capture" if hashlib.sha256(original).hexdigest() == CAPTURED else "recovery_template",
                      "deployed": False}))


if __name__ == "__main__":
    main()
