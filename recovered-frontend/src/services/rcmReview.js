// Office scope for the approved hosted QA staff decision (ported from
// codex/release-5685575a-qa 39e3486). Only getReviewScope is used by the
// office monthly report; the QA branch's unused review-tab and gateway helpers
// are not carried into release sources.
import { supabase } from '../lib/supabase';

export const reviewRoles = ['office_manager', 'regional_manager', 'staff'];

export async function getReviewScope(profile) {
  if (!profile?.id || !profile.is_active || !profile.is_approved || profile.status !== 'Active') {
    return { offices: [], grants: [] };
  }
  const [assignments, named] = await Promise.all([
    supabase.from('user_office_assignments').select('office_id,all_offices').eq('user_id', profile.id),
    profile.role === 'office_manager'
      ? { data: [], error: null }
      : supabase.from('staff_workflow_grants').select('permission').eq('user_id', profile.id),
  ]);
  if (assignments.error || named.error) throw new Error('Could not verify office access.');
  // Office managers: only rows explicitly all_offices === false count, as in the
  // backend resolver; wildcard and null/missing/non-boolean rows add nothing.
  const memberships = profile.role === 'office_manager'
    ? assignments.data.filter(assignment => assignment.all_offices === false)
    : assignments.data;
  const ids = [...new Set([profile.office_id, ...memberships.map(assignment => assignment.office_id)].filter(Boolean))];
  const all = memberships.some(assignment => assignment.all_offices === true);
  if (!all && !ids.length) return { offices: [], grants: [] };
  let offices = supabase.from('offices').select('id,name').eq('is_active', true).order('name');
  if (!all) offices = offices.in('id', ids);
  const {data, error} = await offices;
  if (error) throw new Error('Could not verify office access.');
  return {offices: data || [], grants: named.data.map(g => g.permission)};
}
