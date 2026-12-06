// Account-bound office scope resolution for KPIs (/kpis).
//
// Broad roles (super_admin, admin, regional_manager, regional_clinical_manager)
// keep existing all-office KPI visibility (note: under 39e3486 / PR #32,
// regional_clinical_manager routes to /my-office-scorecard in MainLayout before
// KPIs mounts).
//
// Scoped managers (e.g. office_manager, or any other non-broad role granted
// performance.kpis.view) resolve ONLY their explicit active assigned offices
// through the reviewed account-bound getReviewScope service, ignoring wildcard
// (all_offices: true) rows and filtering to Dentrix-mapped active offices.
// Empty, wildcard-only, unknown, inactive, unapproved, or failed assignment
// resolution never falls back to an all-office query.
import { getReviewScope } from '../../services/rcmReview';
import { fetchKpiOffices } from '../../services/kpiService';
import { getLocationIdByOfficeId } from '../../constants/offices';

export const BROAD_KPI_OFFICE_ROLES = [
  'super_admin',
  'admin',
  'regional_manager',
  'regional_clinical_manager',
];

export const isBroadKpiRole = (profile) =>
  Boolean(profile?.role && BROAD_KPI_OFFICE_ROLES.includes(profile.role));

export async function resolveKpiOfficeScope(profile) {
  if (!profile?.id || !profile?.role) {
    return { isOfficeScoped: true, offices: [] };
  }

  if (isBroadKpiRole(profile)) {
    const offices = await fetchKpiOffices();
    return {
      isOfficeScoped: false,
      offices: (Array.isArray(offices) ? offices : []).filter((o) => o?.id && getLocationIdByOfficeId(o.id)),
    };
  }

  // Enforce explicit-only membership via reviewed getReviewScope (wildcard
  // all_offices rows are ignored, inactive/unapproved/non-Active profiles and
  // inactive offices are excluded, and DB errors throw).
  const explicitProfile = profile.role === 'office_manager'
    ? profile
    : { ...profile, role: 'office_manager' };
  const scope = await getReviewScope(explicitProfile);
  const offices = (Array.isArray(scope?.offices) ? scope.offices : [])
    .filter((o) => o?.id && getLocationIdByOfficeId(o.id));
  return { isOfficeScoped: true, offices };
}

export function clampKpiOfficeSelection(candidateIds, allowedOffices, isOfficeScoped) {
  const safeCandidate = Array.isArray(candidateIds)
    ? candidateIds.filter((id) => typeof id === 'string' && id)
    : [];

  if (!isOfficeScoped) {
    return [...new Set(safeCandidate)];
  }

  const allowedIds = (Array.isArray(allowedOffices) ? allowedOffices : [])
    .map((o) => o?.id)
    .filter((id) => typeof id === 'string' && id);
  if (allowedIds.length === 0) return [];
  if (allowedIds.length === 1) return [allowedIds[0]];

  const allowedSet = new Set(allowedIds);
  const filtered = [...new Set(safeCandidate.filter((id) => allowedSet.has(id)))];
  return filtered.length > 0 ? filtered : allowedIds;
}
