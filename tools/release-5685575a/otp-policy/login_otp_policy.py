"""Strict evaluation shared by the three interactive login routes."""
from datetime import datetime, timezone
from uuid import UUID

from fastapi.responses import JSONResponse

# Aligned with the dashboard identity resolver. Unknown roles require a policy review.
KNOWN_ROLES = frozenset({
    "super_admin", "admin", "regional_manager", "regional_clinical_manager",
    "office_manager", "staff", "insurance_verifier", "marketing",
})
PRIVATE = {"Cache-Control": "private, no-store", "Vary": "Origin, Authorization, Cookie"}


class DecisionUnavailable(Exception):
    def __init__(self, reason="otp_verifier_unavailable"):
        self.reason = reason
        super().__init__(reason)


def reply(data, status=200):
    return JSONResponse(content=data, status_code=status, headers=PRIVATE)


def policy(read_rows):
    try:
        rows = read_rows("site_settings", {"key": "eq.otp_config", "select": "value", "limit": "2"})
        if len(rows) != 1:
            raise ValueError()
        value = rows[0]["value"]
        enabled, roles = value["otp_enabled"], value["otp_enforced_roles"]
        if type(enabled) is not bool or not isinstance(roles, list):
            raise ValueError()
        if any(type(role) is not str or role not in KNOWN_ROLES for role in roles):
            raise ValueError()
        if len(roles) != len(set(roles)) or (enabled and not roles):
            raise ValueError()
        for key, upper in (("otp_trust_days", 365), ("otp_max_attempts", 20), ("otp_cooldown_minutes", 120)):
            if key in value and (type(value[key]) is not int or not 1 <= value[key] <= upper):
                raise ValueError()
        return value
    except (KeyError, IndexError, TypeError, ValueError, DecisionUnavailable):
        raise DecisionUnavailable("otp_policy_unavailable") from None


def valid_device(user_id, digest, read_rows, mark_used, now):
    where = {"user_id": "eq." + user_id, "token_hash": "eq." + digest}
    rows = read_rows("trusted_devices", {**where, "select": "id,user_id,expires_at,revoked_at", "limit": "2"})
    if not rows:
        return False
    if len(rows) != 1 or rows[0].get("user_id") != user_id:
        raise DecisionUnavailable()
    row = rows[0]
    if not {"id", "revoked_at", "expires_at"} <= row.keys():
        raise DecisionUnavailable()
    if row["revoked_at"] is not None:
        return False
    try:
        device_id = str(UUID(row["id"]))
        expiry = datetime.fromisoformat(row["expires_at"].replace("Z", "+00:00"))
        if expiry.tzinfo is None or expiry <= now:
            return False
    except (AttributeError, TypeError, ValueError):
        return False
    stamp = now.astimezone(timezone.utc).isoformat()
    matches = mark_used("trusted_devices", {
        **where, "id": "eq." + device_id, "revoked_at": "is.null",
        "expires_at": "gt." + stamp, "select": "id",
    }, {"last_used_at": stamp})
    if not matches:
        return False
    if matches != [{"id": device_id}]:
        raise DecisionUnavailable()
    return True


def decide(config, profile, user, cookie, digest, read_rows, mark_used, mask, now):
    if config["otp_enabled"] is False:
        return {"trusted": True, "reason": "otp_disabled"}
    if profile["role"] not in config["otp_enforced_roles"]:
        return {"trusted": True, "reason": "role_exempt"}
    if isinstance(cookie, str) and len(cookie) == 64 and all(c in "0123456789abcdef" for c in cookie):
        if valid_device(user["id"], digest(cookie), read_rows, mark_used, now):
            return {"trusted": True}
    return {
        "trusted": False, "challenge_required": True,
        "delivery_hint": mask(profile.get("email") or user.get("email") or ""),
    }
