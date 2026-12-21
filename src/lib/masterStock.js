// Master Stock (month-end summary sent to the accounting office). Pure helpers: no React, no DOM.
// Everything comes from two existing read-only reports, so no database change is needed:
//   balance_report                  -> opening / purchase / store transfer / count adjustments / closing per material
//   purchase_category_usage_report  -> usage per product category per material (net of cancellation returns)
import {REPAIR_CATEGORY} from './monthlyReport.js';

export const MASTER_CATEGORIES = ['CIEM', 'Tactical', 'Lifestyle', 'Sleepplug'];
// Row order of the accounting office's own sheet (left block top to bottom, then the right block).
// A material not listed here (new or renamed) goes after these, by name.
export const MASTER_STOCK_ORDER = [
  "Egger Lacquer_100ml",
  "Knowles ED-26805_pcs",
  "Knowles ED-29689_pcs",
  "Knowles CI-22955_pcs",
  "Knowles SWFK-31736_pcs",
  "Knowles RAB-32063_pcs(Racing)",
  "Knowles RAB-32257_pcs",
  "HODVTEC 31618_pcs",
  "Ambient -17 db เทาอ่อน",
  "Ambient -23 db เทาเข้ม",
  "Estron wire_blue_cm",
  "Estron wire_red_cm",
  "Dreve 3.0*2.0_Tube_cm",
  "Dreve 2.5*1.5_Tube_cm",
  "Dreve 2.0*1.0_Tube_cm",
  "Red Damper_pcs",
  "White Damper_pcs",
  "Brown Damper_pcs",
  "Green Damper_pcs",
  "Grey Damper_pcs",
  "Orange Damper_pcs",
  "2.2 uF_Capacitor_pcs",
  "0.47 uF_Capacitor_pcs",
  "10 Ohm_Resistor_pcs",
  "1 uF_Capacitor_pcs",
  "100 uF_Capacitor_pcs",
  "H type_2 Pin Socket_pcs",
  "2Pin Cable_Black_50\"_pcs",
  "Pelican Case_pcs",
  "กล่องจั่วปัง หูฟัง กล่องขาว",
  "IEM Cleaning Tool_pcs",
  "EVA Foam กล่องจั่วปัง โฟมกล่องขาว",
  "EVA Foam ใส่กล่องหูฟัง โฟมใส่กันชื้น",
  "SLPP Cable_pcs",
  "Bluetooth receiver_pcs",
  "Magnetic mount_set",
  "64 Case_pcs กล่องดำ",
  "EVA Foam SLPP",
  "2Pin Cable_White_50\"_pcs",
  "Type C Cable_pcs",
  "Yellow Damper_pcs",
  "กล่องใสarc 3.0 Sleepplug_pcs",
  "กล่องกระดาษ 3.0 Sleepplug_pcs",
  "DIM 12 Orange Filter_pcs",
  "D2SIM 12 Orange Filter_pcs",
  "DM20 Filter_pcs",
  "DI25 Filter_pcs",
  "DI20 Filter_pcs",
  "DR5 Filter_pcs",
  "Full Block Filter_pcs",
  "Pressor with tag Black",
  "Neck cord for Eartip",
  "กล่องใส Sleepplug_pcs",
  "KZ Case_pcs",
  "EVA Foam KZ",
  "ถุงผ้า spunbond",
  "Eartip S Smoke Grey_pcs",
  "Eartip M Smoke Grey_pcs",
  "Eartip L Smoke Grey_pcs",
  "Eartip XL Smoke Grey_pcs",
  "IPXU Package Print_pcs",
  "MusicU Package Print_pcs",
  "SwimU Package Print_pcs",
  "FactoryU Package Print_pcs",
  "DentistU Package Print_pcs",
  "Clamshell Small 75*155_pcs",
  "IPXU Cannister_pcs",
  "Nicefit Resin(Egger Version)_Clear_600 g",
  "Dreve Shell Resin_Clear_500 g",
  "Nice Fit Resin_Clear_500 g",
  "Anycubic Resin_Clear_1000 g",
  "eSun Hard Tough 1000 g",
  "G217_1000 g",
  "Pink Silicone 25 shore_50 ml",
  "Clear Silicone 60 Shore_50 ml",
  "Dreve Silicone 40 shore_50 ml",
  "Dreve White 60 Shore_50 ml",
  "Dreve Blue 60 Shore_50 ml",
  "Dreve Red 60 Shore_50 ml",
  "Dreve Black 60 Shore_50 ml",
  "Silicone Injection Tube_pcs",
  "Silicone Injection Tube New_pcs",
  "Silicone Lacquer-Opaco_100ml",
  "Dreve Silicone 16 shore_50 ml",
];
const num = v => (v === null || v === undefined || v === '' ? 0 : Number(v));
const round = v => Math.round(v * 1e6) / 1e6;

// Pages of the category usage report, pinned to the first page's cutoff so a movement made while
// downloading cannot appear on one page and not on another.
export async function loadMasterStockData(api, from, to) {
  const balance = await api.balance_report({date_from: from, date_to: to, timezone: 'Asia/Bangkok'});
  if (!Array.isArray(balance?.materials)) throw new Error('ข้อมูลยอดคงเหลือไม่สมบูรณ์');
  const usage = [];
  let after = 0, cutoff;
  for (let page = 0; page < 1000; page++) {
    const r = await api.purchase_category_usage_report({date_from: from, date_to: to, after_sequence: after, ...(cutoff === undefined ? {} : {cutoff_sequence: cutoff}), limit: 500});
    if (!Array.isArray(r?.rows) || !Number.isSafeInteger(r.cutoff_sequence) || typeof r.has_more !== 'boolean' || !Number.isSafeInteger(r.next_sequence)) throw new Error('ข้อมูลการใช้ตามหมวดไม่สมบูรณ์');
    if (cutoff !== undefined && r.cutoff_sequence !== cutoff) throw new Error('ข้อมูลเปลี่ยนระหว่างโหลด กรุณาลองใหม่');
    cutoff = r.cutoff_sequence;
    usage.push(...r.rows);
    if (!r.has_more) return {balances: balance.materials, usage};
    if (r.next_sequence <= after) throw new Error('ข้อมูลการใช้ตามหมวดไม่สมบูรณ์');
    after = r.next_sequence;
  }
  throw new Error('ข้อมูลมากเกินขอบเขต หยุดโดยไม่ส่งออกบางส่วน');
}

// One row per material. Universal = what left the main store for the storefront (transfer, minus
// returns, plus sales cut from main stock). Anything drawn from stock but not allocated to a product
// category goes to Fix & อื่นๆ so the row still adds up to the system balance.
export function buildMasterStock({balances, usage}, front = null) {
  const byMat = new Map();
  for (const u of usage) {
    const cur = byMat.get(u.material_id) || {};
    const key = MASTER_CATEGORIES.includes(u.category) ? u.category : REPAIR_CATEGORY;
    cur[key] = round((cur[key] || 0) - num(u.allocated_delta));
    byMat.set(u.material_id, cur);
  }
  const rows = [];
  for (const b of balances) {
    const cat = byMat.get(b.id) || {};
    const known = MASTER_CATEGORIES.reduce((a, k) => a + (cat[k] || 0), 0) + (cat[REPAIR_CATEGORY] || 0);
    const production = num(b.issue) - num(b.returned);
    const unallocated = round(production - known);
    const fix = round((cat[REPAIR_CATEGORY] || 0) + unallocated);
    const universal = round(num(b.store_transfer) - num(b.store_return) + num(b.store_sale) - num(b.store_sale_return));
    const row = {
      id: b.id, name: b.name, unit: b.unit, active: b.is_active !== false,
      noOpening: b.opening === null || b.opening === undefined,
      opening: round(num(b.opening) + num(b.opening_additions)),
      purchase: round(num(b.purchase)),
      ciem: cat.CIEM || 0, tactical: cat.Tactical || 0, lifestyle: cat.Lifestyle || 0, slp: cat.Sleepplug || 0,
      universal, fix, unallocated,
      systemCount: b.closing === null || b.closing === undefined ? null : round(num(b.closing)),
    };
    const moved = row.purchase || row.ciem || row.tactical || row.lifestyle || row.slp || row.universal || row.fix || num(b.adjustment_in) || num(b.adjustment_out);
    if (row.active || row.opening || moved || row.systemCount || front?.get(b.id)) rows.push(row);
  }
  const place = r => { const i = MASTER_STOCK_ORDER.indexOf(r.name); return i < 0 ? Infinity : i; };
  return rows.sort((a, b) => place(a) - place(b) || a.name.localeCompare(b.name, 'th'));
}
