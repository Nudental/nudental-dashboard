// The QA offices mirror the four practice offices under separate identifiers.
const practiceById = {
  '1c719b5b-fd77-4da8-a1b9-2209f1cea63e': 'Barnegat', '9219b493-5765-5da0-939f-221c7f9944d9': 'Barnegat',
  '54626997-57c2-4934-8743-1dabb4d176f4': 'Brick', '873fd448-c507-5a1d-aebe-4b22278b3a28': 'Brick',
  '220372a5-afae-49c9-8a0c-f4c0717ff352': 'Eatontown', '36000000-0000-4000-9000-00000000000c': 'Eatontown',
  'b0abcc46-55e8-4529-a28f-eedf41c1d72e': 'Staten Island', '36000000-0000-4000-9000-00000000000d': 'Staten Island',
};

export const eassistSourceLabel = 'Third-party morning email reference from eAssist. Dentrix Ascend is the authoritative source.';
export const eassistPractice = officeId => practiceById[officeId] || null;
export const hasEassistReference = officeId => ['Barnegat','Brick','Eatontown'].includes(eassistPractice(officeId));
export function eassistAvailability(officeId) {
  if (!officeId || officeId === 'all') return 'Select one office to view its eAssist morning email reference.';
  if (eassistPractice(officeId) === 'Staten Island') return 'Not applicable. Staten Island has no eAssist service. Use direct Dentrix Ascend reporting.';
  return 'No eAssist service is configured for this office.';
}
