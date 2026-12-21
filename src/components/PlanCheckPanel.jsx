import React, {useMemo, useState} from 'react';
import {useRefreshRead} from '../hooks/useRefreshRead.js';
import {PLAN_CATEGORIES, PLAN_DAYS, PLAN_STATUS, PROBLEMS, START_NUMBERS, buildPlanCheck, ciemLacks, planWeek} from '../lib/planCheck.js';
import {ReportTable} from './InventoryReports.jsx';

const when = at => new Date(at).toLocaleString('th-TH', {timeZone: 'Asia/Bangkok', dateStyle: 'short', timeStyle: 'short'});
const day = d => new Date(`${d}T00:00:00Z`).toLocaleDateString('th-TH', {timeZone: 'UTC', day: 'numeric', month: 'short', year: '2-digit'});
const HELP = {
  finished: 'แผนลงวันที่ทำเสร็จแล้ว แต่ในแอปยังไม่มีคำขอเบิก ควรตามช่างให้กดเบิก',
  assembled: 'แผนลงวันที่ประกอบ Electric แล้ว แต่ในแอปยังไม่มีการเบิก Driver ของเลขนี้ ควรตามให้กดเบิก',
  finishedCIEM: 'แผนลงวันที่ทำเสร็จแล้ว แต่ในแอปยังเบิกไม่ครบ (Driver และแพ็กเกจ) ควรตามให้กดเบิก',
  working: 'แผนมีชื่อช่างแล้ว แต่ยังไม่ลงวันเสร็จและยังไม่เบิก อาจกำลังทำอยู่',
  mismatch: 'คำขอที่ค้างคิวและไม่ตรงกับแผน (ช่างติ๊กยืนยันแล้วเบิกต่อ หรือแผนเปลี่ยนทีหลัง) ตรวจก่อนหยิบ',
};

// Above the picking queue: names the waiting orders that differ from the plan, so the rest need no check.
export function PlanQueueNotice({api, revision, category = 'Sleepplug'}) {
  const [data, setData] = useState(null);
  useRefreshRead(() => api.plan_check({category, days: PLAN_DAYS, start_number: START_NUMBERS[category]}), setData, () => setData(null), [api, revision, category]);
  const check = useMemo(() => buildPlanCheck(data, Date.now(), category), [data, category]);
  if (!check.ready) return null;
  const waiting = check.rows.filter(r => r.pending), differ = waiting.filter(r => PROBLEMS.includes(r.status));
  if (!waiting.length) return null;
  if (!differ.length) return <p className="plan-ok">✓ {category} ในคิว {waiting.length} ออเดอร์ ไม่มีรายการที่ขัดกับแผน{check.stale ? ' (ข้อมูลแผนไม่ใช่ล่าสุด)' : ''}</p>;
  return <details className="plan-warn plan-queue" open={differ.length <= 5}><summary>ดูก่อนหยิบ: {differ.length} จาก {waiting.length} ออเดอร์ {category} ไม่ตรงกับแผน</summary>
    {differ.map(r => <p key={r.id}><strong>{r.order_ref}</strong> {PLAN_STATUS[r.status]} · {r.detail}</p>)}</details>;
}

// Head only: work missing from the app, and requests that went through although they differ from the plan.
export function PlanCheckPanel({api, revision}) {
  const [state, setState] = useState({busy: true});
  const [view, setView] = useState('finished');
  const [offset, setOffset] = useState(0);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('Sleepplug');
  const ciem = category === 'CIEM';
  useRefreshRead(() => { setState({busy: true}); return api.plan_check({category, days: PLAN_DAYS, start_number: START_NUMBERS[category]}); },
    data => setState({data}), e => setState({error: e.message || 'โหลดไม่สำเร็จ'}), [api, revision, category]);
  const check = useMemo(() => buildPlanCheck(state.data, Date.now(), category), [state.data, category]);
  const pick = <nav className="inv-subnav" aria-label="สินค้า">{PLAN_CATEGORIES.map(c => <button type="button" key={c} aria-pressed={category === c}
    onClick={() => { setCategory(c); setView('finished'); setOffset(0); setSearch(''); }}>{c}</button>)}</nav>;
  if (state.busy) return <>{pick}<p role="status">กำลังโหลด…</p></>;
  if (state.error) return <>{pick}<p role="alert">{state.error}</p></>;
  if (!check.ready) return <>{pick}<p>ยังไม่มีข้อมูล {category} จากชีตสำเนา Master Plan</p></>;

  const week = planWeek(offset);
  const finished = check.missing.filter(m => m.finished_on && m.finished_on >= week.from && m.finished_on <= week.to);
  const older = check.missing.filter(m => m.finished_on && m.finished_on < week.from).length;
  const working = check.missing.filter(m => !m.finished_on);
  // Listed week by week (folded): a technician may simply have forgotten to type their name.
  const weekCancelled = check.cancelled.filter(m => m.finished_on >= week.from && m.finished_on <= week.to);
  // Counted as work to do only while the goods are not picked yet; picked ones are kept below for reference.
  const differ = check.rows.filter(r => PROBLEMS.includes(r.status));
  const mismatch = differ.filter(r => r.pending), picked = differ.filter(r => !r.pending);
  const word = search.trim().toLowerCase();
  const has = (...v) => v.join(' ').toLowerCase().includes(word);
  const rows = view === 'mismatch' ? mismatch.filter(r => has(r.order_ref, r.model_name, r.staff_name)).map(r => ({...r, label: PLAN_STATUS[r.status], at: when(r.created_at)}))
    : view === 'assembled' ? (check.assembled || []).filter(m => has(m.code, m.model)).map(m => ({...m, at: day(m.assembled_on)}))
    : (view === 'finished' ? finished : working).filter(m => has(m.code, m.model, m.technician)).map(m => ({...m, technician: m.technician || 'ไม่ได้ระบุ', lacks: ciem ? ciemLacks(m) : '', done: m.finished_on ? day(m.finished_on) : ''}));
  const columns = view === 'assembled' ? [['code', 'ออเดอร์'], ['model', 'รุ่นในแผน'], ['at', 'วันที่ประกอบ Electric']]
    : view === 'mismatch' ? [['order_ref', 'ออเดอร์'], ['label', 'ผลตรวจ'], ['detail', 'รายละเอียด'], ['staff_name', 'ผู้ขอ'], ['at', 'วันที่ขอ']]
    : ciem ? [['code', 'ออเดอร์'], ['model', 'รุ่นในแผน'], ['lacks', 'ยังไม่เบิก'], ['done', 'วันที่ทำเสร็จ']]
    : [['code', 'ออเดอร์'], ['model', 'รุ่นในแผน'], ['technician', 'ช่างในแผน'], ...(view === 'finished' ? [['done', 'วันที่ทำเสร็จ']] : [])];
  return <section aria-label="ตรวจกับ Master Plan">
    {pick}
    <p className="inv-muted">{category} · ข้อมูลแผนเมื่อ {when(state.data.synced_at)}</p>
    {check.stale && <p role="alert">ข้อมูลแผนไม่อัปเดตนานเกินไป ให้เปิดไฟล์ "สำเนา Master Plan" ดูแท็บ "ผลตรวจ"</p>}
    <nav className="inv-subnav" aria-label="ผลตรวจ">{[['finished', 'เสร็จแล้ว ยังไม่เบิก', finished.length], ...(ciem ? [['assembled', 'ประกอบแล้ว ยังไม่เบิก Driver', (check.assembled || []).length]] : [['working', 'มีช่างแล้ว ยังไม่เบิก', working.length]]), ['mismatch', 'เบิกไม่ตรงแผน', mismatch.length]]
      .map(([k, label, n]) => <button type="button" key={k} aria-pressed={view === k} onClick={() => setView(k)}>{label} {n}</button>)}</nav>
    <p className="inv-muted">{HELP[ciem && view === 'finished' ? 'finishedCIEM' : view]}</p>
    {view === 'finished' && <div className="plan-week"><button type="button" aria-label="สัปดาห์ก่อน" onClick={() => setOffset(offset - 1)}>‹</button><strong>{offset === 0 ? 'สัปดาห์นี้ ' : ''}{day(week.from)} – {day(week.to)}</strong><button type="button" aria-label="สัปดาห์ถัดไป" disabled={offset >= 0} onClick={() => setOffset(offset + 1)}>›</button>
      {older > 0 && <span className="plan-older">ค้างจากสัปดาห์ก่อนหน้า {older} ออเดอร์</span>}</div>}
    <div className="inv-filters"><label>ค้นหา<input value={search} placeholder={ciem ? "ออเดอร์ / รุ่น" : "ออเดอร์ / รุ่น / ช่าง"} onChange={e => setSearch(e.target.value)}/></label></div>
    {view === 'finished' && weekCancelled.length > 0 && <details className="inv-muted"><summary>ไม่นับออเดอร์ที่ถือว่ายกเลิก {weekCancelled.length} รายการ {ciem ? '(สถานะในแผนเป็นยกเลิก) เช็กว่ายกเลิกจริง' : '(มีวันที่เสร็จ แต่ไม่มีชื่อช่าง) เช็กว่ายกเลิกจริง หรือช่างลืมใส่ชื่อ'}</summary>{weekCancelled.map(m => `${m.code} (${day(m.finished_on)})`).join(', ')}</details>}
    <ReportTable key={`${category}|${view}|${offset}|${search}`} rows={rows} columns={columns}/>
    {view === 'mismatch' && picked.length > 0 && <details className="inv-muted"><summary>หยิบไปแล้ว {picked.length} รายการ (ดูย้อนหลัง {PLAN_DAYS} วัน ห้ามเบิกซ้ำ)</summary>
      {picked.map(r => <p key={r.id}><strong>{r.order_ref}</strong> {PLAN_STATUS[r.status]} · {r.detail} · {r.staff_name} {when(r.created_at)}</p>)}</details>}
  </section>;
}
