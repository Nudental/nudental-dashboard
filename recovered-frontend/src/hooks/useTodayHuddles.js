import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { businessDate, formatEasternTimestamp } from '../utils/businessDate';

// Children are selected through the same huddle the submission workflow writes.
// Only aggregate inputs and workflow state are needed by the Overview.
const fields = 'office_id,huddle_date,status,updated_at,huddle_provider_blocks(scheduled_today,daily_goal),huddle_checklist_items(section,completed)';

export function summarizeOfficeHuddle(row) {
  if (!row) return { state: 'absent' };
  const blocks = row.huddle_provider_blocks;
  const items = row.huddle_checklist_items;
  const total = field => {
    if (!Array.isArray(blocks) || !blocks.length) return null;
    const values = blocks.map(block => block?.[field]);
    if (values.some(v => !['number', 'string'].includes(typeof v) || (typeof v === 'string' && !v.trim()) || !Number.isFinite(Number(v)))) return null;
    return values.reduce((sum, value) => sum + Number(value), 0);
  };
  const percent = section => {
    if (!Array.isArray(items)) return null;
    const entries = section ? items.filter(item => item.section === section) : items;
    if (!entries.length || entries.some(item => typeof item.completed !== 'boolean')) return null;
    return Math.round(100 * entries.filter(item => item.completed).length / entries.length);
  };
  return { state:'ready', status:row.status, scheduledTotal:total('scheduled_today'), dailyGoalTotal:total('daily_goal'),
    overallPct:percent(), frontPct:percent('front_desk'), backPct:percent('back_office') };
}

export function useTodayHuddles(subject, officeIds, refreshKey) {
  const [date, setDate] = useState(businessDate);
  const [response, setResponse] = useState(null);
  const offices = [...new Set(officeIds)].sort().join(',');
  const key = JSON.stringify([subject, offices, date, refreshKey]);
  useEffect(() => {
    const tick = () => setDate(businessDate());
    const interval = setInterval(tick, 30000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(interval); document.removeEventListener('visibilitychange', tick); };
  }, []);
  useEffect(() => {
    if (!subject || !offices) return;
    let current = true;
    async function read() {
      try {
        const ids = offices.split(',');
        const {data, error} = await supabase.from('huddles').select(fields).eq('huddle_date', date).in('office_id', ids);
        if (error || !Array.isArray(data)) throw new Error('Huddle query unavailable');
        const rows = new Map();
        for (const row of data) {
          if (!ids.includes(row.office_id) || row.huddle_date !== date || rows.has(row.office_id)) throw new Error('Huddle scope mismatch');
          rows.set(row.office_id, row);
        }
        const stamps = data.map(row => Date.parse(row.updated_at)).filter(Number.isFinite);
        const latest = stamps.length ? formatEasternTimestamp(new Date(Math.max(...stamps)).toISOString()) : null;
        const submitted = data.filter(row => ['submitted', 'approved'].includes(row.status)).length;
        if (current) setResponse({key, state:'ready', rows, submitted, latest});
      } catch {
        if (current) setResponse({key, state:'unavailable'});
      }
    }
    read();
    return () => { current = false; };
  }, [key, subject, offices, date]);
  if (!subject || !offices) return {state:'unavailable'};
  return response?.key === key ? response : {state:'loading'};
}
