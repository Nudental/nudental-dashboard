import React from 'react';
import {supabase} from '../lib/supabase';
const ownerRegisterDigest = '6ebbe1703c67dd73e44c8f0ac0964ad5303ef2e475d9192d3f6fb34c83df159e';

const __nuNyReportDigest = 'aa2cc50ea016d74447d31de89b7d598bd1291aa962a39613f179617d0ea91654';

async function ownerSubjectMatches(id, expected = ownerRegisterDigest) {
  if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return false;
  try {
    const bytes = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(id.toLowerCase()));
    return Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join('') === expected;
  } catch { return false; }
}

function useOwnerRegisterProfile(profile, user, blocked) {
  const [approval, setApproval] = React.useState(null);
  const role = profile?.role;
  const subject = !blocked && profile?.is_active === true && profile?.is_approved === true
    && profile.status === 'Active' && (role === 'super_admin' || role === 'regional_manager') && profile.id === user?.id ? user.id : null;
  React.useEffect(() => {
    if (!subject) { setApproval(null); return; }
    let current = true, generation = 0, timer;
    const observe = session => {
      const version = ++generation;
      clearTimeout(timer);
      setApproval(null);
      const expiry = Number(session?.expires_at) * 1000;
      if (session?.user?.id !== subject || !Number.isFinite(expiry) || expiry <= Date.now()) return;
      ownerSubjectMatches(subject,role === 'super_admin' ? ownerRegisterDigest : __nuNyReportDigest).then(matches => {
        if (!current || version !== generation || !matches || expiry <= Date.now()) return;
        setApproval({subject, role, expiry});
        timer = setTimeout(() => { if (current && generation === version) setApproval(null); }, Math.min(expiry - Date.now(), 2147483647));
      });
    };
    const sub = supabase.auth.onAuthStateChange((_event,session) => { if (current) observe(session); });
    supabase.auth.getSession().then(({data,error}) => {
      if (current && generation === 0) observe(error ? null : data?.session);
    }, () => { if (current && generation === 0) observe(null); });
    return () => { current = false; clearTimeout(timer); sub.data.subscription.unsubscribe(); };
  }, [subject, role]);
  const allowed = Boolean(subject && subject === approval?.subject && role === approval.role && approval.expiry > Date.now());
  return React.useMemo(() => profile ? {...profile, __nuRegisterOwner: allowed && role === 'super_admin', __nuCanReadRefundTotals: allowed} : profile, [profile, allowed, role]);
}

function canReadRawRegisters(p) { return p?.__nuRegisterOwner === true; }

export { useOwnerRegisterProfile, canReadRawRegisters, ownerSubjectMatches };
