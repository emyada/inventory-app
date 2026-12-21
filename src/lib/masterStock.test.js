import test from 'node:test';
import assert from 'node:assert/strict';
import {buildMasterStock, loadMasterStockData} from './masterStock.js';
import {buildMasterStockWorkbook} from './monthlyWorkbook.js';

const bal = (id, name, o = {}) => ({id, name, unit: 'pcs', is_active: true, opening: 100, opening_additions: 0, purchase: 0, issue: 0, returned: 0,
  store_transfer: 0, store_return: 0, store_sale: 0, store_sale_return: 0, adjustment_in: 0, adjustment_out: 0, closing: 100, ...o});
const use = (material_id, category, allocated_delta, seq = 1) => ({sequence_no: seq, material_id, category, allocated_delta, reason: 'production_issue'});

test('splits usage by category, nets returns, repairs and unallocated go to Fix', () => {
  const rows = buildMasterStock({
    balances: [bal('m1', 'A', {issue: 90, returned: 10, purchase: 20, store_transfer: 15, closing: 25}), bal('m2', 'B', {issue: 5, closing: 95})],
    usage: [use('m1', 'CIEM', '-40'), use('m1', 'Tactical', '-20', 2), use('m1', 'Sleepplug', '-30', 3), use('m1', 'CIEM', '10', 4),
      use('m2', 'ซ่อมและอื่นๆ', '-3', 5)],
  });
  const a = rows.find(r => r.name === 'A'), b = rows.find(r => r.name === 'B');
  assert.deepEqual([a.opening, a.purchase, a.ciem, a.tactical, a.slp, a.universal, a.fix], [100, 20, 30, 20, 30, 15, 0]);
  assert.equal(a.systemCount, 25);
  assert.equal(b.fix, 5); assert.equal(b.unallocated, 2);
});

test('universal is transfer minus return plus main-stock sales; missing baseline leaves opening empty', () => {
  const [r] = buildMasterStock({balances: [bal('m', 'C', {store_transfer: 50, store_return: 8, store_sale: 3, store_sale_return: 1, opening: null, closing: null})], usage: []});
  assert.equal(r.universal, 44); assert.equal(r.noOpening, true); assert.equal(r.systemCount, null);
});

test('loader pins the cutoff and follows pages until has_more is false', async () => {
  const calls = [];
  const api = {
    balance_report: async () => ({materials: []}),
    purchase_category_usage_report: async a => { calls.push(a); return a.after_sequence === 0
      ? {rows: [use('m', 'CIEM', '-1', 3)], cutoff_sequence: 9, next_sequence: 3, has_more: true}
      : {rows: [use('m', 'CIEM', '-2', 7)], cutoff_sequence: 9, next_sequence: 7, has_more: false}; },
  };
  const data = await loadMasterStockData(api, '2026-11-01', '2026-11-30');
  assert.equal(data.usage.length, 2); assert.equal(calls[1].cutoff_sequence, 9); assert.equal(calls[1].after_sequence, 3);
  await assert.rejects(() => loadMasterStockData({...api, purchase_category_usage_report: async () => ({rows: [], cutoff_sequence: 1, next_sequence: 0, has_more: true})}, 'a', 'b'));
});

test('workbook has the Diff formulas and blue input columns', () => {
  const rows = buildMasterStock({balances: [bal('m', 'D', {issue: 4, closing: 96})], usage: [use('m', 'CIEM', '-4')]});
  const f = buildMasterStockWorkbook(rows, {from: '2026-11-01', to: '2026-11-30'});
  assert.equal(f.filename, 'master_stock_2026-11-01_2026-11-30.xlsx'); assert.ok(f.body.length > 500);
  const text = Buffer.from(f.body).toString('latin1');
  assert.ok(text.includes('IF(L2=&quot;&quot;,&quot;&quot;,C2+D2-L2)') && text.includes('IF(O2=&quot;&quot;,&quot;&quot;,IF(N2=&quot;&quot;,M2,N2)-O2)') && text.includes('SUM(E2:J2)'));
});

test('rows follow the accounting sheet order, unknown materials go last by name', () => {
  const rows = buildMasterStock({balances: [bal('z', 'Zzz new'), bal('a', 'Dreve Silicone 16 shore_50 ml'), bal('y', 'Aaa new'), bal('b', 'Egger Lacquer_100ml'), bal('c', 'Yellow Damper_pcs')], usage: []});
  assert.deepEqual(rows.map(r => r.name), ['Egger Lacquer_100ml', 'Yellow Damper_pcs', 'Dreve Silicone 16 shore_50 ml', 'Aaa new', 'Zzz new']);
});

import {storefrontPieces} from './storeSets.js';
test('master stock: storefront columns after Diff; Diff stays main-store only', () => {
  const front = storefrontPieces([{item_kind: 'material', item_id: 'a', closing: '25'}, {item_kind: 'model', item_id: 'm', closing: '38'}],
    new Map([['m', [{material_id: 'a', qty: 1}, {material_id: 'b', qty: 2}]]]));
  assert.deepEqual([...front], [['a', {loose: 25, inSets: 38}], ['b', {loose: 0, inSets: 76}]]);
  const rows = buildMasterStock({balances: [{id: 'a', name: 'A', unit: 'pcs', opening: 100, closing: 100}, {id: 'b', name: 'B', unit: 'pcs', is_active: false, opening: 0, closing: 0}], usage: []}, front);
  assert.equal(rows.length, 2);   // B is switched off but still sits inside sets
  const f = buildMasterStockWorkbook(rows, {from: '2026-12-01', to: '2026-12-31', front});
  const sheet = new TextDecoder().decode(f.body);
  assert.match(sheet, /รวมทั้งบริษัท/);
  assert.match(sheet, /<f>IF\(N2=&quot;&quot;,M2,N2\)\+Q2<\/f><v>163<\/v>/);   // 100 + 25 + 38
  assert.doesNotMatch(new TextDecoder().decode(buildMasterStockWorkbook(rows, {from: '2026-12-01', to: '2026-12-31'}).body), /รวมทั้งบริษัท/);
});
