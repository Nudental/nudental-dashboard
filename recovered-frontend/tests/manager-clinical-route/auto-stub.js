// Test-only universal stand-in for layout chrome (header, sidebar, banners,
// notification services). Components render nothing; calls resolve empty.
export const universal = () => new Proxy(function () {}, {
  apply: () => Promise.resolve([]),
  get: (_, key) => (key === 'then' ? undefined : universal()),
});
export const component = () => null;
