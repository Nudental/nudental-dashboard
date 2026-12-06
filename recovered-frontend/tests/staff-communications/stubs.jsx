// Test-only stand-ins: no network, no real sessions. Synthetic profiles only.
import React from 'react';
const g = () => globalThis.__comm;
export const useAuth = () => ({ user: g().user, userProfile: g().profile });
export const useOffice = () => g().office;
export const useLocation = () => g().location;
export const AccessDenied = ({ title, message }) => React.createElement('div', { id: 'denied', title }, message);
export const supabase = {
  auth: {
    getSession: async () => { g().calls.push('getSession'); return { data: { session: null } }; },
    onAuthStateChange: () => { g().calls.push('onAuthStateChange'); return { data: { subscription: { unsubscribe() {} } } }; },
  },
  // Chainable read-only query stub: records each query; answers from g().db.
  from: (table) => {
    const q = { table, filters: [] };
    const chain = {
      select: (cols) => { q.select = cols; return chain; },
      eq: (k, v) => { q.filters.push(['eq', k, v]); return chain; },
      in: (k, v) => { q.filters.push(['in', k, [...v]]); return chain; },
      order: () => chain,
      then: (resolve, reject) => { g().calls.push(q); return Promise.resolve(g().db(q)).then(resolve, reject); },
    };
    return chain;
  },
};
export default {};
