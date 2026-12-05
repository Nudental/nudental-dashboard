import {hasEassistReference, eassistAvailability} from '../config/eassistReference';
import { supabase } from '../lib/supabase';
import { dashboardFetch } from '../lib/dashboardFetch';
import { DASHBOARD_API_ORIGIN } from '../config/dashboardEnvironment';

export const reviewRoles = ['office_manager', 'regional_manager', 'staff'];

async function hasRegionalInsuranceReview(profile) {
  if (profile.role !== 'regional_manager') return false;
  const required = ['finance.rcm.view', 'finance.rcm.eassist_daily.view'];
  const [reviewer, flags] = await Promise.all([
    supabase.from('insurance_daily_reviewers').select('user_id').eq('user_id', profile.id).maybeSingle(),
    supabase.from('role_permissions').select('permission,enabled').eq('role', profile.role)
      .in('permission', required).eq('enabled', true),
  ]);
  return !reviewer.error && reviewer.data?.user_id === profile.id && !flags.error
    && required.every(permission => flags.data?.some(flag => flag.permission === permission && flag.enabled === true));
}

export async function getReviewScope(profile) {
  if (!profile?.id || !profile.is_active || !profile.is_approved || profile.status !== 'Active') {
    return { offices: [], grants: [] };
  }
  const [assignments, named, regionalInsuranceReview] = await Promise.all([
    supabase.from('user_office_assignments').select('office_id,all_offices').eq('user_id', profile.id),
    profile.role === 'office_manager'
      ? { data: [], error: null }
      : supabase.from('staff_workflow_grants').select('permission').eq('user_id', profile.id),
    hasRegionalInsuranceReview(profile),
  ]);
  if (assignments.error || named.error) throw new Error('Could not verify office access.');
  const memberships = profile.role === 'office_manager'
    ? assignments.data.filter(assignment => assignment.all_offices !== true)
    : assignments.data;
  const ids = [...new Set([profile.office_id, ...memberships.map(assignment => assignment.office_id)].filter(Boolean))];
  const all = memberships.some(assignment => assignment.all_offices === true);
  if (!all && !ids.length) return { offices: [], grants: [] };
  let offices = supabase.from('offices').select('id,name').eq('is_active', true).order('name');
  if (!all) offices = offices.in('id', ids);
  const {data, error} = await offices;
  if (error) throw new Error('Could not verify office access.');
  return {offices: data || [], grants: named.data.map(g => g.permission), regionalInsuranceReview};
}

export function reviewTabs(role, grants, hasPermission, regionalInsuranceReview = false) {
  const named = key => grants.includes('finance.rcm.view') && grants.includes('finance.rcm.' + key + '.view');
  const regional = role === 'regional_manager', manager = role === 'office_manager', staff = role === 'staff';
  const tabs = [];
  if (manager || regional || (staff && named('ar_aging'))) tabs.push(['aging','A/R Aging']);
  if (((manager || regional) && hasPermission('finance.rcm.claims.view')) || (staff && named('claims'))) tabs.push(['claims','Claim Submissions']);
  const canReadDaily = ((staff || regional) && named('eassist_daily')) || (regional && regionalInsuranceReview);
  if (canReadDaily) tabs.push(['eassist','eAssist Reports']);
  if (staff && named('adjustment')) tabs.push(['insurance','Insurance Adjustment Review']);
  if (canReadDaily && ((regional && hasPermission('finance.rcm.daily_comparison.view')) || (staff && named('daily_comparison')))) {
    tabs.push(['insurance_daily','Insurance Daily Comparison']);
  }
  return tabs;
}

const endpoints = {aging:'/v2/rcm/ar-aging-official', eassist:'/v2/eassist/daily', insurance:'/v2/rcm/insurance-adjustments'};

export async function getOfficeReview(kind, office, start, end, signal, page = 1) {
  if (!office?.id || !endpoints[kind]) {
    throw new Error('This report is unavailable for this office.');
  }
  const url = new URL(endpoints[kind], DASHBOARD_API_ORIGIN);
  url.searchParams.set('officeId', office.id);
  if (kind === 'eassist') {
    if (!hasEassistReference(office.id)) throw Error(eassistAvailability(office.id));
    url.searchParams.set('view','scoped');
    url.searchParams.set('page', String(page));
    url.searchParams.set('pageSize', '50');
  }
  if (kind === 'aging') url.searchParams.set('asOfDate', end);
  else {
    url.searchParams.set('startDate', start);
    url.searchParams.set('endDate', end);
  }
  const response = await dashboardFetch(url.toString(), {method:'GET', signal, headers:{'X-API-Key':import.meta.env.VITE_ASCEND_API_KEY || ''}});
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) throw new Error('Access to this report was denied.');
    throw new Error('Verified data is unavailable for this office and period.');
  }
  const payload = await response.json();
  if (payload.office_id !== office.id || payload.coverage !== (kind === 'insurance' ? 'linked_records_only' : 'reported')) {
    throw new Error('Verified data is unavailable for this office and period.');
  }
  if (kind === 'aging') {
    if (!payload.ar_aging?.total || !payload.as_of_date) throw new Error('The office aging snapshot is unavailable.');
    return {asOf:payload.as_of_date, columns:['Balance','Total','Current','31–60 days','61–90 days','Over 90 days'],
      rows:[['Total A/R before credits',...['total','current','b30','b60','b90'].map(k => payload.ar_aging.total[k])],
        ['Insurance portion',payload.ar_aging.insurance?.total,null,null,null,null]]};
  }
  if (!Array.isArray(payload.data)) throw new Error('This report is unavailable.');
  if (kind === 'eassist') {
    if (!payload.data.every(row => row.office_id === office.id && row.report_date)) throw new Error('Office attribution could not be verified.');
    return {asOf:payload.as_of_date, columns:['Report date','Claims submitted','Submitted within 24 hours'], totalPages:Math.max(1,Math.ceil((payload.pagination?.total ?? payload.data.length)/50)),
      rows:payload.data.map(row => [row.report_date,row.total_claims_submitted,row.claims_submitted_within_24h])};
  }
  if (payload.coverage !== 'linked_records_only' || !payload.data.every(row => row.office_id === office.id && row.adjustment_category === 'insurance_adjustment' && row.adjustment_date)) {
    throw new Error('Insurance attribution could not be verified.');
  }
  return {asOf:payload.as_of_date, columns:['Adjustment date','Signed amount','Linked entries'],
    rows:payload.data.map(row => [row.adjustment_date,row.signed_amount,row.count]), linked:true};
}
