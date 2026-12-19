import React, {useState} from 'react';
import {AlertTriangle} from 'lucide-react';
import {useRefreshRead} from '../hooks/useRefreshRead.js';
import {managementCatalog} from '../lib/inventoryModelCatalog.js';
import {loadStorefrontQuantities, stockAlert, stockSummary} from '../lib/lowStock.js';

const FIRST = 12;
const atStorefront = (s, unit) => s && [s.loose > 0 && `อะไหล่ ${s.loose} ${unit}`, s.inSets > 0 && `ในชุดพร้อมขาย ${s.inSets} ${unit}`].filter(Boolean).join(' · ');

// Top of the warehouse page: what is out (red) or low (yellow), always open.
export function LowStockBanner({api, revision, materials, canReceive, actionBusy, onReceive}) {
  const [all, setAll] = useState(false);
  // Loaded after the list is already on screen, so a slow or failed read never hides the alert.
  const [front, setFront] = useState({data: null, failed: false});
  useRefreshRead(() => loadStorefrontQuantities(api, managementCatalog.loadBom), data => setFront({data, failed: false}), () => setFront({data: null, failed: true}), [api, revision]);
  const summary = stockSummary(materials);
  const rows = summary.affected.map(m => ({m, alert: stockAlert(m)})).sort((a, b) => (a.alert.status === 'out' ? 0 : 1) - (b.alert.status === 'out' ? 0 : 1));
  const note = summary.unconfigured > 0 && <p className="inv-muted">ยังไม่ตั้งค่าจุดเตือน {summary.unconfigured} รายการ</p>;
  if (!rows.length) return <><p className="plan-ok">✓ ไม่มีวัตถุดิบใกล้หมด</p>{note}</>;
  return <section className="low-top" aria-label="ของหมดและใกล้หมด">
    <h2><AlertTriangle size={18}/> ต้องเติม: หมด {summary.out} · ใกล้หมด {summary.low} รายการ</h2>
    <ul>{(all ? rows : rows.slice(0, FIRST)).map(({m, alert}) => <li key={m.id} className={alert.status}>
      <div><strong>{m.name}</strong><p>เหลือ <b>{m.qty}</b> {m.unit} · จุดเตือน {alert.threshold ?? 'ยังไม่ตั้งค่า'}</p>{atStorefront(front.data?.get(m.id), m.unit) && <p className="low-front">หน้าบ้านมี {atStorefront(front.data.get(m.id), m.unit)}</p>}</div>
      <span className={`store-level ${alert.status}`}>{alert.status === 'out' ? 'หมด' : 'ใกล้หมด'}</span>
      {canReceive && <button type="button" disabled={actionBusy} onClick={() => onReceive(m)}>รับเข้า</button>}
    </li>)}</ul>
    {rows.length > FIRST && <button type="button" onClick={() => setAll(!all)}>{all ? 'ย่อ' : `ดูทั้งหมด ${rows.length} รายการ`}</button>}
    {front.failed && <p className="inv-muted">โหลดยอดหน้าบ้านไม่สำเร็จ</p>}
    {note}
  </section>;
}
