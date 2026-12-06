import React, { useState, useEffect, useCallback } from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, Legend, ResponsiveContainer } from 'recharts';
import { fetchOfficesHeatmap, monthLabel, fmtCurrency, fmtNum, getLastNMonths, reportAmount, productionAdjustment, completeTotal, fmtCoverage } from '../../../services/operationsService';
import { supabase } from '../../../lib/supabase';

import { resolveOfficeName, OFFICE_MAP, LOCATION_ID_MAP } from '../../../constants/offices';
import { ascendApi } from '../../../services/ascendApi';

const FALLBACK_COLORS = ['#0d9488', '#4f46e5', '#f59e0b', '#ef4444', '#8b5cf6', '#06b6d4'];

// All known office UUIDs — used when no office filter is selected
const ALL_KNOWN_OFFICE_IDS = Object.keys(LOCATION_ID_MAP);

const getOfficeChartColor = (nameOrId, idx) => {
  if (OFFICE_MAP?.[nameOrId]) return OFFICE_MAP?.[nameOrId]?.color;
  const entry = Object.values(OFFICE_MAP)?.find(o => o?.name === nameOrId);
  if (entry) return entry?.color;
  return FALLBACK_COLORS?.[idx % FALLBACK_COLORS?.length];
};

// Stage 3B: null-preserving helper — returns null for missing/undefined, preserves real 0
const safeNum = (v) => (v !== null && v !== undefined && isFinite(Number(v)) ? Number(v) : null);

// Stage 3B: format a value for tooltip — null → 'N/A', real number → formatted
const fmtOrNA = (v, formatter) => (v === null || v === undefined ? 'N/A' : formatter(v));

// Goal-card actuals are cross-office totals: completeTotal reports a value only
// when every selected office reported the measure (a true 0 counts), and
// otherwise withholds it with its coverage ("n of m offices").
const EMPTY_TOTAL = { value: null, covered: 0, expected: 0, complete: false };
const totalLabel = (total, fmt) => {
  if (total?.complete && total?.value !== null) return fmt(total.value);
  if (!total?.expected) return 'N/A';
  return fmtCoverage(total);
};

const buildChartData = (records, officeMap, metricFn) => {
  const byMonth = {};
  records?.forEach((r) => {
    const key = `${r?.report_year}-${String(r?.report_month)?.padStart(2, '0')}`;
    if (!byMonth?.[key]) byMonth[key] = { month: monthLabel(r?.report_year, r?.report_month) };
    const name = officeMap?.[r?.office_id] || resolveOfficeName(r?.office_id);
    const val = metricFn(r);
    // Stage 3B: preserve null — do not convert null to 0
    if (val !== null && val !== undefined) {
      byMonth[key][name] = parseFloat(val?.toFixed(2));
    } else {
      byMonth[key][name] = null;
    }
  });
  return Object.values(byMonth);
};

const TrendChart = ({ title, data, officeNames, formatter }) => (
  <div className="bg-card border border-border rounded-lg p-4">
    <h3 className="text-base font-semibold text-foreground mb-4">{title}</h3>
    {data?.length === 0 ? (
      <div className="text-center py-8 text-muted-foreground text-sm">No data available</div>
    ) : (
      <div className="overflow-x-auto">
        <div style={{ minWidth: Math.max(400, data?.length * 60) }}>
          <ResponsiveContainer width="100%" height={240}>
            <LineChart data={data} margin={{ top: 5, right: 20, left: 10, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="month" tick={{ fontSize: 11 }} />
              <YAxis tickFormatter={formatter} tick={{ fontSize: 11 }} />
              <RechartsTooltip
                formatter={(v, name) => [fmtOrNA(v, formatter || ((x) => x)), resolveOfficeName(name)]}
              />
              <Legend formatter={(value) => resolveOfficeName(value)} />
              {officeNames?.map((nameOrId, i) => (
                <Line
                  key={nameOrId}
                  type="monotone"
                  dataKey={nameOrId}
                  name={resolveOfficeName(nameOrId)}
                  stroke={getOfficeChartColor(nameOrId, i)}
                  strokeWidth={2}
                  dot={{ r: 3 }}
                  connectNulls={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    )}
  </div>
);

// Goal vs Actual Progress Card
const GoalCard = ({ title, actual, goal, actualLabel, goalLabel, color = '#10b981' }) => {
  const pct = goal > 0 && actual !== null ? Math.min((actual / goal) * 100, 100) : 0;
  const overPct = goal > 0 && actual !== null ? (actual / goal) * 100 : 0;
  return (
    <div className="bg-card border border-border rounded-lg p-4">
      <div className="text-sm font-semibold text-foreground mb-3">{title}</div>
      <div className="relative h-4 bg-gray-200 rounded-full overflow-hidden mb-2">
        <div
          className="absolute left-0 top-0 h-full rounded-full transition-all duration-500"
          style={{ width: `${pct}%`, backgroundColor: color }}
        />
      </div>
      <div className="flex items-center justify-between">
        <span
          className="inline-flex items-center px-2 py-0.5 rounded text-xs font-bold text-white"
          style={{ backgroundColor: color }}
        >
          {actualLabel}
        </span>
        <span className="text-xs text-muted-foreground">Goal: {goalLabel}</span>
      </div>
      <div className="mt-1 text-xs text-muted-foreground">
        {overPct > 0 ? `${overPct?.toFixed(1)}% to goal` : 'No goal set'}
      </div>
    </div>
  );
};

const PerformanceTab = ({ dateRange, officeIds, offices }) => {
  const [data, setData] = useState([]);
  const [heatmapData, setHeatmapData] = useState([]);
  const [goalsData, setGoalsData] = useState([]);
  const [providers, setProviders] = useState([]);
  const [selectedProviders, setSelectedProviders] = useState([]);
  const [providerDropdownOpen, setProviderDropdownOpen] = useState(false);
  const [loading, setLoading] = useState(true);

  // Stage 4B-2: Dentrix goal-card actuals — null until fetched
  const [dentrixNetProduction, setDentrixNetProduction] = useState(EMPTY_TOTAL);
  const [dentrixCollections, setDentrixCollections] = useState(EMPTY_TOTAL);
  const [dentrixNewPatients, setDentrixNewPatients] = useState(EMPTY_TOTAL);
  const [dentrixActivePatients, setDentrixActivePatients] = useState(EMPTY_TOTAL);
  // Track whether any office had a partial failure (for UI note)
  const [partialDataOffices, setPartialDataOffices] = useState([]);

  const officeMap = {};
  offices?.forEach((o) => { officeMap[o.id] = o?.name; });

  const load = useCallback(async () => {
    setLoading(true);
    // Reset Dentrix actuals on each load
    setDentrixNetProduction(EMPTY_TOTAL);
    setDentrixCollections(EMPTY_TOTAL);
    setDentrixNewPatients(EMPTY_TOTAL);
    setDentrixActivePatients(EMPTY_TOTAL);
    setPartialDataOffices([]);

    try {
      // ── Date range ──────────────────────────────────────────────────────────
      const startDate = dateRange
        ? `${dateRange?.startYear}-${String(dateRange?.startMonth)?.padStart(2, '0')}-01`
        : null;
      // Use true last day of month — do not hardcode 31
      const endDate = dateRange
        ? `${dateRange?.endYear}-${String(dateRange?.endMonth)?.padStart(2, '0')}-${String(new Date(dateRange.endYear, dateRange.endMonth, 0)?.getDate())?.padStart(2, '0')}`
        : null;

      // ── Office list for Dentrix per-office fetches ───────────────────────────
      // If offices are selected, use those; otherwise use all four known offices.
      const targetOfficeIds = officeIds?.length > 0 ? officeIds : ALL_KNOWN_OFFICE_IDS;

      // ── Stage 4B-2: Per-office Dentrix goal-card actuals ─────────────────────
      // Fetch production, collections, and patients per office using Promise.allSettled.
      // Failed offices contribute null — do NOT convert to 0.
      // Real backend 0 is preserved.
      if (startDate && endDate) {
        const officeActualResults = await Promise.allSettled(
          targetOfficeIds?.map(async (officeId) => {
            const locationId = LOCATION_ID_MAP?.[officeId] ?? null;
            if (!locationId) return { officeId, netProduction: null, totalCollections: null, newPatients: null, activePatients: null };

            const [prodResult, collResult, patientsResult] = await Promise.allSettled([
              ascendApi?.getProduction(startDate, endDate, locationId)?.catch(() => null),
              ascendApi?.getCollections(startDate, endDate, locationId)?.catch(() => null),
              ascendApi?.getPatients(startDate, endDate, locationId)?.catch(() => null),
            ]);

            // null-preserving: API failure → null. Missing field → null. Real 0 → 0.
            const prodData = prodResult?.status === 'fulfilled' ? prodResult?.value : null;
            const collData = collResult?.status === 'fulfilled' ? collResult?.value : null;
            const patientsData = patientsResult?.status === 'fulfilled' ? patientsResult?.value : null;

            // Strict: error or source:"unavailable" response, missing or malformed → null.
            return {
              officeId,
              netProduction: reportAmount(prodData, 'netProduction'),
              totalCollections: reportAmount(collData, 'totalCollections'),
              newPatients: reportAmount(patientsData, 'newPatients'),
              // activePatients preferred; uniquePatients as confirmed alias only if activePatients missing
              activePatients: reportAmount(patientsData, 'activePatients') ?? reportAmount(patientsData, 'uniquePatients'),
            };
          })
        );

        // One entry per selected office; a whole-office failure is an all-null entry.
        const officeActuals = officeActualResults?.map((result, idx) => (
          result?.status === 'fulfilled' && result?.value
            ? result.value
            : { officeId: targetOfficeIds?.[idx], netProduction: null, totalCollections: null, newPatients: null, activePatients: null }
        ));
        const expected = targetOfficeIds?.length ?? 0;

        // Offices missing any goal-card measure (failed, unavailable or absent).
        const incompleteOfficeIds = officeActuals
          ?.filter((o) => ['netProduction', 'totalCollections', 'newPatients', 'activePatients'].some((k) => o?.[k] === null))
          ?.map((o) => o?.officeId);
        if (incompleteOfficeIds?.length > 0) {
          setPartialDataOffices(incompleteOfficeIds);
        }

        // A goal-card total is shown only when every selected office reported it.
        setDentrixNetProduction(completeTotal(officeActuals?.map(o => o?.netProduction), expected));
        setDentrixCollections(completeTotal(officeActuals?.map(o => o?.totalCollections), expected));
        setDentrixNewPatients(completeTotal(officeActuals?.map(o => o?.newPatients), expected));
        setDentrixActivePatients(completeTotal(officeActuals?.map(o => o?.activePatients), expected));
      }

      // ── 12-month trend (Dentrix, already wired in Stage 3B) ─────────────────
      // Keep one series for every explicitly selected office; All remains combined.
      const trendOfficeIds = !officeIds?.length || officeIds.includes('all') ? ['all'] : [...new Set(officeIds)];
      if (trendOfficeIds.some(id => id !== 'all' && typeof LOCATION_ID_MAP[id] !== 'string')) {
        throw new Error('Unknown office selection');
      }
      const months = getLastNMonths(12);
      const trendResults = await Promise.allSettled(
        months?.flatMap(({ year, month }) => trendOfficeIds.map(officeId => {
          const locationId = officeId === 'all' ? null : LOCATION_ID_MAP[officeId];
          const mStart = `${year}-${String(month)?.padStart(2, '0')}-01`;
          const mEnd = `${year}-${String(month)?.padStart(2, '0')}-${String(new Date(year, month, 0)?.getDate())?.padStart(2, '0')}`;
          return Promise.all([
            ascendApi?.getProduction(mStart, mEnd, locationId)?.catch(() => null),
            ascendApi?.getCollections(mStart, mEnd, locationId)?.catch(() => null),
          ])?.then(([prod, coll]) => {
            // Strict: failure, error or source:"unavailable" response, missing or malformed → null.
            // A true 0 is preserved.
            const netProd = reportAmount(prod, 'netProduction');
            const grossProd = reportAmount(prod, 'grossProduction');
            const collTotal = reportAmount(coll, 'totalCollections');
            // V313: signed adjustments from Dentrix /v2/production/summary only — same rule as Offices tab
            const adjVal = productionAdjustment(prod);

            return {
              report_year: year,
              report_month: month,
              office_id: officeId,
              production_total: netProd,
              gross_production: grossProd,
              collections_total: collTotal,
              adjustments_net: adjVal,
              // V313: tx_diagnosed_value / tx_accepted_value intentionally null — Case Acceptance
              // source not wired. Do NOT use MEA tx_diagnosed_value / tx_accepted_value.
              tx_diagnosed_value: null,
              tx_accepted_value: null,
            };
          });
        }))
      );
      const trendRecords = trendResults
        ?.filter((r) => r?.status === 'fulfilled')
        ?.map((r) => r?.value);

      // ── Heatmap (still used for Scheduled vs Open table only) ───────────────
      const heatmap = dateRange ? await fetchOfficesHeatmap({ ...dateRange, officeIds }) : [];

      setData(trendRecords || []);
      setHeatmapData(heatmap || []);

      // ── Goals from office_goals (unchanged) ─────────────────────────────────
      if (dateRange) {
        // V274 fix: scope goals query to selected month/year only — not all historical rows.
        // Without month_year filter, the query sums ALL goal rows for those offices,
        // producing inflated totals (e.g., $9M instead of ~$185k).
        const goalMonthYear = `${dateRange?.endYear}-${String(dateRange?.endMonth)?.padStart(2, '0')}`;
        let gQuery = supabase?.from('office_goals')?.select('office_id, production_goal, collections_goal, new_patients_goal, monthly_target')
          ?.eq('month_year', goalMonthYear);
        if (officeIds?.length > 0) gQuery = gQuery?.in('office_id', officeIds);
        const { data: gData } = await gQuery;
        setGoalsData(gData || []);
      }

      // ── Providers for filter ─────────────────────────────────────────────────
      let pQuery = supabase?.from('providers')?.select('id, name, provider_type')?.eq('is_active', true);
      if (officeIds?.length > 0) pQuery = pQuery?.in('office_id', officeIds);
      const { data: pData } = await pQuery;
      setProviders(pData || []);
    } catch (e) {
      console.error('PerformanceTab error:', e);
    } finally {
      setLoading(false);
    }
  }, [officeIds?.join(','), dateRange?.startYear, dateRange?.startMonth, dateRange?.endYear, dateRange?.endMonth]);

  useEffect(() => { load(); }, [load]);

  const officeNames = [...new Set(data?.map((r) => officeMap?.[r?.office_id] || r?.office_id))];

  // Stage 3B: collection rate — null if net production or collections is null/missing.
  const collectionRateData = buildChartData(data, officeMap, (r) => {
    const prod = safeNum(r?.production_total);
    const coll = safeNum(r?.collections_total);
    if (prod === null || coll === null) return null;
    if (prod === 0) return null;
    return (coll / prod) * 100;
  });

  // V313: Case Acceptance — source not wired. Do NOT compute from MEA tx_diagnosed_value /
  // tx_accepted_value. tx_diagnosed_value and tx_accepted_value are always null in trendRecords
  // (set intentionally above). caseAcceptanceData is no longer used for a chart.

  // V313: Adjustment % — formula consistent with Operations Offices tab:
  // abs(adjustments) ÷ grossProduction (not netProduction).
  // Both fields come from Dentrix /v2/production/summary only.
  // If either field is missing or grossProduction is 0, show null/gap.
  const adjPctData = buildChartData(data, officeMap, (r) => {
    const grossProd = safeNum(r?.gross_production);
    const adj = safeNum(r?.adjustments_net);
    if (grossProd === null || adj === null) return null;
    if (grossProd === 0) return null;
    return (Math.abs(adj) / grossProd) * 100;
  });

  // ── Goal targets from office_goals (unchanged from Stage 4B-1 / locked goal logic) ──
  const totalProdGoal = goalsData?.reduce(
    (a, g) => a + parseFloat(g?.production_goal ?? g?.monthly_target ?? 0),
    0
  );

  // Skip null collection goals; if ALL are null, keep total as null (not 0)
  const validCollGoals = goalsData?.filter(g => g?.collections_goal !== null && g?.collections_goal !== undefined) ?? [];
  const totalCollGoal = validCollGoals?.length > 0
    ? validCollGoals?.reduce((a, g) => a + parseFloat(g?.collections_goal || 0), 0)
    : null;

  const totalNpGoal = goalsData?.reduce((a, g) => a + (parseInt(g?.new_patients_goal) || 0), 0);

  // ── Stage 4B-2: Goal-card actuals — Dentrix API values ──────────────────────
  // dentrixNetProduction: Dentrix netProduction summed across offices (null if all failed)
  // dentrixCollections: Dentrix totalCollections summed across offices (null if all failed)
  // dentrixNewPatients: Dentrix newPatients summed across offices (null if all failed)
  // dentrixActivePatients: Dentrix activePatients summed across offices (null if all failed)
  // All null values display as N/A. Real backend 0 displays as $0/0.

  // Office activity uses actual Dentrix net production, not scheduled production.
  // No MEA production_total/collections_total/new_patients used here.
  // open_appt_hours: no confirmed Dentrix chair-hours endpoint — shows N/A.
  const schedBreakdown = heatmapData?.map((r) => {
    const netProd = (r?.netProduction !== undefined && r?.netProduction !== null) ? r?.netProduction : null;
    const collActual = (r?.totalCollections !== undefined && r?.totalCollections !== null) ? r?.totalCollections : null;
    const newPt = (r?.newPatients !== undefined && r?.newPatients !== null) ? r?.newPatients : null;
    return {
      location: officeMap?.[r?.office_id] || resolveOfficeName(r?.office_id),
      scheduled_production: netProd,
      collections_actual: collActual,
      open_appt_hours: null, // No confirmed Dentrix chair-hours endpoint — mapping required
      new_pt_actual: newPt,
    };
  });

  const toggleProvider = (id) => {
    setSelectedProviders((prev) => prev?.includes(id) ? prev?.filter((x) => x !== id) : [...prev, id]);
  };

  const providerLabel = selectedProviders?.length === 0
    ? `PROVIDERS 0 selected`
    : `${selectedProviders?.length} selected`;

  if (loading) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {[1, 2, 3, 4]?.map((i) => <div key={i} className="h-64 bg-muted rounded-lg animate-pulse" />)}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Source note */}
      <div className="text-xs text-muted-foreground text-right">
        Source: Dentrix Ascend API for actuals · office_goals for targets · Case Acceptance source not wired
      </div>
      {/* Partial data warning — shown if one or more offices had API failures */}
      {partialDataOffices?.length > 0 && (
        <div className="bg-yellow-50 border border-yellow-200 rounded-lg px-4 py-2 text-xs text-yellow-800">
          ⚠ Partial data: {partialDataOffices?.map((id) => officeMap?.[id] || resolveOfficeName(id))?.join(', ')} did not report every measure from Dentrix. Totals that need those offices are withheld; reported office values are shown below.
        </div>
      )}
      {/* Goal vs Actual Cards — Stage 4B-2: all actuals from Dentrix API */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <GoalCard
          title="Production"
          actual={dentrixNetProduction?.complete ? dentrixNetProduction.value : null}
          goal={totalProdGoal}
          actualLabel={totalLabel(dentrixNetProduction, fmtCurrency)}
          goalLabel={fmtCurrency(totalProdGoal)}
          color="#0d9488"
        />
        <GoalCard
          title="Collections"
          actual={dentrixCollections?.complete ? dentrixCollections.value : null}
          goal={totalCollGoal}
          actualLabel={totalLabel(dentrixCollections, fmtCurrency)}
          goalLabel={totalCollGoal !== null ? fmtCurrency(totalCollGoal) : 'N/A'}
          color="#4f46e5"
        />
        <GoalCard
          title="New Patients"
          actual={dentrixNewPatients?.complete ? dentrixNewPatients.value : null}
          goal={totalNpGoal}
          actualLabel={totalLabel(dentrixNewPatients, fmtNum)}
          goalLabel={fmtNum(totalNpGoal)}
          color="#f59e0b"
        />
        <GoalCard
          title="Active Patients"
          actual={dentrixActivePatients?.complete ? dentrixActivePatients.value : null}
          goal={0}
          actualLabel={totalLabel(dentrixActivePatients, fmtNum)}
          goalLabel="—"
          color="#8b5cf6"
        />
      </div>
      {/* Trend Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <TrendChart
          title="Collection Rate Trend (12 Months)"
          data={collectionRateData}
          officeNames={officeNames}
          formatter={(v) => `${v?.toFixed(1)}%`}
        />
        <TrendChart
          title="Adjustment % Trend (12 Months)"
          data={adjPctData}
          officeNames={officeNames}
          formatter={(v) => `${v?.toFixed(1)}%`}
        />
      </div>
      {/* V313: Case Acceptance trend — source not wired.
          MEA tx_diagnosed_value / tx_accepted_value is not a trusted source.
          Displaying a clear placeholder until a verified TxCase/case-acceptance endpoint is wired. */}
      <div className="bg-card border border-border rounded-lg p-4">
        <h3 className="text-base font-semibold text-foreground mb-2">Case Acceptance Trend (12 Months)</h3>
        <div className="flex flex-col items-center justify-center py-8 text-center gap-2">
          <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-medium bg-amber-100 text-amber-800 border border-amber-200">
            Source Not Wired
          </span>
          <p className="text-sm text-muted-foreground mt-1">
            Trusted TxCase / case-acceptance source not connected.
          </p>
          <p className="text-xs text-muted-foreground">
            MEA <code className="font-mono">tx_diagnosed_value</code> / <code className="font-mono">tx_accepted_value</code> is not a verified source and will not be used.
          </p>
        </div>
      </div>
      {/* Actual office production and activity */}
      {schedBreakdown?.length > 0 && (
        <div className="bg-card border border-border rounded-lg p-4">
          <h3 className="text-base font-semibold text-foreground mb-4">Office Production &amp; Activity</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border">
                  <th className="text-left text-xs font-semibold text-muted-foreground py-2 pr-4">Location</th>
                  <th className="text-right text-xs font-semibold text-muted-foreground py-2 pr-4">Net Production</th>
                  <th className="text-right text-xs font-semibold text-muted-foreground py-2 pr-4">Collections</th>
                  <th className="text-right text-xs font-semibold text-muted-foreground py-2 pr-4">Open Appt Hrs</th>
                  <th className="text-right text-xs font-semibold text-muted-foreground py-2">New Pts</th>
                </tr>
              </thead>
              <tbody>
                {schedBreakdown?.map((r, i) => (
                  <tr key={i} className="border-b border-border/50 last:border-0">
                    <td className="py-2 pr-4 font-medium text-foreground text-xs">{r?.location}</td>
                    <td className="py-2 pr-4 text-right text-xs">{r?.scheduled_production !== null && isFinite(r?.scheduled_production) ? fmtCurrency(r?.scheduled_production) : 'N/A'}</td>
                    <td className="py-2 pr-4 text-right text-xs">{r?.collections_actual !== null && isFinite(r?.collections_actual) ? fmtCurrency(r?.collections_actual) : 'N/A'}</td>
                    <td className="py-2 pr-4 text-right text-xs">{r?.open_appt_hours !== null ? `${r?.open_appt_hours?.toFixed(1)}h` : 'N/A'}</td>
                    <td className="py-2 text-right text-xs">{r?.new_pt_actual !== null && isFinite(r?.new_pt_actual) ? fmtNum(r?.new_pt_actual) : 'N/A'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

export default PerformanceTab;
