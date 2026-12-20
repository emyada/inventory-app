import test from 'node:test';
import assert from 'node:assert/strict';
import {buildMonthlyReport, monthRange, shiftMonth, monthLabel, lowMaterials} from './monthlyReport.js';
import {buildMonthlyWorkbook, combinedSheets, workbookFiles, logSheet} from './monthlyWorkbook.js';

const line = (material_name, qty, unit = 'pcs') => ({material_name, qty: String(qty), unit, line_id: material_name});
const req = (id, category, model_name, order_ref, staff_name, created_at, lines, extra = {}) =>
  ({id, category, model_name, order_ref, staff_name, created_at, workflow_state: 'completed', bom_snapshot: lines, note: '', ...extra});
const rows = [
  req('1', 'CIEM', 'OCL-Driver', 'N868', 'Te', '2026-09-07T01:00:00Z', [line('G217_1000 g', 20, 'g')]),
  req('2', 'CIEM', 'OCL-Driver', 'N869', 'Te', '2026-09-30T16:59:00Z', [line('G217_1000 g', 20, 'g')]),   // 23:59 Bangkok on the 30th: inside
  req('3', 'CIEM', 'OCL-Driver', 'N870', 'Te', '2026-09-30T17:01:00Z', [line('G217_1000 g', 20, 'g')]),   // 00:01 Oct 1 Bangkok: outside
  req('4', 'Sleepplug', 'Sleepplug', 'Z1', 'Mo', '2026-09-09T05:00:00Z', [line('Pink Silicone', 4, 'ml')], {workflow_state: 'cancelled'}),
  req('5', 'Sleepplug', 'Sleepplug', 'Z2', 'Mo', '2026-09-09T05:00:00Z', [line('Pink Silicone', 4, 'ml')], {workflow_state: 'production_not_completed'}),
  req('6', 'Sleepplug', 'Sleepplug', 'Z3', 'Mo', '2026-09-10T05:00:00Z', [line('Pink Silicone', 4, 'ml')], {workflow_state: 'pending'}),
  req('7', 'ซ่อมและอื่นๆ', 'อื่นๆ', '', 'mie', '2026-09-11T03:00:00Z', [line('IEM Cleaning Tool_pcs', 1)], {note: 'ลูกค้า walk in'}),
];

test('month helpers', () => {
  assert.deepEqual(monthRange(2026, 2), {from: '2026-02-01', to: '2026-02-28'});
  assert.deepEqual(shiftMonth({year: 2026, month: 1}, -1), {year: 2025, month: 12});
  assert.deepEqual(shiftMonth({year: 2026, month: 12}, 1), {year: 2027, month: 1});
  assert.equal(monthLabel({year: 2026, month: 9}), 'กันยายน 2026');
});

test('counts one pair per request; Bangkok month edges; cancelled and not-completed excluded; repairs separate', () => {
  const r = buildMonthlyReport(rows, '2026-09-01', '2026-09-30');
  assert.equal(r.totalPairs, 3);           // requests 1, 2, 6
  assert.equal(r.repairCount, 1);
  const ciem = r.categories.find(c => c.name === 'CIEM');
  assert.equal(ciem.pairs, 2);
  assert.deepEqual(ciem.materials, [{material: 'G217_1000 g', unit: 'g', qty: 40}]);
  assert.equal(r.categories.find(c => c.name === 'Sleepplug').pairs, 1);
  assert.equal(r.production[0].worker, 'Te');
  assert.equal(r.repairs[0].reason, 'ลูกค้า walk in');
  assert.deepEqual(r.repairs[0].lines, [{material: 'IEM Cleaning Tool_pcs', qty: 1, unit: 'pcs'}]);
  assert.deepEqual(r.repairMaterials, [{material: 'IEM Cleaning Tool_pcs', unit: 'pcs', qty: 1}]);
});

test('workbook has every sheet, whole-column SUMIF formulas and cached values', () => {
  const r = buildMonthlyReport(rows, '2026-09-01', '2026-09-30');
  const out = buildMonthlyWorkbook(r, {stock: [{name: 'G217_1000 g', unit: 'g', qty: '500'}], storeItems: [{name: 'Music', item_kind: 'model', unit: 'ชุด', opening: '0', transfer_in: '20', sold: '3'}]});
  assert.deepEqual(out.sheetNames, ['สรุปการผลิต', 'วัตถุดิบรวม', 'CIEM', 'Tactical', 'Lifestyle', 'Sleepplug', 'ซ่อมและอื่นๆ', 'ไม่เสร็จ-ยกไปเดือนหน้า', 'ดิบ-การผลิต', 'ดิบ-วัตถุดิบ', 'ลำดับนับสต็อก', 'หน้าร้าน']);
  assert.equal(out.filename, 'stock_report_2026-09.xlsx');
  const sheets = workbookFiles([{name: 'A', widths: [8], rows: [[{f: "SUMIF($B:$B,A2,$C:$C)", v: 5, s: 2}, {t: '=1+1', s: 0}]]}]);
  const xml = sheets.find(f => f.name === 'xl/worksheets/sheet1.xml').content;
  assert.match(xml, /<f>SUMIF\(\$B:\$B,A2,\$C:\$C\)<\/f><v>5<\/v>/);
  assert.match(xml, /t="inlineStr"[^>]*><is><t[^>]*>=1\+1</);   // text that looks like a formula stays text
  assert.throws(() => workbookFiles([{name: 'bad:name', widths: [], rows: []}]), /ชื่อชีต/);
});

test('low materials use the combined (main + store) total', () => {
  assert.deepEqual(lowMaterials({materials: [{name: 'A', unit: 'g', total_qty: '5', low_stock_threshold: '10'}, {name: 'B', unit: 'g', total_qty: '50', low_stock_threshold: '10'}]}),
    [{name: 'A', unit: 'g', total: 5, threshold: 10}]);
});

import {unfinishedJobs, continuationOrder} from './unfinished.js';
test('unfinished jobs: derived continuation, loss, kept out of production and material usage', () => {
  const closed = {id: 'u1', category: 'CIEM', model_id: 'm1', model_name: 'OCL-Driver', order_ref: 'Z12261', staff_name: 'Golf', created_at: '2026-11-29T10:00:00Z',
    cancelled_at: '2026-11-30T09:00:00Z', closure_kind: 'production_not_completed', workflow_state: 'production_not_completed',
    bom_snapshot: [line('l1', 2), {material_name: 'G217', qty: '24', unit: 'g', line_id: 'l2'}],
    return_summary: [{line_id: 'l1', returned_qty: '2', consumed_qty: '0'}, {line_id: 'l2', returned_qty: '0', consumed_qty: '24'}]};
  const again = {id: 'n1', category: 'CIEM', model_id: 'm1', model_name: 'OCL-Driver', order_ref: 'ZG12261', staff_name: 'Golf', created_at: '2026-12-02T03:00:00Z', workflow_state: 'pending', bom_snapshot: [line('l1', 2)]};
  const waiting = {id: 'w1', category: 'CIEM', model_id: 'm1', model_name: 'OCL-Driver', order_ref: 'Z999', staff_name: 'Te', created_at: '2026-11-30T03:00:00Z', workflow_state: 'pending', bom_snapshot: []};
  const nov = buildMonthlyReport([closed, again, waiting], '2026-11-01', '2026-11-30');
  assert.equal(nov.totalPairs, 1); // only the waiting one; the unfinished job is not production
  assert.equal(nov.materials.length, 0);
  assert.equal(nov.unfinished.length, 1);
  assert.equal(nov.unfinished[0].continued.date, '2026-12-02');
  assert.deepEqual(nov.unfinishedLoss, [{material: 'G217', unit: 'g', qty: 24}]);
  assert.equal(nov.waitingPick, 1);
  assert.equal(unfinishedJobs([closed])[0].continued, null);
  assert.equal(continuationOrder('Z12261'), '12261'); assert.equal(continuationOrder('UV-abc'), 'UV-abc');
  const wb = buildMonthlyWorkbook(nov);
  assert.ok(wb.sheetNames.includes('ไม่เสร็จ-ยกไปเดือนหน้า'));
  const dec = buildMonthlyReport([closed, again, waiting], '2026-12-01', '2026-12-31');
  assert.equal(dec.unfinished.length, 0); assert.equal(dec.totalPairs, 1);
});

test('workbook adds a per-line store sales sheet (seller, time, source) when sales exist', () => {
  const r = buildMonthlyReport(rows, '2026-09-01', '2026-09-30');
  const sales = [{sale_id: 's1', created_at: '2026-09-10T03:00:00Z', seller_name: 'Mint', tag: 'SH1001', status: 'active', pending: false, lines: [{name: 'Music universal', item_kind: 'model', qty: 1, unit: 'ชุด', source: 'store'}, {name: 'Filter box', item_kind: 'material', qty: 2, unit: 'pcs', source: 'main'}]},
    {sale_id: 's2', created_at: '2026-09-11T03:00:00Z', seller_name: 'Mint', tag: null, status: 'cancelled', pending: true, lines: [{name: 'Filter box', item_kind: 'material', qty: 5, unit: 'pcs', source: 'main'}]}];
  assert.ok(buildMonthlyWorkbook(r, {storeSales: sales}).sheetNames.includes('รายการขายหน้าร้าน'));
  assert.ok(!buildMonthlyWorkbook(r, {storeSales: []}).sheetNames.includes('รายการขายหน้าร้าน'));
});

test('product sheets list "รหัสที่ขอเบิก | รุ่น"; CIEM groups the same order number together (Driver prefix vs Package)', () => {
  const p = (order, model) => ({order, model});
  const pairsRows = [p('CL912', 'MRA-Driver'), p('906', 'Package-CIEM'), p('912', 'Package-CIEM'), p('NA906', 'MRA-Driver'), p('823', 'Package-CIEM'), p('Demoแอ๊ด', 'OCL-Driver')];
  const codeCols = (sheet) => sheet.rows.slice(1).map(r => [r[16]?.t ?? r[16], r[17]?.t ?? r[17]]).filter(c => c[0]);
  const head = logSheet('CIEM', [], {pairsRows, groupByNumber: true}).rows[0];
  assert.deepEqual(head.slice(-3).map(c => c.t ?? c), ['รหัสที่ขอเบิก', 'รุ่น', 'ตรวจคู่ Driver/Package']);
  assert.deepEqual(logSheet('Tactical', [], {pairsRows: [p('PN1559', 'DNT')]}).rows[0].slice(-2).map(c => c.t ?? c), ['รหัสที่ขอเบิก', 'รุ่น']);
  assert.deepEqual(codeCols(logSheet('CIEM', [], {pairsRows, groupByNumber: true})),
    [['823', 'Package-CIEM'], ['906', 'Package-CIEM'], ['NA906', 'MRA-Driver'], ['912', 'Package-CIEM'], ['CL912', 'MRA-Driver'], ['Demoแอ๊ด', 'OCL-Driver']]);
  // other categories keep plain code order (no number grouping)
  assert.deepEqual(codeCols(logSheet('Tactical', [], {pairsRows: [p('PN1559', 'DNT'), p('NL1558', 'IPXL-DM20')]})), [['NL1558', 'IPXL-DM20'], ['PN1559', 'DNT']]);
});

test('CIEM pair check: full reference must match; same number with another prefix is flagged; old bare-number Packages are labelled legacy', async () => {
  const {ciemPairStatus, PAIR_STATUS} = await import('./ciemPairing.js');
  const r = (order, model, date = '2026-12-20') => ({order, model, date});
  const a = r('NA915', 'MRA-Driver'), b = r('na915 ', 'Package-LifestyleCIEM');           // same order (case/space ignored)
  const c = r('CL920', 'OCL-Driver'), d = r('NA920', 'Package-CIEM');                      // same number, wrong prefix
  const e = r('NA930', 'PLX-Driver');                                                      // driver without package
  const f = r('NA940', 'Package-CIEM');                                                    // package without driver
  const g = r('Demo921', 'MRA-Driver');
  const h = r('NA906', 'MRA-Driver', '2026-12-02'), i = r('906', 'Package-CIEM', '2026-11-21'); // legacy bare number
  const st = ciemPairStatus([a, b, c, d, e, f, g, h, i]);
  assert.equal(st.get(a), PAIR_STATUS.match); assert.equal(st.get(b), PAIR_STATUS.match);
  assert.equal(st.get(c), PAIR_STATUS.prefix); assert.equal(st.get(d), PAIR_STATUS.prefix);
  assert.equal(st.get(e), PAIR_STATUS.noPackage); assert.equal(st.get(f), PAIR_STATUS.noDriver);
  assert.equal(st.get(g), PAIR_STATUS.demo);
  assert.equal(st.get(h), PAIR_STATUS.legacy); assert.equal(st.get(i), PAIR_STATUS.legacy);
});

test('entry warning: opposite side exists with another full reference -> warn; match, no counterpart, Demo, same side -> no warning', async () => {
  const {entryPairWarning} = await import('./ciemPairing.js');
  const peers = [{order_ref: 'CL950', model_name: 'OCL-Driver', package: false}];
  const w = entryPairWarning('NA950', true, peers);
  assert.ok(w && w.refs[0] === 'CL950' && w.text.includes('NA950') && w.text.includes('Driver'));
  assert.equal(entryPairWarning(' cl950 ', true, peers), null);          // same full ref (case/space ignored)
  assert.equal(entryPairWarning('NA950', false, peers), null);           // same side: duplicate rule handles it, not this warning
  assert.equal(entryPairWarning('NA950', true, []), null);               // counterpart not filed yet
  assert.equal(entryPairWarning('Demo950', true, peers), null);
  assert.equal(entryPairWarning('NA950', true, undefined), null);
});

import {loadSetRecipes} from './storeSets.js';
test('combined sheet: main + loose + parts inside finished sets; nothing dropped silently', async () => {
  const r = buildMonthlyReport(rows, '2026-09-01', '2026-09-30');
  const stock = [{id: 'a', name: 'Box 75*155', unit: 'pcs', qty: '999'}, {id: 'b', name: 'Eartip L', unit: 'pcs', qty: '999'}, {id: 'c', name: 'Old', unit: 'g', qty: '1'}];
  const item = (item_kind, item_id, name, closing) => ({item_kind, item_id, name, unit: 'pcs', closing});
  const storeItems = [item('material', 'a', 'Box 75*155', '25'), item('material', 'z', 'Switched off', '4'), item('model', 'm', 'Music', '38'), item('model', 'd', 'Dentist', '48'), item('model', 'x', 'No recipe', '2')];
  const boms = {m: [{material_id: 'a', qty: '1'}, {material_id: 'b', qty: '2'}], d: [{material_id: 'b', qty: '2'}, {material_id: 'y', qty: '1'}], x: []};
  const api = {list_materials: async () => [...stock, {id: 'y', name: 'Hidden part', unit: 'pcs'}]};
  const recipes = await loadSetRecipes(api, async id => boms[id], storeItems);
  const [sheet, sets] = combinedSheets(stock, storeItems, recipes, new Map([['a', 100], ['b', 50], ['c', null]]));
  const row = name => sheet.rows.find(x => x[0]?.t === name);
  assert.deepEqual([row('Box 75*155')[5].v, row('Box 75*155')[6].v], [38, 163]);      // 100 + 25 + 38
  assert.deepEqual([row('Eartip L')[5].v, row('Eartip L')[6].v], [172, 222]);          // 50 + 0 + (38 + 48) x 2
  assert.deepEqual(['Old', 'Switched off', 'Hidden part'].map(n => row(n)[6].v), ['', '', '']);
  assert.equal(row('Hidden part')[5].v, 48);
  assert.ok(sheet.rows.some(x => x[0]?.t === 'ยังไม่รวมชุดที่ไม่มีสูตร: No recipe'));
  assert.ok(sets.rows.some(x => x[6]?.t === 'No recipe' && /ไม่มีสูตร/.test(x[7].t)));
  assert.deepEqual(sets.rows.slice(1).filter(x => x[12]).map(x => [x[12].t, x[13].v]), [['Box 75*155', 38], ['Eartip L', 172], ['Hidden part', 48]]);
  const names = extra => buildMonthlyWorkbook(r, {stock, storeItems, ...extra}).sheetNames;
  assert.ok(names({setRecipes: recipes}).includes('ย่อยชุดสำเร็จรูป'));
  assert.ok(!names({setRecipes: null}).includes('ยอดรวม 2 คลัง'));
  await assert.rejects(loadSetRecipes(api, async () => [{material_id: 'gone', qty: 1}], storeItems));
});
