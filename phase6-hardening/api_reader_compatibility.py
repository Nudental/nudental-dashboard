"""Remove a redundant app-key requirement for five existing scoped readers.

Only call from inside the existing identity/route middleware, after it has
resolved the job and checked expiry, enabled state and exact registry scope.
No credential loading, network access, new grants or human-session changes.
"""
import re
from types import MappingProxyType

from api_identity import JobIdentity, forward_identity
from api_core_read_policy import scoped_job_authorize


# Freeze the reviewed callsites as a second bound on the existing registry and
# existing route policies. Adding a registry entry alone cannot expand this set.
READER_PATHS = MappingProxyType({
    'dashboard-validator': frozenset({
        '/v2/payroll/crosswalk', '/v2/payroll/employees', '/v2/payroll/runs',
        '/v2/production/by-provider', '/v2/rcm/dashboard',
    }),
    'reconciliation-validator': frozenset({
        '/v2/accounts-receivable', '/v2/adjustments/summary',
        '/v2/collections/summary', '/v2/expenses/summary', '/v2/goals',
        '/v2/payroll/runs', '/v2/production/summary', '/v2/rcm/dashboard',
        '/v2/reports/kpi-summary', '/v2/reports/monthly-summary',
    }),
    'data-validator': frozenset({
        '/v2/accounts-receivable', '/v2/collections/summary', '/v2/goals',
        '/v2/production/summary', '/v2/reconciliation',
        '/v2/reports/daily-summary', '/v2/reports/monthly-summary',
        '/v2/reports/provider-performance', '/v2/stream/status',
    }),
    'cache-prewarmer': frozenset({
        '/v2/rcm/ar-aging-official', '/v2/rcm/patient-balances',
    }),
    'collab-daily-report': frozenset({
        '/v2/rcm/ar-aging-official', '/v2/rcm/ar-location-health',
    }),
})


def verified_reader_request(scope):
    """True only for a job already authorized by the existing middleware.

    An HTTP header cannot supply dashboard_actor or the forwarding ContextVar.
    Requiring both prevents treating a bare bearer string as verified identity.
    The middleware remains responsible for authentication and its full policy.
    """
    if scope.get('type') != 'http' or scope.get('method') != 'GET':
        return False
    actor = scope.get('state', {}).get('dashboard_actor')
    if not isinstance(actor, JobIdentity) or not actor.all_offices:
        return False
    path = scope.get('path')
    if path not in READER_PATHS.get(actor.id, ()) or ('GET', path) not in actor.routes:
        return False
    headers = [v for k, v in scope.get('headers', ()) if k.lower() == b'authorization']
    if len(headers) != 1:
        return False
    try:
        header = headers[0].decode('ascii')
        scheme, token = header.split(' ', 1)
    except (UnicodeError, ValueError):
        return False
    if scheme.lower() != 'bearer' or not re.fullmatch(r'ndjob_[A-Za-z0-9_-]{43}', token):
        return False
    if forward_identity.get() != header:
        return False
    return scoped_job_authorize(actor, scope) is True
