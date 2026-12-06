import {useOwnerRegisterProfile} from '../config/ownerRegister';
import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { checkTrustedDevice, sendLoginOtp, verifyLoginOtp } from '../services/otpAuthService';

const AuthContext = createContext({})

export const useAuth = () => {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider')
  }
  return context
}

// Profile fields required for the gate — no raw UUIDs exposed in UI
const PROFILE_GATE_FIELDS = 'id, email, full_name, username, role, office_id, status, is_active, is_approved, must_change_password, profile_photo_url, phone, phone_number, phone_verified, job_title, theme, has_executive_view, created_at'

// Evaluate the gate result from a profile row.
// Returns: 'blocked' | 'must_change_password' | 'ok'
function evaluateGate(profile) {
  if (!profile) return 'blocked'
  if (
    profile?.status !== 'Active' ||
    profile?.is_active !== true ||
    profile?.is_approved !== true
  ) {
    return 'blocked'
  }
  if (profile?.must_change_password === true) return 'must_change_password'
  return 'ok'
}

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null)
  const [userProfile, setUserProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [profileLoading, setProfileLoading] = useState(false)

  // Profile gate state: 'loading' | 'blocked' | 'must_change_password' | 'ok' | 'otp_required' | null (no session)
  const [profileGateStatus, commitProfileGateStatus] = useState('loading')
  const [profileGateMessage, setProfileGateMessage] = useState('')

  const principal = useRef({ id: null })
  const renderAccount = principal.current
  const principalSession = useRef(null)
  const pendingProfile = useRef(null)
  const blockedNotice = useRef(null)
  const otpChallenge = useRef(null)
  const profileGateStatusRef = useRef('loading')
  const setProfileGateStatus = useCallback(status => {
    if (status !== 'otp_required') otpChallenge.current = null
    profileGateStatusRef.current = status
    commitProfileGateStatus(status)
  }, [])

  // OTP gate state
  // otpDeliveryHint: masked email from backend (e.g. "a***@nudental.com")
  const [otpDeliveryHint, setOtpDeliveryHint] = useState('')

  // Forced password change confirmation: { account, phase: 'confirmed' | 'completing' }.
  // Kept here, keyed to the principal, so the confirmation survives page
  // remounts and is never shown to a different sign-in.
  const [passwordChange, commitPasswordChange] = useState(null)
  const passwordChangeRef = useRef(null)
  const setPasswordChange = useCallback(next => {
    passwordChangeRef.current = next
    commitPasswordChange(next)
  }, [])

  const runOtpCheck = useCallback(async (account, onResolved) => {
    const binding = principalSession.current
    let result
    try {
      const token = await boundToken(binding)
      if (principal.current !== account) return null
      result = token ? await checkTrustedDevice(token) : null
      if (!await boundToken(binding)) result = null
    } catch {
      result = null
    }
    if (principal.current !== account) return null
    let status = 'otp_unavailable'
    if (result?.trusted === true) {
      status = 'ok'
    } else if (result?.trusted === false && result.challenge_required === true) {
      otpChallenge.current = {account, binding}
      status = 'otp_required'
    }
    setOtpDeliveryHint(status === 'otp_required' ? result.delivery_hint || '' : '')
    setProfileGateStatus(status)
    onResolved?.(status)
    return status
  }, [setProfileGateStatus])

  const blockAccount = useCallback(async (account, message) => {
    if (principal.current !== account) return null
    blockedNotice.current = message
    setUserProfile(null)
    setProfileGateMessage(message)
    setProfileGateStatus('blocked')
    await supabase.auth.signOut({scope: 'local'})
    return 'blocked'
  }, [setProfileGateStatus])

  // ─── Profile gate fetch ───────────────────────────────────────────────────
  // Fetches user_profiles, evaluates gate, signs out blocked users.
  // If profile gate passes ('ok'), runs OTP check.
  const fetchProfileAndEvaluateGate = useCallback(async (account, retry = false) => {
    const userId = account.id
    if (!userId) {
      setProfileGateStatus(null)
      setProfileGateMessage('')
      setUserProfile(null)
      setProfileLoading(false)
      return null
    }

    // V742 idempotency guard: if the gate is already resolved as 'ok', do not
    // reset to 'loading' and do not re-run the full gate evaluation.
    // This prevents tab-focus events (INITIAL_SESSION re-fire, TOKEN_REFRESHED)
    // from triggering "Verifying account access…" on an already-approved session.
    if (account !== principal.current || pendingProfile.current === account) return null
    if (!retry && ['ok','otp_required','otp_unavailable'].includes(profileGateStatusRef.current)) {
      return profileGateStatusRef.current
    }

    pendingProfile.current = account
    setProfileLoading(true)
    setProfileGateStatus('loading')

    try {
      const { data, error } = await supabase
        ?.from('user_profiles')
        ?.select(PROFILE_GATE_FIELDS)
        ?.eq('id', userId)
        ?.single()
      if (principal.current !== account) return null

      if (error) {
        console.error('[AuthContext] Profile fetch error:', error?.code, error?.message)
        return await blockAccount(account, 'Unable to verify your account profile. Please contact your administrator.')
      }

      const gateResult = evaluateGate(data)
      if (gateResult === 'blocked') {
        return await blockAccount(account, 'Your dashboard account is not active. Please contact your administrator.')
      }

      // Profile is valid — store it
      setUserProfile(data)
      setProfileGateMessage('')

      if (gateResult === 'must_change_password') {
        setProfileGateStatus('must_change_password')
        return 'must_change_password'
      }

      // Profile gate passed ('ok') — now run OTP check
      // Set to 'loading' briefly while OTP check runs
      setProfileGateStatus('loading')
      return await runOtpCheck(account)
    } catch (err) {
      if (principal.current !== account) return null
      console.error('[AuthContext] Unexpected profile gate error:', err)
      return blockAccount(account, 'Unable to verify your account profile. Please contact your administrator.')
    } finally {
      if (pendingProfile.current === account) pendingProfile.current = null
      if (principal.current === account) setProfileLoading(false)
    }
  }, [runOtpCheck, blockAccount])

  // ─── Auth state change handler ────────────────────────────────────────────
  const handleAuthStateChange = useCallback((event, session) => {
    const id = session?.user?.id ?? null
    const previousSession = principalSession.current
    const nextSession = sessionBinding(principal.current, session)
    const newSession = previousSession && nextSession && (previousSession.sessionId
      ? previousSession.sessionId !== nextSession.sessionId : previousSession.accessToken !== nextSession.accessToken)
    if (principal.current.id !== id || newSession) {
      if (id) blockedNotice.current = null
      principal.current = id ? { id } : { id, signedOutFrom: principal.current }
      pendingProfile.current = null
      setUserProfile(null)
      setProfileLoading(Boolean(id))
      setProfileGateStatus(id ? 'loading' : null)
      setProfileGateMessage('')
      setOtpDeliveryHint('')
      setPasswordChange(null)
    }
    // Remember the sign-in session (user + JWT session_id) for this principal.
    // Password forms bind to it through authBinding below.
    principalSession.current = sessionBinding(principal.current, session)
    setUser(session?.user ?? null)
    setLoading(false)

    if (session?.user) {
      // Events that always run the full gate (new login or explicit auth action):
      //   - null        → initial getSession() call on app boot (gate not yet started)
      //   - SIGNED_IN   → user just logged in
      //   - PASSWORD_RECOVERY → password reset flow
      //
      // Events that skip the gate when it is already resolved:
      //   - INITIAL_SESSION → Supabase re-fires this on tab focus via its internal
      //                       visibilitychange handler; must NOT reset the gate mid-session
      //   - TOKEN_REFRESHED → JWT auto-refresh; session still valid, gate already passed
      //   - USER_UPDATED    → auth metadata change; gate already passed
      //
      // V738: TOKEN_REFRESHED / USER_UPDATED skip gate when resolved
      // V740: INITIAL_SESSION also skips gate when resolved (tab-focus fix)
      // V742: All non-unconditional events use ref-based guard (no stale-closure race)

      const isUnconditionalGateEvent =
        event === null ||          // initial getSession() call — gate not yet started
        event === 'SIGNED_IN' ||
        event === 'PASSWORD_RECOVERY';

      if (isUnconditionalGateEvent) {
        // Full gate evaluation: profile fetch → evaluateGate → OTP check
        fetchProfileAndEvaluateGate(principal.current)
      } else {
        // INITIAL_SESSION, TOKEN_REFRESHED, USER_UPDATED — and any future events.
        // V742: Use ref for synchronous, race-condition-free gate status check.
        // If the gate is already resolved, do nothing — preserve current state.
        // If the gate has not yet resolved (null or 'loading'), run full evaluation
        // as a safety fallback so the user is not left in a permanent loading state.
        const currentStatus = profileGateStatusRef?.current
        if (
          currentStatus !== 'ok' &&
          currentStatus !== 'otp_required' &&
          currentStatus !== 'otp_unavailable' &&
          currentStatus !== 'blocked' &&
          currentStatus !== 'must_change_password'
        ) {
          // Gate not yet resolved — run full evaluation as a safety fallback
          fetchProfileAndEvaluateGate(principal.current)
        }
        // else: gate already resolved — skip re-run, preserve state
      }
    } else {
      setUserProfile(null)
      setProfileLoading(false)
      setProfileGateStatus(blockedNotice.current ? 'blocked' : null)
      setProfileGateMessage(blockedNotice.current || '')
      setOtpDeliveryHint('')
    }
  }, [fetchProfileAndEvaluateGate])

  useEffect(() => {
    let mounted = true
    let observedAuth = false
    const { data: { subscription } } = supabase?.auth?.onAuthStateChange((event, session) => {
      if (!mounted) return
      observedAuth = true
      handleAuthStateChange(event, session)
    })
    supabase?.auth?.getSession()?.then(({ data: { session } }) => {
      if (mounted && !observedAuth) handleAuthStateChange(null, session)
    })?.catch(() => {
      if (!mounted || observedAuth) return
      setLoading(false)
      setProfileLoading(false)
      setProfileGateStatus(null)
    })
    return () => {
      mounted = false
      subscription?.unsubscribe()
    }
  }, [handleAuthStateChange])

  // ─── Auth methods ─────────────────────────────────────────────────────────
  const signIn = async (email, password) => {
    try {
      const { data, error } = await supabase?.auth?.signInWithPassword({ email, password })
      return { data, error }
    } catch (error) {
      return { error: { message: 'Network error. Please try again.' } }
    }
  }

  const signInWithUsername = async (username, password) => {
    try {
      const { data: emailData, error: rpcError } = await supabase
        ?.rpc('get_email_by_username', { p_username: username?.trim()?.toLowerCase() })
      if (rpcError || !emailData) {
        return { error: { message: 'Invalid username or password.' } }
      }
      const { data, error } = await supabase?.auth?.signInWithPassword({ email: emailData, password })
      return { data, error }
    } catch (error) {
      return { error: { message: 'Network error. Please try again.' } }
    }
  }

  const signOut = async () => {
    const account = renderAccount
    if (account !== principal.current || account.id !== (user?.id ?? null)) return {superseded: true}
    blockedNotice.current = null
    try {
      // scope:'local' clears only the local Supabase session (localStorage tokens).
      // IMPORTANT: nu_device_token (HttpOnly cookie set by api.nudashboard.com) is
      // intentionally NOT cleared here — it must persist across logout/login cycles
      // so the trusted-browser OTP check works correctly on re-login.
      // No document.cookie manipulation. No broad cookie clearing.
      const { error } = await supabase?.auth?.signOut({ scope: 'local' })
      const latest = principal.current
      if (latest !== account && (latest.id || latest.signedOutFrom !== account)) return {superseded: true, error}
      if (!error) {
        setUser(null)
        setUserProfile(null)
        setProfileLoading(false)
        setProfileGateStatus(null)
        setProfileGateMessage('')
        setOtpDeliveryHint('')
      }
      return { error }
    } catch (error) {
      return { error: { message: 'Network error. Please try again.' } }
    }
  }

  const updateProfile = async (updates) => {
    const account = renderAccount
    if (principal.current !== account || account.id !== (user?.id ?? null)) return {error: {message: 'Account changed.'}}
    if (!user) return { error: { message: 'No user logged in' } }
    try {
      const { data, error } = await supabase
        ?.from('user_profiles')
        ?.update(updates)
        ?.eq('id', user?.id)
        ?.select()
        ?.single()
      if (account !== principal.current) return {error: {message: 'Account changed.'}}
      if (!error) setUserProfile(data)
      return { data, error }
    } catch (error) {
      return { error: { message: 'Network error. Please try again.' } }
    }
  }

  // ─── Session-bound password operations ───────────────────────────────────
  // The shared client sends auth.updateUser() and table writes with whichever
  // session it holds when the request leaves, which another tab can replace.
  // Password forms therefore submit with the authBinding of the render that
  // created their handler and send each request with that session's own token. A request
  // leaves only while the client still holds the same sign-in session (same user
  // and session_id) for the same rendered account; later results are discarded.
  const sessionBinding = (account, session) => {
    const accessToken = session?.access_token
    const userId = session?.user?.id
    if (!account?.id || typeof accessToken !== 'string' || userId !== account.id) return null
    let claims = null
    try {
      const part = accessToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
      claims = JSON.parse(atob(part + '='.repeat((4 - part.length % 4) % 4)))
    } catch (err) {
      return null
    }
    if (claims?.sub !== userId) return null
    return Object.freeze({
      account,
      userId,
      sessionId: typeof claims?.session_id === 'string' ? claims.session_id : null,
      accessToken,
    })
  }

  const boundToken = async (binding) => {
    if (!binding || binding.account !== principal.current || binding.userId !== principal.current.id) return null
    const { data } = await supabase.auth.getSession()
    if (binding.account !== principal.current) return null
    const current = sessionBinding(binding.account, data?.session)
    if (!current) return null
    const sameSession = binding.sessionId
      ? current.sessionId === binding.sessionId
      : current.accessToken === binding.accessToken
    return sameSession ? current.accessToken : null
  }

  const accountChanged = (sent) => ({
    error: sent
      ? {code: 'account_changed_after_send', message: 'Your sign-in changed while this was saving. Any change applied only to the account that started it. Please sign in again to continue.'}
      : {code: 'account_changed', message: 'Your sign-in changed before this was sent. Nothing was changed. Reload the page and try again.'},
  })

  // Sends PUT /auth/v1/user with the bound session's token instead of the
  // shared client's current session. Error fields follow auth-js.
  const updatePasswordBound = async (binding, password, options = {}) => {
    try {
      const token = await boundToken(binding)
      if (!token) return accountChanged(false)
      const body = {password}
      if (options?.nonce) body.nonce = options.nonce
      let response
      try {
        response = await fetch(`${supabase.authUrl}/user`, {
          method: 'PUT',
          headers: {
            apikey: supabase.supabaseKey,
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json;charset=UTF-8',
            'X-Supabase-Api-Version': '2024-01-01',
          },
          body: JSON.stringify(body),
        })
      } catch (err) {
        return {error: {code: 'network_error', status: 0, message: 'Network error. Please try again.'}}
      }
      let payload = null
      try {
        payload = await response.json()
      } catch (err) {
        payload = null
      }
      if (!response.ok) {
        return {error: {
          code: payload?.code || payload?.error_code || null,
          status: response.status,
          message: payload?.msg || payload?.message || payload?.error_description || payload?.error || 'Password update failed.',
        }}
      }
      const updated = payload?.user ?? payload
      if (updated?.id !== binding.userId) return {error: {code: 'account_mismatch', message: 'The password service answered for a different account.'}}
      if (binding.account !== principal.current) return accountChanged(true)
      return {data: {user: updated}, error: null}
    } catch (err) {
      return {error: {code: 'network_error', status: 0, message: 'Network error. Please try again.'}}
    }
  }

  // Called by the change-password page after a successful bound password
  // update to clear must_change_password, then run the OTP check before 'ok'.
  const clearMustChangePassword = async (binding) => {
    const account = renderAccount
    if (principal.current !== account || !account.id || account.id !== (user?.id ?? null)) return accountChanged(false)
    if (!binding || binding.account !== account) return accountChanged(false)
    try {
      const token = await boundToken(binding)
      if (!token) return accountChanged(false)
      const { data, error } = await supabase
        ?.from('user_profiles')
        ?.update({ must_change_password: false })
        ?.eq('id', binding.userId)
        ?.select(PROFILE_GATE_FIELDS)
        ?.setHeader('Authorization', `Bearer ${token}`)
        ?.single()
      if (account !== principal.current) return accountChanged(true)
      if (error) {
        console.error('[AuthContext] clearMustChangePassword error:', error?.message)
        return { error }
      }
      setUserProfile(data)
      // The gate stays where it is while the page shows its confirmation;
      // finishPasswordChange() then runs the OTP check before advancing.
      setPasswordChange({ account, phase: 'confirmed' })
      return { data }
    } catch (err) {
      return { error: { message: 'Network error. Please try again.' } }
    }
  }

  // Called by the change-password page when its confirmation ends (countdown or
  // button). Runs the OTP check for the same account; when the gate opens, the
  // page is sent to the dashboard in the same update, so it never remounts as a
  // fresh form. If OTP is required, MainLayout moves to the challenge instead.
  const finishPasswordChange = (go) => {
    const account = renderAccount
    const current = passwordChangeRef.current
    if (!current || current.account !== account || principal.current !== account || current.phase !== 'confirmed') return false
    setPasswordChange({ account, phase: 'completing' })
    runOtpCheck(account, (status) => {
      if (principal.current !== account || passwordChangeRef.current?.account !== account) return
      setPasswordChange(null)
      if (status === 'ok') go('/', { replace: true })
    })
    return true
  }

  const retryDeviceCheck = () => {
    if (renderAccount === principal.current && profileGateStatusRef.current === 'otp_unavailable') {
      return fetchProfileAndEvaluateGate(renderAccount, true)
    }
  }

  const challenge = otpChallenge.current
  const currentChallenge = () => challenge && challenge === otpChallenge.current &&
    challenge.account === principal.current && profileGateStatusRef.current === 'otp_required'
  const sendChallengeCode = async () => {
    const token = currentChallenge() && await boundToken(challenge.binding)
    if (!token || !currentChallenge()) return {sent:false, reason:'account_changed'}
    const result = await sendLoginOtp(token)
    return (await boundToken(challenge.binding)) && currentChallenge() ? result : {sent:false, reason:'account_changed'}
  }
  const verifyChallengeCode = async input => {
    const token = currentChallenge() && await boundToken(challenge.binding)
    if (!token || !currentChallenge()) return {verified:false, reason:'account_changed'}
    const result = await verifyLoginOtp(input, token)
    if (!(await boundToken(challenge.binding)) || !currentChallenge()) return {verified:false, reason:'account_changed'}
    if (result.verified === true) {
      setProfileGateStatus('ok')
      setOtpDeliveryHint('')
    }
    return result
  }

  // Account and sign-in session this render belongs to. A handler created in
  // this render keeps it, so a later account or session change is detected at
  // dispatch.
  const renderSession = principalSession.current
  const authBinding = renderSession && renderSession.account === renderAccount && renderAccount.id === (user?.id ?? null)
    ? renderSession
    : null

  // [confirmed, setter] for the change-password page. Confirmation is owned by
  // the provider (set by clearMustChangePassword) and only for this account.
  const passwordConfirmed = Boolean(passwordChange && passwordChange.account === renderAccount && renderAccount.id === (user?.id ?? null))
  const passwordChangeState = [passwordConfirmed, () => {}]

  const currentProfile = userProfile?.id === user?.id ? userProfile : null
  const registerProfile = useOwnerRegisterProfile(currentProfile,user,loading || profileLoading || profileGateStatus !== "ok");
  const value = {
    user,
    userProfile: profileGateStatus === 'ok' ? registerProfile : null,
    loading,
    profileLoading,
    // Gate
    profileGateStatus,
    profileGateMessage,
    clearMustChangePassword,
    // Session-bound password operations
    authBinding,
    updatePasswordBound,
    passwordChangeState,
    finishPasswordChange,
    // OTP gate
    otpDeliveryHint,
    retryDeviceCheck,
    sendChallengeCode,
    verifyChallengeCode,
    // Auth methods
    signIn,
    signInWithUsername,
    signOut,
    updateProfile,
    isAuthenticated: !!user,
  }

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}
