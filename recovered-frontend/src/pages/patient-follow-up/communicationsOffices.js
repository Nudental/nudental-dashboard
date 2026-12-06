import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { communicationsOfficeKey } from '../../config/communicationsAccess';

// Offices an 'assigned' communications user may choose from: their own
// explicit assignments, read through the existing self-read paths (their
// profile's primary office and the office_id of their own
// user_office_assignments rows), limited to active offices the portal knows.
// A wildcard (all_offices) row grants nothing here: for these assigned-read
// roles only explicit offices count. Owner/Ny full scope is separate.
// Office managers follow the backend resolver exactly: their profile office
// plus rows that are explicitly all_offices === false and name an office.
// A wildcard row, or a row whose all_offices is null/missing/not a boolean,
// contributes nothing, not even its office_id. Staff rows are unchanged.
// Used only by Office Texts / Internal Campaigns; global office navigation is
// untouched. Any read failure is an error (no frame), never a fallback.
export function explicitAssignmentOfficeIds(rows, role) {
  return rows
    .filter(row => role !== 'office_manager' || row?.all_offices === false)
    .map(row => row?.office_id);
}

export async function loadCommunicationsOffices(userId, profileOfficeId, role) {
  const { data: rows, error } = await supabase
    .from('user_office_assignments').select('office_id, all_offices').eq('user_id', userId);
  if (error || !Array.isArray(rows)) throw new Error('assignments unavailable');
  const ids = [...new Set([profileOfficeId, ...explicitAssignmentOfficeIds(rows, role)].filter(id => typeof id === 'string' && id))];
  if (!ids.length) return [];
  const { data: offices, error: officeError } = await supabase
    .from('offices').select('id, name').eq('is_active', true).in('id', ids).order('name', { ascending: true });
  if (officeError || !Array.isArray(offices)) throw new Error('offices unavailable');
  return offices
    .map(office => ({ id: office.id, name: office.name, key: communicationsOfficeKey(office.id) }))
    .filter(office => office.key);
}

// State is keyed by the signed-in user id: a result for a previous account is
// never shown to the next one.
export function useCommunicationsOffices(enabled, userId, profileOfficeId, role) {
  const principal = enabled && userId ? `${userId}\0${profileOfficeId || ''}\0${role || ''}` : null;
  const [state, setState] = useState({ principal: null, offices: null, error: false });
  useEffect(() => {
    if (!principal) return undefined;
    let active = true;
    loadCommunicationsOffices(userId, profileOfficeId, role)
      .then(offices => { if (active) setState({ principal, offices, error: false }); })
      .catch(() => { if (active) setState({ principal, offices: [], error: true }); });
    return () => { active = false; };
  }, [principal, userId, profileOfficeId, role]);
  const current = state.principal === principal && principal !== null;
  return { loading: Boolean(principal) && !current, offices: current ? state.offices : [], error: current && state.error };
}
