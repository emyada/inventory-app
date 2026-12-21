import React, {useMemo, useState} from 'react';
import {useRefreshRead} from '../hooks/useRefreshRead.js';
import {PLAN_DAYS, PLAN_START_NUMBER, PLAN_STATUS, PROBLEMS, buildPlanCheck, planWeek} from '../lib/planCheck.js';
import {ReportTable} from './InventoryReports.jsx';

const when = at => new Date(at).toLocaleString('th-TH', {timeZone: 'Asia/Bangkok', dateStyle: 'short', timeStyle: 'short'});
const day = d => new Date(`${d}T00:00:00Z`).toLocaleDateString('th-TH', {timeZone: 'UTC', day: 'numeric', month: 'short', year: '2-digit'});
const HELP = {
  finished: 'แผนลงวันที่ทำเสร็จแล้ว แต่ในแอปยังไม่มีคำขอเบิก ควรตามช่างให้กดเบิก',
  working: 'แผนมีชื่อช่างแล้ว แต่ยังไม่ลงวันเสร็จและยังไม่เบิก อาจกำลังทำอยู่',
  mismatch: 'คำขอที่ค้างคิวและไม่ตรงกับแผน (ช่างติ๊กยืนยันแล้วเบิกต่อ หรือแผนเปลี่ยนทีหลัง) ตรวจก่อนหยิบ',
};

// Above the picking queue: names the waiting orders that differ from the plan, so the rest need no check.
export function PlanQueueNotice({api, revision}) {
  const [data, setData] = useState(null);
  useRefreshRead(() => api.plan_check({category: 'Sleepplug', days: PLAN_DAYS, start_number: PLAN_START_NUMBER}), setData, () => setData(null), [api, revision]);
  const check = useMemo(() => buildPlanCheck(data), [data]);
  if (!check.ready) return null;
  const waiting = check.rows.filter(r => r.pending), differ = waiting.filter(r => PROBLEMS.includes(r.status));
  if (!waiting.length) return null;
  if (!differ.length) return <p className="plan-ok">✓ Sleepplug ในคิว {waiting.length} ออเดอร์ ไม่มีรายการที่ขัดกับแผน{check.stale ? ' (ข้อมูลแผนไม่ใช่ล่าสุด)' : ''}</p>;
  return <details className="plan-warn plan-queue" open={differ.length <= 5}><summary>ดูก่อนหยิบ: {differ.length} จาก {waiting.length} ออเดอร์ Sleepplug ไม่ตรงกับแผน</summary>
    {differ.map(r => <p key={r.id}><strong>{r.order_ref}</strong> {PLAN_STATUS[r.status]} · {r.detail}</p>)}</details>;
}

// Head only: work missing from the app, and requests that went through although they differ from the plan.
export function PlanCheckPanel({api, revision}) {
  const [state, setState] = useState({busy: true});
  const [view, setView] = useState('finished');
  const [offset, setOffset] = useState(0);
  const [search, setSearch] = useState('');
  useRefreshRead(() => api.plan_check({category: 'Sleepplug', days: PLAN_DAYS, start_number: PLAN_START_NUMBER}),
    data => setState({data}), e => setState({error: e.message || 'โหลดไม่สำเร็จ'}), [api, revision]);
  const check = useMemo(() => buildPlanCheck(state.data), [state.data]);
  if (state.busy) return <p role="status">กำลังโหลด…</p>;
  if (state.error) return <p role="alert">{state.error}</p>;
  if (!check.ready) return <p>ยังไม่มีข้อมูลจากชีตสำเนา Master Plan</p>;

  const week = planWeek(offset);
  const finished = check.missing.filter(m => m.finished_on && m.finished_on >= week.from && m.finished_on <= week.to);
  const older = check.missing.filter(m => m.finished_on && m.finished_on < week.from).length;
  const working = check.missing.filter(m => !m.finished_on);
  // Shown every week, not folded away: a technician may simply have forgotten to type their name.
  const weekCancelled = check.cancelled.filter(m => m.finished_on >= week.from && m.finished_on <= week.to);
  // Counted as work to do only while the goods are not picked yet; picked ones are kept below for reference.
  const differ = check.rows.filter(r => PROBLEMS.includes(r.status));
  const mismatch = differ.filter(r => r.pending), picked = differ.filter(r => !r.pending);
  const word = search.trim().toLowerCase();
  const has = (...v) => v.join(' ').toLowerCase().includes(word);
  const rows = view === 'mismatch' ? mismatch.filter(r => has(r.order_ref, r.model_name, r.staff_name)).map(r => ({...r, label: PLAN_STATUS[r.status], at: when(r.created_at)}))
    : (view === 'finished' ? finished : working).filter(m => has(m.code, m.model, m.technician)).map(m => ({...m, technician: m.technician || 'ไม่ได้ระบุ', done: m.finished_on ? day(m.finished_on) : ''}));
  const columns = view === 'mismatch' ? [['order_ref', 'ออเดอร์'], ['label', 'ผลตรวจ'], ['detail', 'รายละเอียด'], ['staff_name', 'ผู้ขอ'], ['at', 'วันที่ขอ']]
    : [['code', 'ออเดอร์'], ['model', 'รุ่นในแผน'], ['technician', 'ช่างในแผน'], ...(view === 'finished' ? [['done', 'วันที่ทำเสร็จ']] : [])];
  return <section aria-label="ตรวจกับ Master Plan">
    <p className="inv-muted">Sleepplug · ข้อมูลแผนเมื่อ {when(state.data.synced_at)}</p>
    {check.stale && <p role="alert">ข้อมูลแผนไม่อัปเดตนานเกินไป ให้เปิดไฟล์ "สำเนา Master Plan" ดูแท็บ "ผลตรวจ"</p>}
    <nav className="inv-subnav" aria-label="ผลตรวจ">{[['finished', 'เสร็จแล้ว ยังไม่เบิก', finished.length], ['working', 'มีช่างแล้ว ยังไม่เบิก', working.length], ['mismatch', 'เบิกไม่ตรงแผน', mismatch.length]]
      .map(([k, label, n]) => <button type="button" key={k} aria-pressed={view === k} onClick={() => setView(k)}>{label} {n}</button>)}</nav>
    <p className="inv-muted">{HELP[view]}</p>
    {view === 'finished' && <div className="plan-week"><button type="button" aria-label="สัปดาห์ก่อน" onClick={() => setOffset(offset - 1)}>‹</button><strong>{offset === 0 ? 'สัปดาห์นี้ ' : ''}{day(week.from)} – {day(week.to)}</strong><button type="button" aria-label="สัปดาห์ถัดไป" disabled={offset >= 0} onClick={() => setOffset(offset + 1)}>›</button>
      {older > 0 && <span className="plan-older">ค้างจากสัปดาห์ก่อนหน้า {older} ออเดอร์</span>}</div>}
    <div className="inv-filters"><label>ค้นหา<input value={search} placeholder="ออเดอร์ / รุ่น / ช่าง" onChange={e => setSearch(e.target.value)}/></label></div>
    {view === 'finished' && weekCancelled.length > 0 && <div role="status" className="plan-cancelled">
      <strong>⚠️ มี {weekCancelled.length} ออเดอร์ที่มีวันที่เสร็จ แต่ไม่มีชื่อช่าง</strong>
      <p>ระบบถือว่ายกเลิก จึงไม่นับในรายการ ให้เช็กว่ายกเลิกจริง หรือช่างลืมใส่ชื่อในแผน</p>
      <p>{weekCancelled.map(m => `${m.code} ${m.model || ''} (${day(m.finished_on)})`).join(' · ')}</p></div>}
    <ReportTable key={`${view}|${offset}|${search}`} rows={rows} columns={columns}/>
    {view === 'mismatch' && picked.length > 0 && <details className="inv-muted"><summary>หยิบไปแล้ว {picked.length} รายการ (ดูย้อนหลัง {PLAN_DAYS} วัน ห้ามเบิกซ้ำ)</summary>
      {picked.map(r => <p key={r.id}><strong>{r.order_ref}</strong> {PLAN_STATUS[r.status]} · {r.detail} · {r.staff_name} {when(r.created_at)}</p>)}</details>}
  </section>;
}
