// Test-only stand-ins: account, database, gateway transport and environment.
// Everything is synthetic and in memory; every call is recorded on
// globalThis.__t.calls. Nothing touches a network.
import React from 'react';
const t = () => globalThis.__t;
export const useAuth = () => t().auth;
export default function useRolePermissionsStub() { return t().perms; }
function query(table) {
  const filters = []; let single = false;
  const builder = {
    select: () => builder, order: () => builder,
    eq: (c, v) => { filters.push((r) => r[c] === v); return builder; },
    in: (c, v) => { filters.push((r) => v.includes(r[c])); return builder; },
    maybeSingle: () => { single = true; return builder; },
    then: (ok, fail) => {
      t().calls.push(['from', table]);
      if (t().faults?.[table]) return Promise.resolve({ data: null, error: { message: 'synthetic' } }).then(ok, fail);
      const rows = (t().db[table] || []).filter((r) => filters.every((f) => f(r)));
      return Promise.resolve({ data: single ? rows[0] ?? null : rows, error: null }).then(ok, fail);
    },
  };
  return builder;
}
export const supabase = {
  from: query,
  rpc: (name, args) => { t().calls.push(['rpc', name, args]); return Promise.resolve(t().rpc(name, args)); },
  channel: () => { const c = { on: () => c, subscribe: () => c }; return c; }, removeChannel: () => {},
};
export const dashboardFetch = (url) => { t().calls.push(['fetch', url]); return Promise.resolve(t().fetch(new URL(url))); };
export const DASHBOARD_API_ORIGIN = 'https://qa-api.invalid';
export const dashboardEnvironment = { isQa: true, apiOrigin: 'https://qa-api.invalid' };
export const Marker = (name) => (props) => React.createElement('div', { 'data-stub': name }, props?.children);
