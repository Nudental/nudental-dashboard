// Test-only stand-ins for the Financial Analytics page's dependencies. Every
// data call is counted on globalThis.__finCalls; nothing touches a network.
import React from 'react';
const g = () => globalThis.__fin;
const count = (name) => (...args) => { g().calls.push([name, ...args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : a))]); return Promise.resolve(g().reply(name, args)); };
export const ascendApi = new Proxy({}, { get: (_, name) => count(`ascendApi.${String(name)}`) });
export const getAccessibleOffices = count('db.getAccessibleOffices');
export const getFinancialGoalContext = count('db.getFinancialGoalContext');
export const supabase = new Proxy({}, { get: (_, name) => count(`supabase.${String(name)}`) });
export const useAuth = () => ({ userProfile: g().profile });
export const useRolePermissions = () => g().permissions();
export const useOffice = () => ({ selectedOfficeId: g().office ?? '', canSwitchOffice: g().canSwitch ?? true });
export const useNavigate = () => () => {};
export const useRealtimeSubscription = () => ({ isPulsing: false, isConnected: false });
export const AccessDenied = ({ message }) => React.createElement('div', { id: 'denied' }, message);
export const format = (d) => d.toISOString().slice(0, 10);
export const getDaysInMonth = () => 30;
export const subMonths = (d) => d;
export const monthLabel = (y, m) => `${y}-${m}`;
const Box = (name) => (props) => {
  // Lets a test choose and apply offices the way the analytics filter panel does.
  if (typeof props?.setSelectedOffices === 'function' && typeof props?.onApplyFilters === 'function' && props?.setAnalysisMode) {
    g().filter = { select: props.setSelectedOffices, apply: props.onApplyFilters };
  }
  return React.createElement('div', { 'data-stub': name }, props?.children);
};
export default Box('component');
export const Stub = Box;
