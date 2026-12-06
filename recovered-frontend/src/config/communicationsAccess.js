// Office Texts and Internal Campaigns access (Dr.G's approved QA staff plan).
//
// 'full'     – Super Admin, or Ny's exact pinned account: the already-published
//              access, unchanged, including generic campaign administration.
// 'assigned' – active, approved general/front/back staff and office managers:
//              read-only views of their assigned office's texts and campaign
//              work. The dashboard grants no send, launch, bulk-send, audience
//              export, spending or organisation-wide edit authority; the portal
//              backend keeps enforcing its existing action gates.
// null       – everyone else (admin, regional roles, insurance verifier,
//              marketing, inactive or unapproved accounts).
export const NY_PROFILE_ID = '2954e9e7-9b8a-4ed3-a624-71f91c36d2c3';
const NY_EMAIL = 'ny@thenudental.com';
const ASSIGNED_ROLES = ['staff', 'office_manager'];

export function communicationsAccess(profile) {
  if (!profile) return null;
  if (profile.role === 'super_admin') return 'full';
  if (profile.role === 'regional_manager' && profile.id === NY_PROFILE_ID &&
      String(profile.email || '').toLowerCase() === NY_EMAIL) return 'full';
  if (ASSIGNED_ROLES.includes(profile.role) && profile.is_active === true && profile.is_approved === true) return 'assigned';
  return null;
}

// The two communications destinations. Every navigation surface (sidebar,
// search, the clinical route shell) decides them with communicationsAccess
// only: no role list, permission key or route allowlist can grant messaging.
export const COMMUNICATIONS_ROUTES = Object.freeze({
  'office-texts': '/office-texts',
  'internal-campaigns': '/internal-campaigns',
});
const COMMUNICATIONS_PATHS = new Set(Object.values(COMMUNICATIONS_ROUTES));

export function isCommunicationsPath(pathname) {
  const path = String(pathname || '/').toLowerCase().replace(/\/+$/, '') || '/';
  return COMMUNICATIONS_PATHS.has(path);
}

// null: not a communications item (other rules apply).
// true/false: the communications entitlement decides, and nothing else.
export function communicationsNavVisible(item, profile) {
  if (!item || !(Object.hasOwn(COMMUNICATIONS_ROUTES, item.id) || isCommunicationsPath(item.route))) return null;
  return communicationsAccess(profile) !== null;
}

// Portal office keys, as followupDestination already accepts them.
const OFFICE_KEYS = {
  '220372a5-afae-49c9-8a0c-f4c0717ff352': 'eatontown',
  'b0abcc46-55e8-4529-a28f-eedf41c1d72e': 'staten_island',
  '54626997-57c2-4934-8743-1dabb4d176f4': 'brick',
  '1c719b5b-fd77-4da8-a1b9-2209f1cea63e': 'barnegat',
};

export const communicationsOfficeKey = (officeId) => OFFICE_KEYS[officeId] || null;
