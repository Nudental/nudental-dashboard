import { OFFICE_MAP } from '../constants/offices';
import { ascendApi } from './ascendApi';
import { financialAmount, resolveFinancialOfficeScope } from './dentrixNormalizedService';

// The expense controls select one office by its canonical display name, or All Offices.
export function expenseOfficeScope(selection, accessibleOffices, canSwitchOffice) {
  if (!Array.isArray(accessibleOffices) || accessibleOffices.length === 0) return null;
  const ids = [...new Set(accessibleOffices.map(office => office?.id))];
  if (ids.some(id => !Object.hasOwn(OFFICE_MAP, id))) return null;
  if (selection === 'All Offices') {
    if (ids.length === 1) return [ids[0]];
    // The expense numerator supports one office or the whole organization.
    if (canSwitchOffice && ids.length === Object.keys(OFFICE_MAP).length) return ['all'];
    return null;
  }
  const matches = ids.filter(id => OFFICE_MAP[id].name === selection);
  return matches.length === 1 ? matches : null;
}

const unavailable = () => ({ grossProduction: null, netProduction: null, totalCollections: null });

function checkedReport(row, startDate, endDate, locationId, requiresLocation) {
  if (!row || row.error || row.source !== 'sqlite' ||
      row.startDate !== startDate || row.endDate !== endDate) return null;
  // Collections has no location echo in the installed contract. Its URL binds
  // the office; production echoes it. Reject a contradictory echo in either.
  if ((requiresLocation || Object.hasOwn(row, 'locationId')) && row.locationId !== locationId) return null;
  return row;
}

function reportedAmount(row, fields) {
  if (!row) return null;
  const values = fields.filter(field => Object.hasOwn(row, field)).map(field => financialAmount(row[field]));
  return values.length && values.every(value => value === values[0]) ? values[0] : null;
}

export async function fetchDentrixDenominators({ startDate, endDate, officeIds }) {
  let scope;
  try {
    scope = resolveFinancialOfficeScope(officeIds);
  } catch {
    return unavailable();
  }
  const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
  if (!validDate(startDate) || !validDate(endDate) || startDate > endDate) return unavailable();

  const locations = scope.all ? [null] : scope.locationIds;
  const rows = await Promise.all(locations.map(async locationId => {
    const [prod, coll] = await Promise.allSettled([
      ascendApi.getProduction(startDate, endDate, locationId),
      ascendApi.getCollections(startDate, endDate, locationId),
    ]);
    const p = checkedReport(prod.value, startDate, endDate, locationId, true);
    const c = checkedReport(coll.value, startDate, endDate, locationId, false);
    return {
      grossProduction: reportedAmount(p, ['grossProduction', 'gross_production_mtd', 'gross_production']),
      netProduction: reportedAmount(p, ['netProduction', 'net_production_mtd', 'net_production']),
      totalCollections: reportedAmount(c, ['totalCollections', 'total_collections_mtd', 'total_collections']),
    };
  }));
  function total(field) {
    if (rows.some(row => row[field] === null)) return null;
    return financialAmount(rows.reduce((sum, row) => sum + row[field], 0));
  }
  return { grossProduction: total('grossProduction'), netProduction: total('netProduction'), totalCollections: total('totalCollections') };
}
