// Candidate shared by the four reviewed handlers. Call before parsing a body,
// constructing a provider client, selecting recipients or entering any existing workflow.
export async function scheduledNoticeGuard(request, kind, getEnv) {
  const allowedKinds = ['eod', 'monthly', 'payroll', 'rcm'];
  if (!allowedKinds.includes(kind)) return new Response(null, { status: 503 });
  if (request.method !== 'POST') return new Response(null, { status: 405 });
  const prefix = 'NU_NOTICE_' + kind.toUpperCase();
  const digestHex = getEnv(prefix + '_SHA256');
  const mode = getEnv(prefix + '_MODE');
  if (!/^[0-9a-f]{64}$/.test(digestHex ?? '') || !['canary', 'deliver'].includes(mode)) {
    return new Response(null, { status: 503 });
  }
  const bearer = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get('authorization') ?? '');
  if (!bearer) return new Response(null, { status: 401 });
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(bearer[1])));
  let difference = 0;
  for (let i = 0; i < bytes.length; i++) {
    difference |= bytes[i] ^ parseInt(digestHex.slice(i * 2, i * 2 + 2), 16);
  }
  if (difference !== 0) return new Response(null, { status: 401 });
  if (mode === 'canary') {
    return new Response(null, { status: 204, headers: { 'X-Nu-Notice-Mode': 'canary' } });
  }
  return null; // Only this explicit mode permits the handler to continue.
}
