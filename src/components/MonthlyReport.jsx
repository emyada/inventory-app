import React, {useMemo, useState} from 'react';
import {Download} from 'lucide-react';
import {useRefreshRead} from '../hooks/useRefreshRead.js';
import {loadAllRequests, localDay} from '../lib/inventoryReports.js';
import {buildMonthlyReport, currentMonth, lowMaterials, monthLabel, monthRange, shiftMonth} from '../lib/monthlyReport.js';
import {buildMonthlyWorkbook, buildMasterStockWorkbook} from '../lib/monthlyWorkbook.js';
import {buildMasterStock, loadMasterStockData} from '../lib/masterStock.js';
import {loadStockReport, peopleFrom} from '../lib/stockReport.js';
import {loadSetRecipes, storefrontPieces} from '../lib/storeSets.js';
import {managementCatalog} from '../lib/inventoryModelCatalog.js';
import {StockReportCard} from './StockReportCard.jsx';

function useLoad(load, deps) {
  const [state, setState] = useState({busy: true, error: null, data: null});
  useRefreshRead(() => { setState(s => ({...s, busy: true, error: null})); return load(); },
    data => setState({busy: false, error: null, data}),
    e => setState({busy: false, error: e.message || 'โหลดไม่สำเร็จ', data: null}), deps);
  return state;
}
const ALL = '__all__';
const REPAIR = '__repair__';
const SALES_LIMIT = 1000;
const NO_DATES = {from: '', to: '', split: false, whFrom: '', whTo: ''};
const fmt = n => Number(n).toLocaleString('th-TH', {maximumFractionDigits: 2});

function saveFile({filename, type, body}) {
  const url = URL.createObjectURL(new Blob([body], {type}));
  const a = document.createElement('a');
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 100);
}

// Month-end report for the head of production (design B): category cards, materials of the
// chosen category, items to reorder, and one download button for the Excel workbook.
export function MonthlyReport({api, revision}) {
  const [ym, setYm] = useState(currentMonth());
  const [picked, setPicked] = useState('');
  const [message, setMessage] = useState('');
  const [ex, setEx] = useState(NO_DATES);
  const [downloading, setDownloading] = useState(false);
  const [ms, setMs] = useState({from: '', to: '', busy: false, message: ''});
  const {from, to} = monthRange(ym.year, ym.month);
  const requests = useLoad(() => loadAllRequests(api), [api, revision]);
  // Secondary reads: a failure here only removes that part of the page / workbook.
  const combined = useLoad(() => api.combined_balance(), [api, revision]);
  const store = useLoad(() => api.store_report({date_from: from, date_to: to, timezone: 'Asia/Bangkok'}), [api, revision, from, to]);

  const report = useMemo(() => {
    if (!requests.data) return null;
    try { return buildMonthlyReport(requests.data, from, to); } catch (e) { return {error: e.message}; }
  }, [requests.data, from, to]);
  const low = useMemo(() => lowMaterials(combined.data), [combined.data]);

  if (requests.busy) return <section className="mr" aria-label="รายงานสิ้นเดือน"><h2>รายงานสิ้นเดือน</h2><p role="status">กำลังโหลด…</p></section>;
  if (requests.error || report?.error) return <section className="mr"><h2>รายงานสิ้นเดือน</h2><p role="alert">{requests.error || report.error} กรุณาโหลดใหม่</p></section>;

  const shown = report.categories.filter(c => c.pairs > 0);
  const showAll = picked === ALL && shown.length > 0;
  const showRepair = picked === REPAIR && report.repairs.length > 0;
  const active = showAll || showRepair ? null : (shown.find(c => c.name === picked) || shown[0] || null);
  const matTitle = showRepair ? 'ซ่อมและอื่นๆ' : showAll ? 'ทั้งหมด' : active?.name;
  const matRows = showRepair ? report.repairMaterials : showAll ? [...report.materialsAll].sort((a, b) => b.qty - a.qty || a.material.localeCompare(b.material)) : (active?.materials || []);
  // Empty = follow the month shown above. The warehouse dates follow the production dates until set apart.
  const exFrom = ex.from || from, exTo = ex.to || to;
  const whFrom = ex.split ? ex.whFrom || exFrom : exFrom, whTo = ex.split ? ex.whTo || exTo : exTo;
  const download = async () => {
    if (exTo < exFrom || whTo < whFrom) { setMessage('วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่มต้น'); return; }
    setMessage(''); setDownloading(true);
    try {
      const storeRange = {date_from: whFrom, date_to: whTo, timezone: 'Asia/Bangkok'};
      const order = await api.list_materials({include_inactive: false});
      const [stockReport, storeResult, salesResult] = await Promise.all([
        loadStockReport(api, whFrom, whTo, {people: peopleFrom(requests.data), order}),
        api.store_report(storeRange).catch(() => null), api.store_list_sales({...storeRange, limit: SALES_LIMIT}).catch(() => null)]);
      const setRecipes = storeResult && await loadSetRecipes(api, managementCatalog.loadBom, storeResult.items).catch(() => null);
      saveFile(buildMonthlyWorkbook(buildMonthlyReport(requests.data, exFrom, exTo), {stock: order, stockReport,
        storeItems: storeResult?.items || null, setRecipes, mainSales: storeResult?.main_sales || null,
        storeSales: (salesResult || []).filter(x => { const d = localDay(x.created_at); return d >= whFrom && d <= whTo; })}));
      setMessage([!storeResult || !salesResult || !setRecipes ? 'ไฟล์นี้ข้อมูลหน้าร้านไม่ครบ เพราะโหลดไม่สำเร็จ' : 'ดาวน์โหลดแล้ว',
        salesResult?.length >= SALES_LIMIT && `รายการขายหน้าร้านเกิน ${SALES_LIMIT} บิล อาจไม่ครบ ให้เลือกช่วงสั้นลง`].filter(Boolean).join(' · '));
    } catch (e) { setMessage(e.message || 'สร้างไฟล์ไม่สำเร็จ'); }
    setDownloading(false);
  };
  const changeMonth = delta => { setYm(shiftMonth(ym, delta)); setEx(NO_DATES); setMessage(''); };

  const msFrom = ms.from || from, msTo = ms.to || to;
  const downloadMasterStock = async () => {
    if (msTo < msFrom) { setMs(m => ({...m, message: 'วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่มต้น'})); return; }
    setMs(m => ({...m, busy: true, message: ''}));
    try {
      const [data, front] = await Promise.all([loadMasterStockData(api, msFrom, msTo),
        api.store_report({date_from: msFrom, date_to: msTo, timezone: 'Asia/Bangkok'})
          .then(async r => storefrontPieces(r.items, await loadSetRecipes(api, managementCatalog.loadBom, r.items))).catch(() => null)]);
      const rows = buildMasterStock(data, front);
      saveFile(buildMasterStockWorkbook(rows, {from: msFrom, to: msTo, front}));
      setMs(m => ({...m, busy: false, message: front ? `ดาวน์โหลดแล้ว ${rows.length} รายการ` : `ดาวน์โหลดแล้ว ${rows.length} รายการ · โหลดยอดหน้าร้านไม่สำเร็จ ไฟล์นี้ไม่มีคอลัมน์หน้าร้าน`}));
    } catch (e) { setMs(m => ({...m, busy: false, message: e.message || 'สร้างไฟล์ไม่สำเร็จ'})); }
  };

  return <section className="mr" aria-label="รายงานสิ้นเดือน">
    <div className="mr-top">
      <h2>รายงานสิ้นเดือน</h2>
      <div className="mr-month" role="group" aria-label="เลือกเดือน">
        <button type="button" aria-label="เดือนก่อนหน้า" onClick={() => changeMonth(-1)}>‹</button>
        <span>{monthLabel(ym)}</span>
        <button type="button" aria-label="เดือนถัดไป" onClick={() => changeMonth(1)}>›</button>
      </div>
    </div>
    <div className="mr-cols">
      <div className="mr-left">
        <div className="mr-cats">
          <button type="button" className="mr-card mr-total" aria-pressed={showAll} onClick={() => setPicked(ALL)}><small>ผลิตทั้งหมด</small><strong>{fmt(report.totalPairs)}</strong><em>คู่</em><p>ซ่อมและอื่นๆ แยก {report.repairCount} รายการ</p></button>
          {shown.map(c => <button type="button" key={c.name} className="mr-card mr-cat" aria-pressed={!showAll && !showRepair && active?.name === c.name} onClick={() => setPicked(c.name)}>
            <small>{c.name}</small><strong>{fmt(c.pairs)}</strong><em>คู่</em><p>{c.models.length} รุ่น</p></button>)}
          {report.repairs.length > 0 && <button type="button" className="mr-card mr-cat mr-repair" aria-pressed={showRepair} onClick={() => setPicked(REPAIR)}>
            <small>ซ่อมและอื่นๆ</small><strong>{fmt(report.repairs.length)}</strong><em>รายการ</em><p>{report.repairMaterials.length} วัตถุดิบ</p></button>}
        </div>
        {!shown.length && <p className="inv-empty">เดือนนี้ยังไม่มีงานผลิต</p>}
        {showAll && <div className="mr-card"><h3>ทั้งหมด — แยกตามหมวดและรุ่น</h3>
          {shown.map(c => <div className="mr-group" key={c.name}>
            <div className="mr-row mr-row-head"><span>{c.name}</span><span>{fmt(c.pairs)}</span></div>
            {c.models.map(m => <div className="mr-row mr-row-sub" key={m.model}><span>{m.model}</span><span>{fmt(m.pairs)}</span></div>)}
          </div>)}
          <div className="mr-row mr-row-head mr-row-total"><span>รวม</span><span>{fmt(report.totalPairs)}</span></div></div>}
        {showRepair && <div className="mr-card"><h3>ซ่อมและอื่นๆ — เบิกอะไร เพราะอะไร</h3>
          {report.repairs.map(r => <div className="mr-repair-item" key={r.request_id}>
            <div className="mr-row mr-row-head"><span>{r.order || '-'}{r.model ? ` · ${r.model}` : ''}</span><span>{r.date} {r.time}</span></div>
            <p className="inv-muted">เบิกโดย {r.worker || '-'}</p>
            <p>เหตุผล: {r.reason || <span className="inv-muted">ไม่ได้ระบุ</span>}</p>
            {r.lines.length ? r.lines.map((l, i) => <div className="mr-row mr-row-sub" key={i}><span>{l.material}</span><span>{fmt(l.qty)} {l.unit}</span></div>) : <p className="inv-muted">ไม่มีรายการวัตถุดิบ</p>}
          </div>)}
          <p className="inv-muted">ไม่นับเป็นยอดผลิต · วัตถุดิบของงานซ่อมรวมอยู่ในการ์ด "ผลิตทั้งหมด" ด้วย</p></div>}
        {active && <div className="mr-card"><h3>{active.name} — แยกตามรุ่น</h3>
          {active.models.map(m => <div className="mr-row" key={m.model}><span>{m.model}</span><span>{fmt(m.pairs)}</span></div>)}</div>}
      </div>
      <div className="mr-right">
        {matTitle && <div className="mr-card"><h3>{matTitle} — วัตถุดิบที่ใช้ตาม BOM</h3>
          {matRows.slice(0, 8).map(m => <div className="mr-row" key={m.material + m.unit}><span>{m.material}</span><span>{fmt(m.qty)} {m.unit}</span></div>)}
          {matRows.length > 8 && <details><summary>ดูทั้ง {matRows.length} รายการ</summary>
            {matRows.slice(8).map(m => <div className="mr-row" key={m.material + m.unit}><span>{m.material}</span><span>{fmt(m.qty)} {m.unit}</span></div>)}</details>}
          {showAll && report.repairCount > 0 && <p className="inv-muted">รวมวัตถุดิบของงานซ่อมและอื่นๆ ด้วย</p>}
        </div>}
        {(report.unfinished.length > 0 || report.waitingPick > 0) && <div className="mr-card mr-unfinished"><h3>ไม่เสร็จ / ยกไปเดือนหน้า</h3>
          {report.unfinished.map(j => <div className="mr-row" key={j.id}><span>{j.order} · {j.model}<small>{j.worker}{j.continued ? ` · ทำต่อแล้ว ${j.continued.date}` : ' · ยังไม่ได้ทำต่อ'}</small></span><span>1 คู่</span></div>)}
          {report.unfinishedLoss.length > 0 && <details><summary>สูญเสียจากงานไม่เสร็จ ({report.unfinishedLoss.length} รายการ)</summary>
            {report.unfinishedLoss.map(m => <div className="mr-row" key={m.material + m.unit}><span>{m.material}</span><span>{fmt(m.qty)} {m.unit}</span></div>)}</details>}
          {report.waitingPick > 0 && <p className="inv-muted">ยื่นแล้วแต่ยังไม่ได้หยิบ {report.waitingPick} ออเดอร์ (ยังไม่ตัดสต็อก ใช้กระทบยอดตอนนับ)</p>}
          <p className="inv-muted">ไม่นับเป็นยอดผลิต และไม่นับในวัตถุดิบที่ใช้ของเดือนนี้</p>
        </div>}
        {(store.data?.main_sales || []).length > 0 && <div className="mr-card"><h3>ขายจากคลังหลัก (หน้าร้าน)</h3>
          {store.data.main_sales.slice(0, 8).map(m => <div className="mr-row" key={m.material_id || m.name}><span>{m.name}</span><span>{fmt(m.qty)} {m.unit}</span></div>)}
          {store.data.main_sales.length > 8 && <details><summary>ดูทั้ง {store.data.main_sales.length} รายการ</summary>
            {store.data.main_sales.slice(8).map(m => <div className="mr-row" key={m.material_id || m.name}><span>{m.name}</span><span>{fmt(m.qty)} {m.unit}</span></div>)}</details>}
          <p className="inv-muted">ของที่ตัดจากคลังหลักตอนขายหน้าร้าน ใช้ประกอบการสั่งซื้อ</p>
        </div>}
        <div className="mr-card mr-warn"><h3>ควรสั่งเพิ่ม</h3>
          {combined.busy && <p role="status">กำลังโหลด…</p>}
          {combined.error && <p role="alert">โหลดยอดรวมไม่สำเร็จ</p>}
          {!combined.busy && !combined.error && !low.length && <p>ไม่มีวัตถุดิบใกล้หมด</p>}
          {low.slice(0, 8).map(m => <div className="mr-row" key={m.name}><span>{m.name}</span><span>เหลือ {fmt(m.total)} {m.unit}</span></div>)}
          {low.length > 8 && <details><summary>ดูทั้ง {low.length} รายการ</summary>
            {low.slice(8).map(m => <div className="mr-row" key={m.name}><span>{m.name}</span><span>เหลือ {fmt(m.total)} {m.unit}</span></div>)}</details>}
          <p className="inv-muted">รวมคลังหลัก + อะไหล่หน้าร้านแล้ว</p>
        </div>
        <div className="mr-card">
          <div className="inv-filters" role="group" aria-label="ช่วงวันที่ Excel">
            <label>ตั้งแต่<input type="date" value={exFrom} onChange={e => setEx(x => ({...x, from: e.target.value}))}/></label>
            <label>ถึง<input type="date" value={exTo} onChange={e => setEx(x => ({...x, to: e.target.value}))}/></label>
          </div>
          <label className="mr-split"><input type="checkbox" checked={ex.split} onChange={e => setEx(x => ({...x, split: e.target.checked}))}/> ใช้ช่วงวันที่คลังคนละช่วงกับการผลิต</label>
          {ex.split && <div className="inv-filters" role="group" aria-label="ช่วงวันที่คลัง">
            <label>คลังตั้งแต่<input type="date" value={whFrom} onChange={e => setEx(x => ({...x, whFrom: e.target.value}))}/></label>
            <label>คลังถึง<input type="date" value={whTo} onChange={e => setEx(x => ({...x, whTo: e.target.value}))}/></label>
          </div>}
          <button type="button" className="inv-primary mr-download" disabled={downloading} onClick={download}><Download size={18}/> {downloading ? 'กำลังสร้างไฟล์…' : 'ดาวน์โหลด Excel'}</button>
          <p className="inv-muted">ไฟล์เดียวมีครบ: สรุปการผลิต · วัตถุดิบแยกหมวด · ซ่อมและอื่นๆ · รายการดิบ (มีชื่อผู้เบิก) · ลำดับนับสต็อก · หน้าร้าน · รายการขายหน้าร้าน (ชื่อผู้ขาย วันเวลา) · สรุปคลัง · รับเข้า · ปรับยอด · ประวัติเข้า-ออก ยอดรวมเป็นสูตร แก้เลขแล้วคำนวณใหม่</p>
          {message && <p role="status">{message}</p>}
        </div>
        <div className="mr-card" aria-label="Master Stock ส่งสำนักงานบัญชี">
          <h3>Master Stock (ส่งสำนักงานบัญชี)</h3>
          <div className="mr-month" role="group" aria-label="ช่วงวันที่ Master Stock">
            <input type="date" aria-label="ตั้งแต่วันที่" value={msFrom} onChange={e => setMs(m => ({...m, from: e.target.value}))}/>
            <span>ถึง</span>
            <input type="date" aria-label="ถึงวันที่" value={msTo} onChange={e => setMs(m => ({...m, to: e.target.value}))}/>
          </div>
          <button type="button" className="inv-primary mr-download" disabled={ms.busy} onClick={downloadMasterStock}><Download size={18}/> {ms.busy ? 'กำลังสร้างไฟล์…' : 'ดาวน์โหลด Master Stock'}</button>
          <p className="inv-muted">ยอดยก ซื้อเข้า ใช้จริงแยกตามหมวด และ Universal (โอนหน้าร้าน) มาจากแอปตามช่วงวันที่ที่เลือก ช่อง ใช้คำนวณ และ ตรวจนับจริง กรอกในไฟล์ แล้ว ควรเหลือ/Diff คำนวณให้</p>
          {ms.message && <p role="status">{ms.message}</p>}
        </div>
      </div>
    </div>
    <StockReportCard api={api} revision={revision} month={{from, to}}/>
  </section>;
}
