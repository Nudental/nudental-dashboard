// Test-only universal stand-in for page dependencies (services, child
// components, utilities). Calls are counted on globalThis.__gate.calls.
import React from 'react';
const record = (name) => globalThis.__gate?.calls?.push(name);
export const universal = (name) => new Proxy(function () {}, {
  apply: () => { record(name); return Promise.resolve([]); },
  get: (_, key) => (key === 'then' ? undefined : key === Symbol.toPrimitive ? () => '' : universal(`${name}.${String(key)}`)),
});
export const component = () => null;
export const hook = (name) => () => universal(name);
export const constant = () => [];
export { React };
