import React, {useEffect, useState} from 'react';
import {Link, useSearchParams} from 'react-router-dom';
import {ResponsiveContainer, LineChart, CartesianGrid, XAxis, YAxis, Tooltip, Legend, Line} from 'recharts';
import {getReviewScope} from '../../services/rcmReview';
import {dashboardFetch} from '../../lib/dashboardFetch';
import {DASHBOARD_API_ORIGIN, dashboardEnvironment} from '../../config/dashboardEnvironment';
import {eassistPractice} from '../../config/eassistReference';

const sections = {analytics:'Analytics',production:'Production & Adjustments',collections:'Collections',service_categories:'Service Categories',reconciliation:'Dentrix Reconciliation'};
const views = {charts:'Analytics Charts',revenue_breakdown:'Revenue Breakdown'};
const currency = new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
function money(value) {
  return Number.isFinite(value) ? currency.format(value) : '—';
}
function dayText(date) {
  return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
}
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
function selectionText(region) {
  switch (region) {
    case 'adjustment_breakdown': return 'Verified adjustment totals by category are unavailable for this period.';
    case 'service_categories': return 'A verified service-category breakdown is unavailable for this period.';
    default: return 'An independent financial reference for the same office, measures and period is unavailable.';
  }
}
function AmountTable({title, columns,rows,empty}) {
  return <section className="space-y-2"><h3 className="font-semibold">{title}</h3>
    {rows.length ? <div className="overflow-x-auto"><table className="w-full text-left text-sm">
      <thead><tr>{columns.map(c=><th key={c} className="p-2 border-b">{c}</th>)}</tr></thead>
      <tbody>{rows.map((r,i)=><tr key={i}>{r.map((c,j)=><td key={j} className="border-b p-2">{c}</td>)}</tr>)}</tbody>
    </table></div> : <p>{empty}</p>}</section>;
}
async function readReport(office,start,end,signal) {
  const url=new URL('/v2/financial/regional-report',DASHBOARD_API_ORIGIN);
  url.search=new URLSearchParams({officeId:office.id,startDate:start,endDate:end});
  const response=await dashboardFetch(url.toString(),{method:'GET',signal,headers:{'X-API-Key':import.meta.env.VITE_ASCEND_API_KEY||''}});
  if(!response.ok) throw Error(response.status===403?'This office report is restricted.':'The office report is unavailable.');
  const body=await response.json();
  if(body.office_id!==office.id || body.period_start!==start || body.period_end!==end) throw Error('The report office or period could not be verified.');
  if(body.daily?.source!=='dentrix_ascend' || body.monthly?.source!=='recorded_monthly_operational_totals') throw Error('The reporting sources could not be verified.');
  const daily=body.daily.coverage==='reported' && Array.isArray(body.daily.rows)?body.daily.rows:[];
  const monthly=body.monthly.coverage==='reported' && Array.isArray(body.monthly.rows)?body.monthly.rows:[];
  if(daily.some(r=>!datePattern.test(r.activity_date)||r.activity_date<start||r.activity_date>end))throw Error('The daily observation period could not be verified.');
  if(monthly.some(r=>!Number.isInteger(r.report_year)||!Number.isInteger(r.report_month)||r.report_month<1||r.report_month>12||
    (r.report_year+'-'+String(r.report_month).padStart(2,'0'))<start.slice(0,7)||(r.report_year+'-'+String(r.report_month).padStart(2,'0'))>end.slice(0,7)))throw Error('The monthly observation period could not be verified.');
  const categorySource=body.service_categories;
  const categories=categorySource?.coverage==='reported' && categorySource?.source==='dentrix_cdt_mapping' && Array.isArray(categorySource.rows)
    ? categorySource.rows.map(r=>({label:typeof r.service_category==='string'?r.service_category:null,
      procedures:Number.isInteger(r.procedure_count)&&r.procedure_count>=0?r.procedure_count:null,
      gross:Number.isFinite(r.gross_production)?r.gross_production:null})) : [];
  if(categories.some(row=>!row.label))throw Error('Service category attribution could not be verified.');
  const classes=body.payer_breakdown;
  const paymentClasses=classes?.coverage==='reported' && classes.source==='dentrix_payment_classes' && classes.basis==='reported_activity_dates' && Array.isArray(classes.rows)
    ? classes.rows.map(r=>({label:r.payment_class,value:r.collections_total})): [];
  if(paymentClasses.some(r=>!['insurance','patient'].includes(r.label)||!Number.isFinite(r.value)))throw Error('Payment classes could not be verified.');
  const reference = body.reconciliation;
  const matched = eassistPractice(office.id) !== 'Staten Island'
    && reference?.coverage === 'reported'
    && reference.source === 'dentrix_vs_eassist_email' && reference.basis === 'same_office_activity_date'
    && Array.isArray(reference.rows) ? reference.rows : [];
  if (matched.some(row => !datePattern.test(row.activity_date) || row.activity_date < start || row.activity_date > end
    || !['collections_total','gross_production'].includes(row.metric)
    || ![row.dentrix_amount,row.email_amount,row.difference].every(Number.isFinite))) {
    throw Error('The financial comparison could not be verified.');
  }
  const unconfirmed = eassistPractice(office.id) !== 'Staten Island' && reference?.source === 'dentrix_vs_eassist_email'
    && Array.isArray(reference.reference_observations) ? reference.reference_observations : [];
  if (unconfirmed.some(row=>row.basis_confirmed !== false || !datePattern.test(row.activity_date) || row.activity_date<start || row.activity_date>end
    || !['collections_total','gross_production'].includes(row.metric) || ![row.dentrix_amount,row.email_amount].every(Number.isFinite))) {
    throw Error('The reference source could not be verified.');
  }
  const history=body.daily_window;
  const cutoff=history?.relative_to==='database_current_date' && history.lookback_days===120
    && ['database','database_http_response_utc','qa_broker_http_utc_estimate'].includes(history.cutoff_basis) && datePattern.test(history.observed_cutoff)
    ? history.observed_cutoff : null;
  const sync=typeof body.latest_source_sync==='string' && Number.isFinite(Date.parse(body.latest_source_sync)) ? new Date(body.latest_source_sync).toISOString() : null;
  return {daily,monthly,categories,paymentClasses,matched,unconfirmed,cutoff,cutoffEstimated:history?.cutoff_basis!=='database',sync,asOf:body.as_of_date};
}

function Report({office,start,end,tab,view}) {
  const [data,setData]=useState(null);
  const [error,setError]=useState('');
  useEffect(()=>{ const abort=new AbortController();
    readReport(office,start,end,abort.signal).then(x=>{if(!abort.signal.aborted)setData(x);},e=>{if(!abort.signal.aborted)setError(e.message);});
    return ()=>abort.abort();
  },[office.id,start,end]);
  if(error)return <p role="alert">{error}</p>;
  if(!data)return <p role="status">Loading office report…</p>;
  const {daily,monthly}=data;
  const monthRows=monthly.map(r=>[r.report_year+'-'+String(r.report_month).padStart(2,'0'),money(r.net_production),money(r.collections_total),
    r.full_month_in_selected_period?'Full month in selection':'Whole month overlaps selection']);
  const moneyTable=(colName,field)=><AmountTable title={'Dentrix Ascend daily '+colName.toLowerCase()} columns={['Activity date',colName]}
    rows={daily.map(r=>[r.activity_date,money(r[field])])} empty="No verified daily observations for this office and period."/>;
  const months=<AmountTable title="Recorded office months" columns={['Month','Net production','Collections','Period coverage']} rows={monthRows}
    empty="No monthly operational records in the selected period."/>;
  const paymentClasses=<AmountTable title="Collections by payment class" columns={['Payment class','Collections for reported activity dates']}
    rows={data.paymentClasses.map(r=>[r.label==='insurance'?'Insurance':'Patient',money(r.value)])} empty="No verified payment class breakdown for this period."/>;
  let content;
  if(tab==='analytics' && view==='charts') {
    const points=daily.map(r=>({day:r.activity_date,gross:r.gross_production,collections:r.collections_total}));
    content=<>{points.length>0 && <div className="h-64 w-full" role="img" aria-label="Daily reported production and collections chart"><ResponsiveContainer width="100%" height="100%">
      <LineChart data={points}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="day"/><YAxis/><Tooltip formatter={money}/><Legend/>
      <Line dataKey="gross" name="Gross production" stroke="#007493" connectNulls={false}/><Line dataKey="collections" name="Collections" stroke="#983b52" connectNulls={false}/></LineChart>
    </ResponsiveContainer></div>}
    <AmountTable title="Dentrix Ascend daily figures" columns={['Activity date','Gross production','Collections']} rows={daily.map(r=>[r.activity_date,money(r.gross_production),money(r.collections_total)])} empty="No verified daily observations for this office and period."/>{months}</>;
  }else if(tab==='analytics')content=<>{moneyTable('Collections','collections_total')}{paymentClasses}<p>Individual insurer or carrier totals are unavailable.</p></>;
  else if(tab==='production')content=<>{moneyTable('Gross production','gross_production')}{months}<p>{selectionText('adjustment_breakdown')}</p></>;
  else if(tab==='collections')content=<>{moneyTable('Collections','collections_total')}
    <AmountTable title="Payment transactions" columns={['Activity date','Recorded payments']} rows={daily.map(r=>[r.activity_date,r.payment_transactions??'—'])} empty="No verified payment count for the period."/>{paymentClasses}</>;
  else if(tab==='service_categories')content=<><p>Service categories use the Dentrix procedure entry date and verified CDT mapping. The category source has no verified refresh timestamp.</p><AmountTable title="Production by service category" columns={['Service category','Completed procedures','Gross production']}
    rows={data.categories.map(r=>[r.label,r.procedures??'—',money(r.gross)])} empty={selectionText('service_categories')}/><AmountTable title="Office procedure activity" columns={['Activity date','Completed procedures, all categories']} rows={daily.map(r=>[r.activity_date,r.completed_procedures??'—'])} empty="No verified procedure count for the period."/></>;
  else content=<>{months}{eassistPractice(office.id)==='Staten Island'
    ? <p>Not applicable. Staten Island has no eAssist service.</p>
    : <><p>Dentrix Ascend is the primary source. The third-party eAssist morning email provides an independent reference where the office, activity date and financial measure match.</p>
      <AmountTable title="Matched financial measures" columns={['Activity date','Measure','Dentrix Ascend','eAssist email reference','Difference (Dentrix minus email)']}
        rows={data.matched.map(row=>[row.activity_date,row.metric==='collections_total'?'Collections':'Gross production',money(row.dentrix_amount),money(row.email_amount),money(row.difference)])}
        empty={data.unconfirmed.length?'No matched measure has a verified calendar basis.':selectionText('reconciliation')}/>
      {data.unconfirmed.length>0 && <AmountTable title="Independent observations with unconfirmed calendar basis"
        columns={['Activity date','Measure','Dentrix Ascend','eAssist email reference']}
        rows={data.unconfirmed.map(row=>[row.activity_date,row.metric==='collections_total'?'Collections':'Gross production',money(row.dentrix_amount),money(row.email_amount)])}/>}
    </>}</>;
  return <section className="space-y-4" aria-label="Selected report"><h2 className="font-semibold">{tab==='analytics'?views[view]:sections[tab]} · {office.name}</h2>
    <p>{dashboardEnvironment.isQa?'QA reporting. ':''}Dentrix Ascend is the authoritative daily source. {data.asOf?'Latest returned activity date '+data.asOf+'.':'No daily source date is available.'}</p>
    <p>Daily history starts 120 days before the reporting database's current date. Earlier days and days without a verified observation have no daily figure. Recorded office months may cover earlier history. A month that overlaps part of the selected period shows its whole-month totals.</p>
    {(data.cutoff||data.sync) && <p>{data.cutoff && (data.cutoffEstimated?'Approximate daily cutoff from the response date: ':'Earliest daily date covered by the source window: ')+data.cutoff+'. '}{data.sync && 'Latest daily-source refresh (UTC): '+data.sync+'.'}</p>}
    {content}</section>;
}

export default function RegionalFinancialAnalytics({profile}) {
  const [query,setQuery]=useSearchParams();
  const [scope,setScope]=useState(null);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{let live=true;getReviewScope(profile).then(x=>{if(live)setScope(x.offices);},()=>{if(live)setFailed(true);});return()=>{live=false;};},[profile.id,profile.office_id]);
  const now=new Date(),end=query.get('end')??dayText(now),start=query.get('start')??dayText(new Date(now.getFullYear(),now.getMonth(),1));
  const change=values=>{const next=new URLSearchParams(query);for(const [k,v] of Object.entries(values))next.set(k,v);setQuery(next);};
  const requested=query.get('office');
  const office=requested?scope?.find(o=>o.id===requested):scope?.[0];
  const tab=query.get('tab')||'analytics',view=query.get('view')||'charts';
  const allowed=Object.hasOwn(sections,tab) && (tab!=='analytics'||Object.hasOwn(views,view));
  return <main className="max-w-screen-xl mx-auto p-6 space-y-5"><h1 className="text-2xl font-bold">Financial Analytics</h1>
    <nav aria-label="Financial Analytics sections" className="flex flex-wrap gap-2">{Object.entries(sections).map(([id,label])=><button key={id} className="rounded border p-2" aria-pressed={id===tab} onClick={()=>change({tab:id,view:'charts'})}>{label}</button>)}<Link className="rounded border p-2" to="/financial-analytics/expense-report">Expense Report</Link></nav>
    {tab==='analytics' && <nav aria-label="Analytics views" className="flex flex-wrap gap-2">{Object.entries(views).map(([id,label])=><button key={id} className="rounded border p-2" aria-pressed={id===view} onClick={()=>change({tab:'analytics',view:id})}>{label}</button>)}</nav>}
    {failed?<p role="alert">Office access could not be verified.</p>:!scope?<p role="status">Loading authorized offices…</p>:<>
    <div className="flex gap-4 flex-wrap"><label>Office <select value={office?.id||''} onChange={e=>change({office:e.target.value})}>{!office&&<option value="">Select an assigned office</option>}{scope.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
      <label>From <input type="date" value={start} onChange={e=>change({start:e.target.value})}/></label><label>Through <input type="date" value={end} onChange={e=>change({end:e.target.value})}/></label></div>
    {!allowed ? <p role="alert">This report section is unavailable.</p> : !office ? <p role="alert">Select an assigned office.</p> : !datePattern.test(start)||!datePattern.test(end)||start>end ? <p role="alert">Choose a valid period.</p> :
      <Report key={[profile.id,office.id,start,end].join('/')} office={office} start={start} end={end} tab={tab} view={view}/>}</>}
    </main>;
}
