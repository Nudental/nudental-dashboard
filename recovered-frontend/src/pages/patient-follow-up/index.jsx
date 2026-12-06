import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { supabase } from '../../lib/supabase';
import { followupDestination } from './destination';
import { AccessDenied } from '../../hooks/useRbacGuard';
import { communicationsAccess } from '../../config/communicationsAccess';
import { useCommunicationsOffices } from './communicationsOffices';
import { DASHBOARD_PORTAL_ORIGIN } from '../../config/dashboardEnvironment';

// Production: the fixed practice portal. QA: only the named synthetic QA service, or none.
const practiceApi = DASHBOARD_PORTAL_ORIGIN;

export default function PatientFollowup({ officeCalls = false, communications = '' }) {
  const { user, userProfile } = useAuth();
  const location = useLocation();
  const frame = useRef(null);
  const destination = followupDestination(location);
  const frameUrl = new URL(communications ? '/social-growth/messaging-portal' : '/social-growth/portal', practiceApi || 'https://portal.invalid');
  const { searchParams, hash } = new URL(destination, window.location.origin);
  // Communications: decided for the signed-in principal only (never a stale profile).
  const principalReady = Boolean(user?.id && userProfile?.id === user.id);
  const access = communications && principalReady ? communicationsAccess(userProfile) : null;
  const assigned = useCommunicationsOffices(access === 'assigned', user?.id, userProfile?.office_id, userProfile?.role);
  // The chosen office is remembered per account; anything not in the user's own list is ignored.
  const [choice, setChoice] = useState({ who: null, key: null });
  const chosen = choice.who === user?.id ? assigned.offices.find(office => office.key === choice.key) : null;
  const assignedOffice = access === 'assigned' ? (chosen || assigned.offices[0] || null)?.key ?? null : null;
  // Assigned users see only their own office, whatever the link asks for.
  frameUrl.searchParams.set('office', access === 'assigned' ? (assignedOffice || 'none') : (searchParams.get('office') || 'all'));
  if (access === 'assigned') frameUrl.searchParams.set('access', 'assigned-read');
  frameUrl.searchParams.set('parent', window.location.origin);
  if (officeCalls) frameUrl.searchParams.set('view', 'office-calls');
  if (communications) frameUrl.searchParams.set('view', communications);
  if (hash) frameUrl.searchParams.set('ref', hash.slice('#request='.length));

  useEffect(() => {
    let active = true;
    const send = (session) => {
      if (!active) return;
      const token = session?.user?.id === user?.id ? session?.access_token : null;
      frame.current?.contentWindow?.postMessage({ type: 'nu.followup.session', token }, practiceApi);
    };
    const onMessage = async (event) => {
      if (event.origin !== practiceApi || event.source !== frame.current?.contentWindow ||
          event.data?.type !== 'nu.followup.ready') return;
      const { data } = await supabase.auth.getSession();
      send(data?.session);
    };
    window.addEventListener('message', onMessage);
    const { data } = supabase.auth.onAuthStateChange((_event, session) => send(session));
    return () => {
      active = false;
      window.removeEventListener('message', onMessage);
      data.subscription.unsubscribe();
    };
  }, [user?.id]);

  if (!practiceApi) {
    return <div id="portal-unconfigured" className="p-8 text-sm text-muted-foreground" role="status">This page isn't available in this environment.</div>;
  }

  if (communications) {
    const title = communications === 'office-texts' ? 'Office Texts' : 'Internal Campaigns';
    if (!principalReady || (access === 'assigned' && assigned.loading)) {
      return <div className="p-8 text-sm text-muted-foreground" role="status">Loading {title}…</div>;
    }
    if (!access) return <AccessDenied title={title} message={`${title} is not available for your account.`} />;
    if (access === 'assigned' && assigned.error) {
      return <AccessDenied title={title} message={`Your office assignments could not be verified. ${title} is unavailable; please retry.`} />;
    }
    if (access === 'assigned' && !assignedOffice) {
      return <AccessDenied title={title} message={`${title} needs an assigned office on your account.`} />;
    }
  }

  const portal = <iframe ref={frame} key={frameUrl.href} title={communications ? (communications === 'office-texts' ? 'Office Texts' : 'Internal Campaigns') : officeCalls ? 'Office Calls' : 'Patient Follow-up'}
    src={frameUrl.href} referrerPolicy="no-referrer" sandbox={`allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox${communications ? ' allow-forms' : ''}`}
    className="block w-full border-0" style={{ minHeight: 'calc(100vh - var(--header-height, 64px))' }} />;
  if (access !== 'assigned' || assigned.offices.length < 2) return portal;
  // Communications-only chooser across the user's own assigned offices.
  return (
    <div>
      <label className="flex items-center gap-2 px-4 py-2 text-sm text-muted-foreground">
        Office
        <select id="communications-office" className="border border-border rounded px-2 py-1 text-foreground bg-background"
          value={assignedOffice} onChange={(event) => setChoice({ who: user?.id, key: event.target.value })}>
          {assigned.offices.map(office => <option key={office.key} value={office.key}>{office.name}</option>)}
        </select>
      </label>
      {portal}
    </div>
  );
}
