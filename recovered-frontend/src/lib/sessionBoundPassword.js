// Password updates bound to one sign-in session.
//
// The shared Supabase client sends its updateUser call and table writes with the
// session it holds when the request leaves; another tab can replace that
// session at any moment. These helpers instead take a binding (user id + JWT
// session_id) recorded when a password form was opened and send each request
// with that same session's bearer token. A request is sent only while the
// client still holds that sign-in session; a result that arrives after it has
// been replaced is reported as an error instead of success.
//
// Self-contained on purpose: the production build injects this exact module
// into the frozen entry (tools/release-5685575a/frontend/password-binding).

const RESET_SLOT = Symbol.for('nu.dashboard.passwordResetBinding')

const claimsOf = (token) => {
  try {
    const part = String(token).split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    return JSON.parse(atob(part + '='.repeat((4 - (part.length % 4)) % 4)))
  } catch (err) {
    return null
  }
}

export const sessionBinding = (session) => {
  const accessToken = session?.access_token
  const userId = session?.user?.id
  if (!userId || typeof accessToken !== 'string') return null
  const claims = claimsOf(accessToken)
  if (claims?.sub !== userId) return null
  return Object.freeze({
    userId,
    sessionId: typeof claims?.session_id === 'string' ? claims.session_id : null,
    accessToken,
  })
}

const accountChanged = (sent) => ({
  data: { user: null },
  error: sent
    ? { code: 'account_changed_after_send', message: 'Your sign-in changed while this was saving. Any change applied only to the account that started it. Please sign in again to continue.' }
    : { code: 'account_changed', message: 'Your sign-in changed before this was sent. Nothing was changed. Reload the page and try again.' },
})

// Token of the client's current session if it is still the bound sign-in
// session (same user and session_id; a refreshed token is accepted).
export const boundAccessToken = async (client, binding) => {
  if (!binding?.userId) return null
  const { data } = await client.auth.getSession()
  const current = sessionBinding(data?.session)
  if (!current || current.userId !== binding.userId) return null
  const same = binding.sessionId ? current.sessionId === binding.sessionId : current.accessToken === binding.accessToken
  return same ? current.accessToken : null
}

export const updatePasswordWithBinding = async (client, binding, password, options = {}) => {
  try {
    const token = await boundAccessToken(client, binding)
    if (!token) return accountChanged(false)
    const body = { password }
    if (options?.nonce) body.nonce = options.nonce
    let response
    try {
      response = await fetch(`${client.authUrl}/user`, {
        method: 'PUT',
        headers: {
          apikey: client.supabaseKey,
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json;charset=UTF-8',
          'X-Supabase-Api-Version': '2024-01-01',
        },
        body: JSON.stringify(body),
      })
    } catch (err) {
      return { data: { user: null }, error: { code: 'network_error', status: 0, message: 'Network error. Please try again.' } }
    }
    let payload = null
    try {
      payload = await response.json()
    } catch (err) {
      payload = null
    }
    if (!response.ok) {
      return { data: { user: null }, error: {
        code: payload?.code || payload?.error_code || null,
        status: response.status,
        message: payload?.msg || payload?.message || payload?.error_description || payload?.error || 'Password update failed.',
      } }
    }
    const updated = payload?.user ?? payload
    if (updated?.id !== binding.userId) return { data: { user: null }, error: { code: 'account_mismatch', message: 'The password service answered for a different account.' } }
    if (!(await boundAccessToken(client, binding))) return accountChanged(true)
    return { data: { user: updated }, error: null }
  } catch (err) {
    return { data: { user: null }, error: { code: 'network_error', status: 0, message: 'Network error. Please try again.' } }
  }
}

export const clearMustChangePasswordWithBinding = async (client, binding) => {
  try {
    const token = await boundAccessToken(client, binding)
    if (!token) return accountChanged(false)
    return await client
      .from('user_profiles')
      .update({ must_change_password: false })
      .eq('id', binding.userId)
      .setHeader('Authorization', `Bearer ${token}`)
  } catch (err) {
    return { error: { code: 'network_error', message: 'Network error. Please try again.' } }
  }
}

// In-app reset page. A binding needs recovery provenance: the session of a
// PASSWORD_RECOVERY event, or for the forced flow (?force=1) the session the
// page opened with (INITIAL_SESSION). An ordinary sign-in never creates one,
// and once set it is never replaced while the page stays open.
export const beginResetBinding = () => {
  globalThis[RESET_SLOT] = { binding: null }
}
export const captureResetBinding = (event, session, forced) => {
  const slot = globalThis[RESET_SLOT]
  if (!slot || slot.binding || !session) return
  if (event === 'PASSWORD_RECOVERY' || (forced === true && event === 'INITIAL_SESSION')) {
    slot.binding = sessionBinding(session)
  }
}
export const resetBinding = () => globalThis[RESET_SLOT]?.binding ?? null
