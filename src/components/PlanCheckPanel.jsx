import React, {useMemo, useState} from 'react';
import {useRefreshRead} from '../hooks/useRefreshRead.js';
import {PLAN_DAYS, PLAN_START_NUMBER, PLAN_STATUS, PROBLEMS, buildPlanCheck} from '../lib/planCheck.js';
import {ReportTable} from './InventoryReports.jsx';

const when = at => new Date(at).toLocaleString('th-TH', {timeZone: 'Asia/Bangkok', dateStyle: 'short', timeStyle: 'short'});

export function PlanCheckPanel({api, revision}) {
  const [state, setState] = useState({busy: true});
  const [filter, setFilter] = useState('problems');
  const [search, setSearch] = useState('');
  useRefreshRead(() => api.plan_check({category: 'Sleepplug', days: PLAN_DAYS, start_number: PLAN_START_NUMBER}),
    data => setState({data}), e => setState({error: e.message || 'โหลดไม่สำเร็จ'}), [api, revision]);
  const check = useMemo(() => buildPlanCheck(state.data), [state.data]);
  if (state.busy) return <p role="status">กำลังโหลด…</p>;
  if (state.error) return <p role="alert">{state.error}</p>;
  if (!check.ready) return <p>ยังไม่มีข้อมูลจากชีตสำเนา Master Plan</p>;

  const problems = PROBLEMS.reduce((n, k) => n + check.counts[k], 0);
  const tabs = [['problems', 'ต้องตรวจ', problems], ...Object.entries(PLAN_STATUS).filter(([k]) => check.counts[k]).map(([k, label]) => [k, label, check.counts[k]]), ['missing', 'มีชื่อช่างในแผน แต่ยังไม่เบิก', check.missing.length]];
  const word = search.trim().toLowerCase();
  const has = (...v) => v.join(' ').toLowerCase().includes(word);
  const rows = filter === 'missing' ? check.missing.filter(m => has(m.code, m.model, m.technician))
    : check.rows.filter(r => (filter === 'problems' ? PROBLEMS.includes(r.status) : r.status === filter) && has(r.order_ref, r.model_name, r.staff_name))
      .map(r => ({...r, label: PLAN_STATUS[r.status], at: when(r.created_at)}));
  return <section aria-label="ตรวจกับ Master Plan">
    <p className="inv-muted">Sleepplug · คำขอ {PLAN_DAYS} วันล่าสุด · ข้อมูล Master Plan เมื่อ {when(state.data.synced_at)} · เป็นคำเตือนเท่านั้น ไม่มีผลกับการเบิก</p>
    {check.stale && <p role="alert">ข้อมูล Master Plan ไม่อัปเดตนานเกินไป ให้เปิดไฟล์ "สำเนา Master Plan" ดูแท็บ "ผลตรวจ"</p>}
    <nav className="inv-subnav" aria-label="ผลตรวจ">{tabs.map(([k, label, n]) => <button type="button" key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label} {n}</button>)}</nav>
    <div className="inv-filters"><label>ค้นหา<input value={search} placeholder="ออเดอร์ / รุ่น / ช่าง" onChange={e => setSearch(e.target.value)}/></label></div>
    <ReportTable key={`${filter}|${search}`} rows={rows} columns={filter === 'missing' ? [['code', 'ออเดอร์'], ['model', 'รุ่นในแผน'], ['technician', 'ช่างในแผน']]
      : [['order_ref', 'ออเดอร์'], ['label', 'ผลตรวจ'], ['detail', 'รายละเอียด'], ['model_name', 'รุ่นในแอป'], ['staff_name', 'ผู้ขอ'], ['at', 'วันที่ขอ']]}/>
  </section>;
}
