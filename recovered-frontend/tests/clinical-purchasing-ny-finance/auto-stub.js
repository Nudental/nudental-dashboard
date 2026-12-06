// Test-only universal stand-ins for child components and services. A stubbed
// component renders a marker with its import path so a test can see what mounted.
import React from 'react';
export const universal = () => new Proxy(function () {}, {
  apply: () => Promise.resolve([]),
  get: (_, key) => (key === 'then' ? undefined : key === Symbol.toPrimitive ? () => '' : universal()),
});
export const component = (name) => (props) => React.createElement('div', { 'data-stub': name }, props?.children);
