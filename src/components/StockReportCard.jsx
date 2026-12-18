import React, {useMemo, useState} from 'react';
import {useRefreshRead} from '../hooks/useRefreshRead.js';
import {currentMonth, monthRange} from '../lib/monthlyReport.js';
import {isAdjustment, isReceipt, loadStockBalances, loadStockMovements, stockHistory, stockSummary} from '../lib/stockReport.js';
import {ReportTable} from './InventoryReports.jsx';

const fmt = n => n === null ? '-' : Number(n).toLocaleString('th-TH', {maximumFractionDigits: 2});
const signed = n => (n > 0 ? '+' : '') + fmt(n);
const VIEWS = [['summary', 'สรุปคลัง'], ['receipts', 'รับเข้า'], ['adjustments', 'ปรับยอด'], ['history', 'ประวัติเข้า-ออก']];
const COLUMNS = {
  summary: [['name', 'วัตถุดิบ'], ['unit', 'หน่วย'], ['opening', 'ต้นงวด'], ['purchase', 'รับเข้า'], ['used', 'ใช้สุทธิ'], ['store', 'โอน/ขายหน้าร้าน'], ['adjust', 'ปรับยอด'], ['closing', 'ปลายงวด']],
  receipts: [['when', 'วันที่บันทึก'], ['material', 'วัตถุดิบ'], ['change', 'จำนวน'], ['unit', 'หน่วย'], ['supplier', 'ผู้ขาย'], ['document', 'PO / Invoice'], ['note', 'หมายเหตุ']],
  adjustments: [['when', 'วันที่บันทึก'], ['material', 'วัตถุดิบ'], ['beforeText', 'ก่อน'], ['afterText', 'หลัง'], ['change', 'ส่วนต่าง'], ['unit', 'หน่วย'], ['note', 'เหตุผล']],
  history: [['when', 'วันที่บันทึก'], ['material', 'วัตถุดิบ'], ['type', 'ประเภท'], ['change', 'เข้า / ออก'], ['afterText', 'คงเหลือ'], ['unit', 'หน่วย'], ['reference', 'ออเดอร์ / อ้างอิง'], ['note', 'หมายเหตุ']],
};

// Main-warehouse movements on screen. The summary is one small read; the entry list is read only
// when a tab that needs it is opened, and only for the chosen days.
export function StockReportCard({api, revision, month}) {
  const base = month || monthRange(currentMonth().year, currentMonth().month);
  const [range, setRange] = useState(base);
  const [shownMonth, setShownMonth] = useState(base.from);
  if (shownMonth !== base.from) { setShownMonth(base.from); setRange(base); }
  const [view, setView] = useState('summary');
  const [search, setSearch] = useState('');
  const [state, setState] = useState({key: '', data: null, error: ''});
  const {from, to} = range;
  const list = view !== 'summary';
  const key = `${from}|${to}|${list}`;
  useRefreshRead(() => (list ? loadStockMovements(api, from, to) : loadStockBalances(api, from, to)),
    data => setState({key, data, error: ''}), e => setState({key, data: null, error: e.message || 'โหลดไม่สำเร็จ'}), [api, revision, from, to, list]);
  const ready = state.key === key ? state : null;

  const rows = useMemo(() => {
    if (!ready?.data) return [];
    const word = search.trim().toLowerCase();
    if (!list) return stockSummary(ready.data).filter(m => m.name.toLowerCase().includes(word)).map(m => ({
      name: m.name, unit: m.unit, opening: fmt(m.opening), purchase: fmt(m.purchase), used: fmt(m.issue - m.returned),
      store: fmt(m.transfer + m.sale), adjust: signed(m.adjustIn - m.adjustOut), closing: fmt(m.closing)}));
    return stockHistory(ready.data).filter(r => view === 'history' || (view === 'receipts' ? isReceipt(r) : isAdjustment(r)))
      .filter(r => `${r.material} ${r.reference} ${r.note} ${r.supplier}`.toLowerCase().includes(word)).reverse()
      .map(r => ({...r, when: `${r.date} ${r.time}`, change: signed(r.delta), beforeText: fmt(r.before), afterText: fmt(r.after), document: [r.po, r.invoice].filter(Boolean).join(' / ')}));
  }, [ready, list, view, search]);

  return <section className="mr-card mr-stock" aria-label="รายงานคลัง">
    <h3>คลังหลัก: สรุป / รับเข้า / ปรับยอด / ประวัติ</h3>
    <div className="inv-filters">
      <label>ตั้งแต่<input type="date" value={from} onChange={e => e.target.value && setRange(r => ({...r, from: e.target.value}))}/></label>
      <label>ถึง<input type="date" value={to} onChange={e => e.target.value && setRange(r => ({...r, to: e.target.value}))}/></label>
      <label>ค้นหา<input value={search} placeholder={list ? 'วัตถุดิบ / ออเดอร์ / หมายเหตุ' : 'วัตถุดิบ'} onChange={e => setSearch(e.target.value)}/></label>
    </div>
    <nav className="inv-subnav" aria-label="รายงานคลัง">{VIEWS.map(([k, label]) => <button type="button" key={k} aria-pressed={view === k} onClick={() => setView(k)}>{label}</button>)}</nav>
    {!ready && <p role="status">กำลังโหลด…</p>}
    {ready?.error && <p role="alert">{ready.error}</p>}
    {ready?.data && <ReportTable key={`${key}|${view}|${search}`} rows={rows} columns={COLUMNS[view]}/>}
    <p className="inv-muted">นับตามวันที่บันทึกในแอป{list ? ' · รายการล่าสุดอยู่บนสุด' : ' · ปลายงวด = ยอด ณ สิ้นวันสุดท้ายที่เลือก'}</p>
  </section>;
}
