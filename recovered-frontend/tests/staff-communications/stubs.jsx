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
  from: () => { throw new Error('no database access in this test'); },
};
export default {};
