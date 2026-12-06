import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { getReviewScope } from '../services/rcmReview';

const integer = new Intl.NumberFormat('en-US');
const money = new Intl.NumberFormat('en-US', {style:'currency', currency:'USD'});
const percent = new Intl.NumberFormat('en-US', {style:'percent', maximumFractionDigits:1});
const fields = [
  ['net_production','Net production',money], ['collections_total','Collections',money],
  ['new_patients','New patients',integer], ['broken_appointments','Broken appointments',integer],
  ['case_acceptance','Case acceptance',percent],
];
const localMonth = date => date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0');
const format = (value, formatter) => value == null ? '—' : formatter.format(value);

async function readMonths(officeId, year, monthNumber, months) {
  const bounds = {
    p_office_id:officeId, p_from:localMonth(new Date(year,monthNumber-months,1))+'-01',
    p_to:localMonth(new Date(year,monthNumber-1,1))+'-01',
  };
  const {data,error} = await supabase.rpc('office_manager_monthly_summary', bounds);
  if (error || !Array.isArray(data) || data.some(row=>row.office_id!==officeId)) throw Error('Invalid office report');
  return data;
}

export default function OfficeMonthlyReport({profile, title}) {
  const [scope,setScope] = useState(null);
  const [selected,setSelected] = useState('');
  const [month,setMonth] = useState(() => localMonth(new Date()));
  const [months,setMonths] = useState(6);
  const [compare,setCompare] = useState(false);
  const [result,setResult] = useState(null);
  const scopeKey=[profile.id,profile.role,profile.office_id,profile.status,profile.is_active,profile.is_approved].join('/');
  useEffect(() => {
    let active=true;
    getReviewScope(profile).then(
      value=>{ if (active) setScope({key:scopeKey,offices:value.offices}); },
      ()=>{ if (active) setScope({key:scopeKey,error:true}); }
    );
    return ()=>{ active=false; };
  }, [scopeKey]);
  const verified = scope?.key===scopeKey ? scope : null;
  const office = verified?.offices?.find(o=>o.id===selected) || verified?.offices?.[0];
  const requestKey = [scopeKey,office?.id,month,months,compare].join('/');
  useEffect(() => {
    if (!office || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return;
    let active=true;
    const [year,number]=month.split('-').map(Number);
    Promise.all([readMonths(office.id,year,number,months),
      compare ? readMonths(office.id,year-1,number,months) : Promise.resolve([])])
      .then(([rows,prior])=>{ if(active) setResult({key:requestKey,rows,prior}); })
      .catch(()=>{ if(active) setResult({key:requestKey,error:true}); });
    return ()=>{ active=false; };
  }, [requestKey]);
  const report=result?.key===requestKey ? result : null;
  return <section className="space-y-4 p-5">
    <h1 className="text-2xl font-semibold">{title}</h1>
    <p>Recorded monthly office totals. Case acceptance uses the value accepted divided by the value diagnosed. A dash means the measure is unavailable.</p>
    {!verified ? <p role="status">Checking office access…</p> : verified.error ? <p role="alert">Office access could not be verified.</p> :
      !office ? <p>No active office is assigned.</p> : <>
        <div className="flex flex-wrap items-center gap-4">
          <label>Office <select value={office.id} onChange={e=>setSelected(e.target.value)}>
            {verified.offices.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}
          </select></label>
          <label>Through month <input type="month" value={month} onChange={e=>setMonth(e.target.value)}/></label>
          <label>Period <select value={months} onChange={e=>setMonths(Number(e.target.value))}><option value="6">6 months</option><option value="12">12 months</option></select></label>
          <label><input type="checkbox" checked={compare} onChange={e=>setCompare(e.target.checked)}/> Compare with prior year</label>
        </div>
        {!month ? <p>Select a month.</p> : !report ? <p role="status">Loading office totals…</p> : report.error ?
          <p role="alert">Verified office totals are unavailable.</p> : !report.rows.length ?
          <p>No recorded monthly totals for this office and period.</p> :
          <div className="overflow-x-auto"><table className="w-full text-left">
            <caption className="text-left">Monthly records · {office.name}</caption>
            <thead><tr><th scope="col">Month</th>{fields.map(([key,label])=><th scope="col" key={key}>{label}</th>)}
              {compare && <><th scope="col">Prior-year net production</th><th scope="col">Prior-year collections</th></>}
            </tr></thead>
            <tbody>{report.rows.map(row=>{
              const previous=report.prior.find(p=>p.report_year===row.report_year-1 && p.report_month===row.report_month);
              return <tr key={row.report_year+'-'+row.report_month}>
                <th scope="row">{row.report_year}-{String(row.report_month).padStart(2,'0')}</th>
                {fields.map(([key,,formatter])=><td key={key}>{format(row[key],formatter)}</td>)}
                {compare && <><td>{format(previous?.net_production,money)}</td><td>{format(previous?.collections_total,money)}</td></>}
              </tr>;
            })}</tbody></table></div>}
        <nav className="flex flex-wrap gap-4"><Link to="/rcm">Office A/R aging</Link>
          <Link to="/office-performance">Office Performance</Link><Link to="/daily-entry-form">End of Day</Link></nav>
      </>}
  </section>;
}
