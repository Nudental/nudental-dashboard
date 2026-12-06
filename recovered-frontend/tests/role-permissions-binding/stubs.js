// Test-only stand-ins for useRolePermissions' dependencies: an in-memory,
// synthetic permission store. Nothing here touches a network.
const g = () => globalThis.__perm;
export const useAuth = () => g().auth;
const result = (table, column, value) => {
  const s = g();
  s.queries.push(`${table}:${column}=${value}`);
  const data = s.data(table, column, value);
  const gate = s.hold?.(table, column, value);
  return gate ? gate.then(() => data) : Promise.resolve(data);
};
export const supabase = {
  from: (table) => ({
    select: () => ({
      eq: (column, value) => {
        const p = result(table, column, value);
        return { then: (a, b) => p.then(a, b), maybeSingle: () => p };
      },
    }),
  }),
};
