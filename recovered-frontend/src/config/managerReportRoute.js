const ownerReports = new Set(['/transaction-audit','/manual-production-entry','/dentrix-diagnostics',
  '/reports','/report-audit','/audit-dashboard','/provider-performance','/office-comparison']);

export function managerReportRoute(role, pathname) {
  const path = (pathname || '/').toLowerCase().replace(/\/+$/, '') || '/';
  if (path === '/executive-monthly-analytics' && ['office_manager','regional_manager'].includes(role)) {
    return { title:'Monthly Trends' };
  }
  if (role !== 'office_manager') return null;
  if (path === '/financial-analytics') return { title:'Office Finance' };
  if (path === '/' || path === '/executive-overview') return 'scorecard';
  return ownerReports.has(path) ? 'restricted' : null;
}
