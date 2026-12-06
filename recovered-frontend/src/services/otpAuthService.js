import { DASHBOARD_API_ORIGIN } from '../config/dashboardEnvironment';

const BASE = DASHBOARD_API_ORIGIN + '/v2/auth';

async function request(path, token, payload) {
  if (!token) return null;
  try {
    // The caller verified this specific sign-in session. A shared fetch helper
    // that substitutes the latest bearer would change the subject mid-request.
    const response = await fetch(BASE + path, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      credentials: 'include',
      cache: 'no-store',
      redirect: 'error',
      ...(payload ? { body: JSON.stringify(payload) } : {}),
    });
    if (response.status !== 200) return null;
    const data = await response.json();
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

export async function checkTrustedDevice(token) {
  const data = await request('/check-trusted-device', token);
  if (
    data?.trusted === true &&
    Object.keys(data).every((key) => key === 'trusted' || key === 'reason') &&
    (!Object.hasOwn(data, 'reason') || ['otp_disabled', 'role_exempt'].includes(data.reason))
  ) {
    return { trusted: true };
  }
  if (
    data?.trusted === false &&
    data.challenge_required === true &&
    Object.keys(data).every((key) =>
      ['trusted', 'challenge_required', 'delivery_hint'].includes(key),
    ) &&
    (!Object.hasOwn(data, 'delivery_hint') || typeof data.delivery_hint === 'string')
  ) {
    return { trusted: false, challenge_required: true, delivery_hint: data.delivery_hint };
  }
  return null;
}

export async function sendLoginOtp(token) {
  const data = await request('/send-login-otp', token);
  if (data?.sent === true && !data.dry_run && !data.error && !data._failOpen) return { sent: true };
  return { sent: false, reason: data?.error || data?.reason || 'delivery_failed' };
}

export async function verifyLoginOtp({ code, trustBrowser }, token) {
  const data = await request('/verify-login-otp', token, {
    otp_code: code,
    trust_device: trustBrowser,
  });
  if (
    data?.verified === true &&
    Object.keys(data).every((key) => ['verified', 'device_trusted', 'trust_days'].includes(key)) &&
    (!Object.hasOwn(data, 'trust_days') ||
      (data.device_trusted === true &&
        Number.isSafeInteger(data.trust_days) &&
        data.trust_days > 0)) &&
    (!Object.hasOwn(data, 'device_trusted') || typeof data.device_trusted === 'boolean')
  ) {
    return { verified: true };
  }
  return {
    verified: false,
    reason: data?.error || data?.reason || 'api_error',
    attempts_remaining: data?.attempts_remaining,
  };
}
