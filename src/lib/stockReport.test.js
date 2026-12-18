import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadStockMovements, loadStockReport, peopleFrom, stockHistory} from './stockReport.js';
import {buildMonthlyReport} from './monthlyReport.js';
import {buildMonthlyWorkbook} from './monthlyWorkbook.js';

const mv = (n, reason, delta, before, extra = {}) => ({id: 'v' + n, sequence_no: n, material_id: 'a', material_name: 'DM20', unit: 'pcs', reason, delta, qty_before: before, qty_after: before + delta, occurred_at: '2026-12-04T05:00:00Z', actor_id: 'u', allocations: [], ...extra});
const moves = [
  mv(1, 'purchase', 150, 78, {note: 'เติม', reference: 'RCV-1', receipt_document: {supplier_source: 'ร้าน A', po_number: 'P1', invoice_number: 'I1', document_date: '2026-12-02'}}),
  mv(2, 'production_issue', -4, 228, {allocations: [{order_ref: 'Z1', delta: -2}, {order_ref: 'Z2', delta: -2}]}),
  mv(3, 'store_transfer', -138, 224, {reference: 'store:transfer'}),
  mv(4, 'stocktake_adjustment_in', 12, 86, {note: 'ปรับตามนับ'}),
];
const balance = {id: 'a', name: 'DM20', unit: 'pcs', coverage: 'complete', opening: 78, opening_additions: 0, purchase: 150, issue: 4, returned: 0, adjustment_in: 12, adjustment_out: 0, store_transfer: 138, store_return: 0, store_sale: 0, store_sale_return: 0, movement_count: 4, closing: 98};
const api = (over = {}) => ({balance_report: async () => ({materials: [balance]}), list_movements: async () => ({cutoff_sequence: 4, rows: moves}), ...over});

test('reads only the chosen Bangkok days and keeps one cutoff across pages', async () => {
  const calls = [];
  const first = Array.from({length: 2000}, (_, i) => ({id: i, sequence_no: i + 1}));
  const rows = await loadStockMovements({list_movements: async a => { calls.push(a); return {cutoff_sequence: 2001, rows: calls.length === 1 ? first : [{id: 'z', sequence_no: 2001}]}; }}, '2026-12-01', '2026-12-31');
  assert.equal(rows.length, 2001);
  assert.deepEqual([calls[0].from, calls[0].to], ['2026-12-01T00:00:00+07:00', '2027-01-01T00:00:00+07:00']);
  assert.deepEqual([calls[1].after_sequence, calls[1].cutoff_sequence], [2000, 2001]);
  await assert.rejects(loadStockMovements({}, '2026-12-31', '2026-12-01'));
});
test('history names the orders, the recorder and hides internal storefront markers', () => {
  const h = stockHistory(moves, peopleFrom([{created_by: 'u', staff_name: 'Mie'}]));
  assert.deepEqual(h.map(r => r.reference), ['RCV-1', 'Z1, Z2', '', '']);
  assert.equal(h[0].person, 'Mie'); assert.equal(h[0].time, '12:00'); assert.equal(h[0].documentDate, '2026-12-02');
});
test('workbook gets the four warehouse sheets; stock-count sheet uses the closing balance of the period', async () => {
  const s = await loadStockReport(api(), '2026-12-01', '2026-12-10');
  assert.equal(s.receipts.length, 1); assert.equal(s.adjustments.length, 1); assert.equal(s.history.length, 4);
  const wb = buildMonthlyWorkbook(buildMonthlyReport([], '2026-12-01', '2026-12-10'), {stock: [{id: 'a', name: 'DM20', unit: 'pcs', qty: 5}, {id: 'new', name: 'Later', unit: 'g', qty: 9}], stockReport: s});
  assert.deepEqual(wb.sheetNames.slice(-5), ['ลำดับนับสต็อก', 'สรุปคลัง', 'รับเข้า', 'ปรับยอด', 'ประวัติเข้า-ออก']);
  assert.equal(wb.filename, 'stock_report_2026-12-01_2026-12-10.xlsx');
  const text = new TextDecoder().decode(wb.body);
  assert.ok(text.includes('C2+D2-E2+F2-G2-H2+I2-J2</f><v>98</v>'));
  assert.ok(text.includes('<c r="C2" s="2"><v>98</v></c>'));   // not today's 5
  assert.equal(buildMonthlyWorkbook(buildMonthlyReport([], '2026-12-01', '2026-12-31')).filename, 'stock_report_2026-12.xlsx');
});
test('an entry made between the two reads is read again; a lasting difference blocks the file', async () => {
  let n = 0;
  const late = api({balance_report: async () => ({materials: [++n === 1 ? {...balance, purchase: 0, movement_count: 3, closing: -52} : balance]})});
  assert.equal((await loadStockReport(late, '2026-12-01', '2026-12-10')).history.length, 4);
  await assert.rejects(loadStockReport(api({balance_report: async () => ({materials: [{...balance, purchase: 1}]})}), '2026-12-01', '2026-12-10'), /ไม่ตรงกัน/);
});
test('the old report is no longer mounted, so it no longer loads in the background', () => {
  assert.doesNotMatch(readFileSync('src/views/InventoryV2.jsx', 'utf8'), /<InventoryReports/);
  assert.match(readFileSync('src/components/MonthlyReport.jsx', 'utf8'), /<StockReportCard/);
});
