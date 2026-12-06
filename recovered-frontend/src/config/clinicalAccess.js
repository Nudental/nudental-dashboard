import { isCommunicationsPath } from './communicationsAccess';

// The clinical role can use office operations and purchasing without loading mixed financial reports.
// Office Texts / Internal Campaigns are not clinical routes: the route shell
// never grants messaging; clinicalRoute reports 'communications' and the
// communications entitlement decides (none for the clinical role today).
const clinicalPaths = new Set([
  '/my-office-scorecard', '/operations', '/rcm-dashboard', '/purchasing-records',
  '/my-inventory-scans', '/inventory-dashboard', '/unified-inventory-dashboard',
  '/bone-and-tissue-inventory', '/implant-inventory-management', '/request-supplies',
  '/patient-follow-up', '/office-calls',
  '/daily-morning-huddle', '/huddle-history', '/huddle-analytics', '/huddle-approvals',
  '/team-assignments', '/staff-directory', '/profile', '/settings', '/help/manual',
  '/change-password', '/otp-challenge',
]);

export function clinicalRoute(path) {
  const normalized = (path || '/').toLowerCase().replace(/\/+$/, '') || '/';
  if (['/', '/executive-overview', '/office-performance', '/kpis'].includes(normalized)) return 'scorecard';
  if (isCommunicationsPath(normalized)) return 'communications';
  return clinicalPaths.has(normalized) ? 'open' : 'restricted';
}

export function clinicalFinancialPermission(key) {
  return /^(?:finance[.:]|resources\.reports\.|reports:financial|analytics:financial|performance:provider|performance\.monthly_trends|admin\.reconciliation)/.test(key) ||
    ['view_reports', 'view_audit_logs','dashboard:executive_overview','approve_entries'].includes(key);
}
