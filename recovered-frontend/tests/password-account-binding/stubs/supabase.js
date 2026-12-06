// Test-only stand-in for src/lib/supabase.js. It is the real pinned supabase-js
// client, but every request goes to an inert in-process transport and the auth
// session is driven by the test (see harness.mjs). No network, no credentials.
import { createClient } from '@supabase/supabase-js';

const H = () => globalThis.__pwHarness;

export const supabase = createClient('https://inert.invalid', 'inert-anon-key', {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'inert-shared' },
  global: { fetch: (...args) => H().fetch(...args) },
});

// Shared-session behaviour under test control: getSession returns whatever the
// "shared client" holds right now; events are delivered to subscribers.
supabase.auth.getSession = async () => {
  const current = H().session;
  // Lets a test replace the shared session right after this read returns,
  // i.e. between a verification and whatever the caller does next.
  const hook = H().onGetSession;
  if (hook) hook();
  return { data: { session: current }, error: null };
};
supabase.auth.onAuthStateChange = (callback) => {
  H().listeners.add(callback);
  queueMicrotask(() => callback('INITIAL_SESSION', H().session));
  return { data: { subscription: { unsubscribe: () => H().listeners.delete(callback) } } };
};
supabase.auth.signOut = async () => {
  H().setSession(null, 'SIGNED_OUT');
  return { error: null };
};
supabase.auth.getUser = async () => ({ data: { user: H().session?.user ?? null }, error: null });

// Realtime is not exercised; MainLayout subscribes on mount.
const inertChannel = { on() { return inertChannel; }, subscribe() { return inertChannel; }, unsubscribe() {} };
supabase.channel = () => inertChannel;
supabase.removeChannel = () => {};

export function createUserInvitationClient() {
  throw new Error('not used in these tests');
}
