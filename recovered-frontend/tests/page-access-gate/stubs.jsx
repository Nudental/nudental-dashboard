// Test-only stand-ins: synthetic principals, counted data calls, no network.
import React from 'react';
const g = () => globalThis.__gate;
const count = (name, value) => (...args) => { g().calls.push(name); return Promise.resolve(typeof value === 'function' ? value(...args) : value); };
export const useAuth = () => ({ user: g().user, userProfile: g().profile });
// Default export: AppIcon / Breadcrumb stand-in.
export default function Nothing() { return null; }
export const AccessDenied = ({ message }) => React.createElement('div', { id: 'denied' }, message);
export const Icon = () => null;
export const fetchDataHealthSummary = count('fetchDataHealthSummary', null);
export const fetchSyncLogs = count('fetchSyncLogs', []);
export const fetchImportAuditLog = count('fetchImportAuditLog', []);
export const fetchImportSummary = count('fetchImportSummary', null);
export const DENTRIX_OFFICES = [];
export const DENTRIX_ENDPOINTS = [];
export const notificationsService = { getNotifications: count('getNotifications', []) };
export const ascendApi = { health: count('ascendApi.health', { ok: true }) };
const chain = (table) => { const c = new Proxy(() => {}, { get: (_, k) => (k === 'then' ? (res) => { g().calls.push('supabase.' + table); return Promise.resolve({ data: [], error: null }).then(res); } : () => c) }); return c; };
export const supabase = { from: (t) => chain(t) };
// react-router-dom stand-ins (the pages navigate only on user action).
export const useNavigate = () => () => {};
export const useLocation = () => ({ pathname: '/', search: '', hash: '' });
export const useSearchParams = () => [new URLSearchParams(), () => {}];
export const Link = ({ children }) => React.createElement('a', null, children);
export const NavLink = Link;
