"""Recognize already-authorized humans; never authenticate from an app key.

The existing route middleware (or explicit payroll verifier) owns identity,
activity, grants, office scope and action policy. This only removes a redundant
application-key check from the frozen reviewed routes after that verification.
"""
import json
from pathlib import Path
import re

from api_identity import UserIdentity, forward_identity
from api_payroll_policy import PAYROLL_READS

ROUTES = frozenset(tuple(x) for x in json.loads(
    Path(__file__).with_name('session-compatibility-routes.json').read_text()))
PATTERNS = tuple((method, re.compile(re.sub(r'\\\{[^}]+\\\}', r'[^/]+', re.escape(path))))
                 for method, path in ROUTES)


def verified_human_request(scope, *, payroll_verified=False):
    if scope.get('type') != 'http':
        return False
    actor = scope.get('state', {}).get('dashboard_actor')
    if not isinstance(actor, UserIdentity):
        return False
    method, path = scope.get('method'), scope.get('path', '')
    if not any(m == method and p.fullmatch(path) for m, p in PATTERNS):
        return False
    values = [v for k, v in scope.get('headers', ()) if k.lower() == b'authorization']
    if len(values) != 1:
        return False
    try:
        header = values[0].decode('ascii')
        scheme, token = header.split(' ', 1)
    except (UnicodeError, ValueError):
        return False
    if (scheme.lower() != 'bearer' or not token or token.startswith('ndjob_')
            or len(token) > 16384 or any(ord(c) <= 32 or ord(c) == 127 for c in token)):
        return False
    # Payroll's existing dependency resolves and authorizes the actor directly;
    # it does not set the forwarding ContextVar used by the other boundaries.
    if payroll_verified and method == 'GET' and path in PAYROLL_READS:
        return True
    return forward_identity.get() == header
