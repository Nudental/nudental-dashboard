// Test-only stand-ins for MainLayout's account, office, toast and database
// dependencies. The database is an in-memory synthetic table set; every query
// is recorded on globalThis.__route.calls. Nothing touches a network.
const t = () => globalThis.__route;
export const useAuth = () => t().auth();
export const useOffice = () => ({ offices: [] });
export const useToast = () => ({ info: () => {} });
export default function useBirthdayCheck() {
  return { showOwnBirthdayModal: false, showStaffBanner: false, staffBirthdays: [], dismissOwnModal: () => {}, dismissStaffBanner: () => {} };
}

function query(table) {
  const filters = []; let single = false;
  const builder = {
    select: () => builder,
    order: () => builder,
    eq: (col, val) => { filters.push((r) => r[col] === val); return builder; },
    in: (col, vals) => { filters.push((r) => vals.includes(r[col])); return builder; },
    maybeSingle: () => { single = true; return builder; },
    then: (ok, fail) => {
      t().calls.push(['from', table, filters.length]);
      const fault = t().faults?.[table];
      const rows = (t().db[table] || []).filter((r) => filters.every((f) => f(r)));
      const result = fault ? { data: null, error: { message: 'synthetic failure' } } : { data: single ? rows[0] ?? null : rows, error: null };
      return Promise.resolve(result).then(ok, fail);
    },
  };
  return builder;
}
const channel = () => { const c = { on: () => c, subscribe: () => c }; return c; };
export const supabase = {
  from: query,
  rpc: (name, args) => { t().calls.push(['rpc', name, args]); return Promise.resolve(t().rpc(name, args)); },
  channel,
  removeChannel: () => {},
};
