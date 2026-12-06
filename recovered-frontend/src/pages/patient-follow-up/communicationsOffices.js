import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { communicationsOfficeKey } from '../../config/communicationsAccess';

// Offices an 'assigned' communications user may choose from: their own
// confirmed assignments, read through the existing self-read paths (their
// profile's office and their own user_office_assignments rows, an all-office
// assignment meaning every office), limited to active offices the portal knows.
// Used only by Office Texts / Internal Campaigns; global office navigation is
// untouched. Any read failure is an error (no frame), never a fallback.
export async function loadCommunicationsOffices(userId, profileOfficeId) {
  const { data: rows, error } = await supabase
    .from('user_office_assignments').select('office_id, all_offices').eq('user_id', userId);
  if (error || !Array.isArray(rows)) throw new Error('assignments unavailable');
  const all = rows.some(row => row?.all_offices === true);
  const ids = [...new Set([profileOfficeId, ...rows.map(row => row?.office_id)].filter(id => typeof id === 'string' && id))];
  if (!all && !ids.length) return [];
  let query = supabase.from('offices').select('id, name').eq('is_active', true);
  if (!all) query = query.in('id', ids);
  const { data: offices, error: officeError } = await query.order('name', { ascending: true });
  if (officeError || !Array.isArray(offices)) throw new Error('offices unavailable');
  return offices
    .map(office => ({ id: office.id, name: office.name, key: communicationsOfficeKey(office.id) }))
    .filter(office => office.key);
}

// State is keyed by the signed-in user id: a result for a previous account is
// never shown to the next one.
export function useCommunicationsOffices(enabled, userId, profileOfficeId) {
  const principal = enabled && userId ? `${userId}\0${profileOfficeId || ''}` : null;
  const [state, setState] = useState({ principal: null, offices: null, error: false });
  useEffect(() => {
    if (!principal) return undefined;
    let active = true;
    loadCommunicationsOffices(userId, profileOfficeId)
      .then(offices => { if (active) setState({ principal, offices, error: false }); })
      .catch(() => { if (active) setState({ principal, offices: [], error: true }); });
    return () => { active = false; };
  }, [principal, userId, profileOfficeId]);
  const current = state.principal === principal && principal !== null;
  return { loading: Boolean(principal) && !current, offices: current ? state.offices : [], error: current && state.error };
}
