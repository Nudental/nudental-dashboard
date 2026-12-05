// The clinical role can use office operations and purchasing without loading mixed financial reports.
const clinicalPaths = new Set([
  '/my-office-scorecard', '/operations', '/rcm-dashboard', '/purchasing-records',
  '/my-inventory-scans', '/inventory-dashboard', '/unified-inventory-dashboard',
  '/bone-and-tissue-inventory', '/implant-inventory-management', '/request-supplies',
  '/patient-follow-up', '/office-calls', '/office-texts', '/internal-campaigns',
  '/daily-morning-huddle', '/huddle-history', '/huddle-analytics', '/huddle-approvals',
  '/team-assignments', '/staff-directory', '/profile', '/settings', '/help/manual',
  '/change-password', '/otp-challenge',
]);

export function clinicalRoute(path) {
  const normalized = (path || '/').toLowerCase().replace(/\/+$/, '') || '/';
  if (['/', '/executive-overview', '/office-performance', '/kpis'].includes(normalized)) return 'scorecard';
  return clinicalPaths.has(normalized) ? 'open' : 'restricted';
}

export function clinicalFinancialPermission(key) {
  return /^(?:finance[.:]|resources\.reports\.|reports:financial|analytics:financial|performance:provider|performance\.monthly_trends|admin\.reconciliation)/.test(key) ||
    ['view_reports', 'view_audit_logs','dashboard:executive_overview','approve_entries'].includes(key);
}
