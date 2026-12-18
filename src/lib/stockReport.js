// Main-warehouse report for a date range: summary per material, receipts, count adjustments and
// the full in/out history. Read-only. Dates are the moment an entry was recorded in the app.
import {MOVEMENT_LABELS, balanceMismatches, localDay, materialActivity, validatePeriod} from './inventoryReports.js';
import {bangkokTime} from './monthlyReport.js';

const PAGE = 2000;
const round = v => Math.round(v * 1e6) / 1e6 + 0;   // + 0 turns -0 into 0
const num = v => round(Number(v ?? 0));
const nextDay = day => new Date(Date.parse(`${day}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);

export async function loadStockBalances(api, from, to) {
  validatePeriod(from, to);
  const result = await api.balance_report({date_from: from, date_to: to, timezone: 'Asia/Bangkok'});
  if (!Array.isArray(result?.materials)) throw new Error('ข้อมูลยอดคงเหลือไม่สมบูรณ์');
  return result.materials;
}
// Only the chosen days are read, so the time does not grow with the age of the app.
export async function loadStockMovements(api, from, to) {
  validatePeriod(from, to);
  const range = {from: `${from}T00:00:00+07:00`, to: `${nextDay(to)}T00:00:00+07:00`};
  const rows = [];
  let after = 0, cutoff;
  for (let page = 0; page < 500; page++) {
    const r = await api.list_movements({...range, after_sequence: after, ...(cutoff === undefined ? {} : {cutoff_sequence: cutoff}), limit: PAGE});
    if (!Array.isArray(r?.rows) || !Number.isSafeInteger(r.cutoff_sequence) || (cutoff !== undefined && r.cutoff_sequence !== cutoff)) throw new Error('ข้อมูลประวัติไม่สมบูรณ์ กรุณาโหลดใหม่');
    cutoff = r.cutoff_sequence;
    for (const m of r.rows) {
      if (!Number.isSafeInteger(m.sequence_no) || m.sequence_no <= after) throw new Error('ลำดับประวัติไม่ถูกต้อง กรุณาโหลดใหม่');
      after = m.sequence_no; rows.push(m);
    }
    if (r.rows.length < PAGE) return rows;
  }
  throw new Error('ประวัติมากเกินขอบเขต กรุณาเลือกช่วงวันที่สั้นลง');
}

export function stockSummary(balances) {
  return balances.map(b => ({
    id: b.id, name: b.name, unit: b.unit,
    // Extra opening entries belong to the starting balance.
    opening: b.opening == null ? null : round(num(b.opening) + num(b.opening_additions)),
    purchase: num(b.purchase), issue: num(b.issue), returned: num(b.returned),
    transfer: round(num(b.store_transfer) - num(b.store_return)), sale: round(num(b.store_sale) - num(b.store_sale_return)),
    adjustIn: num(b.adjustment_in), adjustOut: num(b.adjustment_out),
    closing: b.closing == null ? null : num(b.closing),
  }));
}
function referenceOf(m) {
  const orders = [...new Set((m.allocations || []).map(a => a.order_ref).filter(Boolean))];
  if (orders.length) return orders.join(', ');
  // Internal storefront markers (store:transfer, store_sale:<id>) say nothing the type column does not.
  return /^store(_sale)?:/.test(m.reference || '') ? '' : m.reference || '';
}
export function stockHistory(movements, people = new Map()) {
  return movements.map(m => ({
    id: m.id, reason: m.reason, date: localDay(m.occurred_at), time: bangkokTime(m.occurred_at),
    material: m.material_name, unit: m.unit || '', type: MOVEMENT_LABELS[m.reason] || m.reason,
    delta: num(m.delta), before: num(m.qty_before), after: num(m.qty_after),
    reference: referenceOf(m), note: m.note || '', person: people.get(m.actor_id) || '',
    supplier: m.receipt_document?.supplier_source || '', po: m.receipt_document?.po_number || '',
    invoice: m.receipt_document?.invoice_number || '', documentDate: m.receipt_document?.document_date || '',
  }));
}
export const isReceipt = r => r.reason === 'purchase';
export const isAdjustment = r => r.reason === 'stocktake_adjustment_in' || r.reason === 'stocktake_adjustment_out';

// Names come from the request list (latest name used by that account); admin only.
export function peopleFrom(requests) {
  const people = new Map();
  for (const r of requests || []) if (r.created_by && r.staff_name) people.set(r.created_by, r.staff_name);
  return people;
}

// For the workbook: the totals must equal the sum of the history rows, otherwise nothing is exported.
// An entry recorded between the two reads is the normal cause, so it reads once more first.
export async function loadStockReport(api, from, to, {people, order = []} = {}) {
  for (let attempt = 0; ; attempt++) {
    const balances = await loadStockBalances(api, from, to);
    const movements = await loadStockMovements(api, from, to);
    const errors = balanceMismatches(balances, materialActivity(movements, from, to));
    if (errors.length) {
      if (attempt === 0) continue;
      throw new Error(`ยอดสรุปกับประวัติคลังไม่ตรงกัน จึงยังไม่สร้างไฟล์: ${errors.slice(0, 3).join(', ')}`);
    }
    const place = new Map(order.map((m, i) => [m.id, i]));
    const summary = stockSummary(balances).sort((a, b) => (place.get(a.id) ?? Infinity) - (place.get(b.id) ?? Infinity) || a.name.localeCompare(b.name));
    const history = stockHistory(movements, people);
    return {from, to, summary, history, receipts: history.filter(isReceipt), adjustments: history.filter(isAdjustment),
      closingById: new Map(summary.map(m => [m.id, m.closing]))};
  }
}
