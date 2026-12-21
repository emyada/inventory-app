// Month-end Excel workbook (same shape as the team's own file). Totals are real SUMIF/SUMIFS
// formulas over whole columns, so editing a row recalculates the totals and added rows never
// fall outside a hand-typed range. Cached values are written too, so viewers that do not
// recalculate still show correct numbers.
import {reportFilesZIP} from './reportArchive.js';
import {REPAIR_CATEGORY, bangkokTime, monthRange} from './monthlyReport.js';
import {localDay} from './inventoryReports.js';
import {ciemPairStatus} from './ciemPairing.js';

export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const PROD = 'ดิบ-การผลิต', MAT = 'ดิบ-วัตถุดิบ';
const round = v => Math.round(v * 1e6) / 1e6;

function xml(value) {
  return String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll('\r', '&#13;');
}
function letter(n) { let s = ''; for (n++; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; }
const serial = day => Date.parse(`${day}T00:00:00Z`) / 86400000 + 25569;
const q = name => `'${name.replaceAll("'", "''")}'`;
// Cell helpers. Styles: 0 text, 1 bold header, 2 number, 3 date, 4 bold text, 5 bold number.
const T = (v, s = 0) => ({t: v, s});
const H = v => ({t: v, s: 1});
const N = (v, s = 2) => ({n: v, s});
const D = day => ({d: day, s: 3});
const F = (f, v, s = 2) => ({f, v, s});
const B = (s = 6) => ({blank: true, s});

function cell(c, ref) {
  if (c == null || c === '') return `<c r="${ref}"/>`;
  if (c.blank) return `<c r="${ref}" s="${c.s}"/>`;
  if (c.d) return `<c r="${ref}" s="3"><v>${serial(c.d)}</v></c>`;
  if (c.f !== undefined) {
    return typeof c.v === 'number'
      ? `<c r="${ref}" s="${c.s}"><f>${xml(c.f)}</f><v>${c.v}</v></c>`
      : `<c r="${ref}" s="${c.s}" t="str"><f>${xml(c.f)}</f><v>${xml(c.v)}</v></c>`;
  }
  if (c.n !== undefined) return `<c r="${ref}" s="${c.s}"><v>${c.n}</v></c>`;
  return `<c r="${ref}" t="inlineStr" s="${c.s}"><is><t xml:space="preserve">${xml(c.t)}</t></is></c>`;
}
function sheetXml(sheet) {
  const cols = sheet.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
  const rows = sheet.rows.map((r, i) => `<row r="${i + 1}">${r.map((c, j) => cell(c, letter(j) + (i + 1))).join('')}</row>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${cols}</cols><sheetData>${rows}</sheetData>${sheet.filter ? `<autoFilter ref="${sheet.filter}"/>` : ''}</worksheet>`;
}
const STYLES = '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8F3F1"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDDEBF7"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="8"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="0" fillId="3" borderId="0" xfId="0" applyFill="1"/><xf numFmtId="0" fontId="1" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

export function workbookFiles(sheets) {
  const names = sheets.map(s => s.name);
  if (new Set(names).size !== names.length || names.some(n => !n || n.length > 31 || /[\[\]:*?/\\]/.test(n))) throw new Error('ชื่อชีตไม่ถูกต้อง');
  const files = [
    {name: '[Content_Types].xml', content: '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') + '</Types>'},
    {name: '_rels/.rels', content: '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'},
    {name: 'xl/workbook.xml', content: '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + sheets.map((s, i) => `<sheet name="${xml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets><calcPr fullCalcOnLoad="1"/></workbook>'},
    {name: 'xl/_rels/workbook.xml.rels', content: '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') + '<Relationship Id="styles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'},
    {name: 'xl/styles.xml', content: STYLES},
  ];
  sheets.forEach((s, i) => files.push({name: `xl/worksheets/sheet${i + 1}.xml`, content: sheetXml(s)}));
  return files;
}

// ---- sheet builders -------------------------------------------------------
const sumBy = (rows, pick, qty = r => r.qty) => rows.reduce((a, r) => a + (pick(r) ? qty(r) : 0), 0);

function rawProduction(report) {
  const rows = [...report.production, ...report.repairs.map(r => ({...r, qty: 1, order: r.order || r.reason || ''}))].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  // Right-hand block (like the team's own sheet): per category, which order codes were pulled, with pairs.
  const cats = [...new Set([...report.categories.map(c => c.name), ...(report.repairs.length ? [REPAIR_CATEGORY] : [])])];
  const blocks = cats.map(cat => {
    const codes = new Map();
    for (const r of rows.filter(x => x.category === cat)) codes.set(r.order, (codes.get(r.order) || 0) + r.qty);
    return {cat, list: [...codes.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0]), 'en', {numeric: true}))};
  });
  const height = Math.max(rows.length, ...blocks.map(b => b.list.length));
  const head = ['วันที่', 'เวลา', 'หมวดหมู่', 'รุ่นสินค้า', 'ออเดอร์', 'ผู้เบิก', 'จำนวน'].map(H);
  blocks.forEach(b => head.push(null, H(`${b.cat} — มีรหัสอะไรบ้างที่กดเบิก (${b.list.length})`), H('จำนวน (คู่)')));
  const out = [head];
  for (let i = 0; i < height; i++) {
    const r = rows[i];
    const line = r ? [D(r.date), T(r.time), T(r.category), T(r.model), T(r.order), T(r.worker), N(r.qty)] : Array(7).fill(null);
    blocks.forEach((b, bi) => {
      const col = letter(8 + bi * 3), e = b.list[i];
      line.push(null, e ? T(e[0]) : null, e ? F(`SUMIFS($G:$G,$C:$C,"${b.cat.replaceAll('"', '""')}",$E:$E,${col}${i + 2})`, e[1]) : null);
    });
    out.push(line);
  }
  return {rows, sheet: {name: PROD, widths: [12, 8, 16, 26, 16, 16, 9, ...blocks.flatMap(() => [3, 34, 12])], rows: out}};
}
function summarySheet(report, prodRows) {
  const sumF = (cat, model) => model === undefined
    ? `SUMIFS(${q(PROD)}!$G:$G,${q(PROD)}!$C:$C,A{r})`
    : `SUMIFS(${q(PROD)}!$G:$G,${q(PROD)}!$C:$C,A{r},${q(PROD)}!$D:$D,B{r})`;
  const rows = [['หมวด', 'รุ่น', 'จำนวน (คู่)'].map(H)];
  const cats = [...new Set([...report.categories.map(c => c.name), ...(report.repairs.length ? [REPAIR_CATEGORY] : [])])];
  let total = 0;
  for (const cat of cats) {
    const inCat = prodRows.filter(r => r.category === cat);
    const catTotal = sumBy(inCat, () => true);
    if (cat !== REPAIR_CATEGORY) total += catTotal;
    rows.push([T(cat, 4), T('(รวมหมวด)', 4), F(sumF(cat).replace('{r}', rows.length + 1), catTotal, 5)]);
    const models = new Map();
    for (const r of inCat) models.set(r.model, (models.get(r.model) || 0) + r.qty);
    for (const [model, n] of [...models.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) {
      rows.push([T(cat), T(model), F(sumF(cat, model).replaceAll('{r}', rows.length + 1), n)]);
    }
  }
  rows.push([T('ผลิตทั้งหมด (ไม่รวมซ่อมและอื่นๆ)', 4), null, F('SUMIFS(C:C,B:B,"(รวมหมวด)",A:A,"<>' + REPAIR_CATEGORY + '")', total, 5)]);
  return {name: 'สรุปการผลิต', widths: [30, 30, 14], rows};
}
function rawMaterials(report, stock = []) {
  const rows = report.materials;
  // Right-hand block (like the team's file): every stock item in stock-list order with its total used, zeros included.
  const used = new Map();
  for (const m of rows) used.set(m.material, round((used.get(m.material) || 0) + m.qty));
  const names = stock.length ? stock.map(m => m.name) : [...used.keys()].sort((x, y) => x.localeCompare(y));
  const extra = [...used.keys()].filter(n => !names.includes(n));
  const list = [...names, ...extra];
  const height = Math.max(rows.length, list.length);
  const out = [['วันที่', 'ชื่อวัตถุดิบ', 'จำนวนที่ใช้', 'หน่วย', 'รุ่นสินค้า', 'ออเดอร์', 'หมวดหมู่', 'ผู้เบิก', null, H('วัตถุดิบ (ตามลำดับสต็อก)'), H('ยอดใช้รวม')].map(c => (typeof c === 'string' ? H(c) : c))];
  for (let i = 0; i < height; i++) {
    const r = rows[i];
    const left = r ? [D(r.date), T(r.material), N(r.qty), T(r.unit), T(r.model), T(r.order), T(r.category), T(r.worker)] : Array(8).fill(null);
    const right = list[i] !== undefined ? [null, T(list[i]), F(`SUMIF($B:$B,J${i + 2},$C:$C)`, used.get(list[i]) || 0)] : [null, null, null];
    out.push([...left, ...right]);
  }
  return {name: MAT, widths: [12, 42, 12, 8, 26, 16, 16, 16, 3, 44, 14], rows: out};
}
function totalsBlock(startCol, materialRows, logCols) {
  // Right-hand block: one row per material with a SUMIF over the sheet's own log columns.
  const names = new Map();
  for (const m of materialRows) { const k = `${m.material}\u0000${m.unit}`; names.set(k, {material: m.material, unit: m.unit, qty: round((names.get(k)?.qty || 0) + m.qty)}); }
  const list = [...names.values()].sort((a, b) => b.qty - a.qty || a.material.localeCompare(b.material));
  return list.map((m, i) => [
    T(m.material), T(m.unit),
    F(`SUMIF($${logCols.name}:$${logCols.name},${letter(startCol)}${i + 2},$${logCols.qty}:$${logCols.qty})`, m.qty),
  ]);
}
export function logSheet(name, materialRows, {byModel = false, pairsRows, groupByNumber = null, withReason = false} = {}) {
  const rows = [...materialRows];
  if (byModel) rows.sort((a, b) => a.model.localeCompare(b.model) || (a.date + a.time).localeCompare(b.date + b.time) || a.order.localeCompare(b.order));
  const head = ['วันที่', 'เวลา', 'ผู้เบิก', 'รุ่นสินค้า', withReason ? 'เหตุผล / อ้างอิง' : 'ออเดอร์', 'วัตถุดิบ', 'จำนวนที่ใช้', 'หน่วย'].map(H);
  const body = [];
  let lastModel = null;
  for (const r of rows) {
    if (byModel && r.model !== lastModel) { body.push([null, null, null, T(r.model, 4)]); lastModel = r.model; }
    body.push([D(r.date), T(r.time), T(r.worker), T(r.model), T(withReason ? (r.reason || r.order) : r.order), T(r.material), N(r.qty), T(r.unit)]);
  }
  const totals = totalsBlock(9, rows, {name: 'F', qty: 'G'});
  // Pairs per model (right of the totals), from the raw production sheet.
  const pairs = pairsRows ? [...new Map(pairsRows.map(p => [p.model, 0])).keys()].map(m => [m, sumBy(pairsRows, p => p.model === m)]).sort((a, b) => b[1] - a[1]) : [];
  // Extra block on the far right: one row per pulled order code, with its model (code first, then model).
  // CIEM: Driver codes carry a prefix (CL912) while Package codes are bare (912), so group by the number part
  // to put the same order's rows next to each other. Other categories keep plain code order.
  const numOf = (o) => { const m = String(o).match(/(\d+)\D*$/); return m ? Number(m[1]) : Infinity; };
  const codeCmp = (a, b) => String(a.order).localeCompare(String(b.order), 'en', {numeric: true}) || a.model.localeCompare(b.model);
  const codes = pairsRows ? [...pairsRows].sort(groupByNumber ? (a, b) => numOf(a.order) - numOf(b.order) || codeCmp(a, b) : codeCmp) : [];
  const pairStatus = groupByNumber ? ciemPairStatus(codes) : new Map();
  const total = Math.max(body.length, totals.length, pairs.length, codes.length);
  const out = [[...head, null, H('วัตถุดิบ'), H('หน่วย'), H('ยอดรวม'), null, ...(pairsRows ? [H('รุ่น'), H('จำนวน (คู่)'), null, H('รหัสที่ขอเบิก'), H('รุ่น'), ...(groupByNumber ? [H('ตรวจคู่ Driver/Package')] : [])] : [])]];
  for (let i = 0; i < total; i++) {
    const left = body[i] || Array(8).fill(null);
    const mid = totals[i] ? [null, ...totals[i]] : [null, null, null, null];
    const right = pairsRows && pairs[i]
      ? [null, T(pairs[i][0]), F(`SUMIFS(${q(PROD)}!$G:$G,${q(PROD)}!$C:$C,"${name.replaceAll('"', '""')}",${q(PROD)}!$D:$D,N${i + 2})`, pairs[i][1])]
      : pairsRows ? [null, null, null] : [];
    const codeCols = pairsRows ? (codes[i] ? [null, T(codes[i].order), T(codes[i].model), ...(groupByNumber ? [T(pairStatus.get(codes[i]) || '')] : [])] : [null, null, null, ...(groupByNumber ? [null] : [])]) : [];
    out.push([...left, ...mid, ...right, ...codeCols]);
  }
  return {name, widths: [12, 8, 16, 24, 18, 40, 12, 8, 3, 40, 8, 12, 3, 26, 14, 3, 18, 26, 34], rows: out};
}
function unfinishedSheet(report) {
  const rows = [['วันที่ยื่น', 'วันที่ปิด', 'หมวดหมู่', 'รุ่นสินค้า', 'ออเดอร์', 'ผู้เบิก', 'วัตถุดิบ', 'ตาม BOM', 'คืนเข้าสต็อก', 'ใช้ไป/ไม่คืน', 'หน่วย', 'ทำต่อแล้ว'].map(H)];
  const loss = [];
  for (const j of report.unfinished) {
    const cont = j.continued ? `${j.continued.date} (${j.continued.order})` : 'ยัง';
    const lines = j.lines.length ? j.lines : [{material: '-', unit: '', planned: 0, returned: 0, consumed: 0}];
    for (const l of lines) rows.push([D(j.date), j.closed ? D(j.closed) : null, T(j.category), T(j.model), T(j.order), T(j.worker), T(l.material), N(l.planned), N(l.returned), N(l.consumed), T(l.unit), T(cont)]);
  }
  const mats = report.unfinishedLoss;
  const out = rows.map((r, i) => [...r, null, ...(i === 0 ? [H('สูญเสียจากงานไม่เสร็จ'), H('หน่วย'), H('ใช้ไป/ไม่คืนรวม')] : mats[i - 1] ? [T(mats[i - 1].material), T(mats[i - 1].unit), F(`SUMIF($G:$G,N${i + 1},$J:$J)`, mats[i - 1].qty)] : [])]);
  for (let i = rows.length; i <= mats.length; i++) out.push([...Array(12).fill(null), null, T(mats[i - 1].material), T(mats[i - 1].unit), F(`SUMIF($G:$G,N${i + 1},$J:$J)`, mats[i - 1].qty)]);
  return {name: 'ไม่เสร็จ-ยกไปเดือนหน้า', widths: [12, 12, 14, 22, 14, 14, 36, 10, 14, 14, 8, 20, 3, 36, 8, 16], rows: out};
}
// balances: system balance at the end of the chosen warehouse period (material id -> qty).
// Without it the sheet shows today's balance.
function stockSheet(stock, report, balances = null) {
  const used = new Map();
  for (const m of report.materials) used.set(m.material, round((used.get(m.material) || 0) + m.qty));
  // Not in the report = created after the period (0). Null = the period starts before its records (blank).
  const systemQty = m => !balances ? N(Number(m.qty)) : balances.get(m.id) === null ? B(2) : N(balances.get(m.id) ?? 0);
  const rows = [['วัตถุดิบ', 'หน่วย', 'ยอดในระบบ', 'ยอดนับจริง', 'ส่วนต่าง', 'ใช้ตาม BOM ช่วงนี้'].map(H)];
  stock.forEach((m, i) => rows.push([
    T(m.name), T(m.unit), systemQty(m), null,
    F(`IF(D${i + 2}="","",D${i + 2}-C${i + 2})`, ''),
    F(`SUMIF(${q(MAT)}!$B:$B,A${i + 2},${q(MAT)}!$C:$C)`, used.get(m.name) || 0),
  ]));
  return {name: COUNT, widths: [44, 8, 14, 14, 12, 20], rows};
}
function storeSheet(items) {
  const rows = [['รายการ', 'ประเภท', 'หน่วย', 'ต้นงวด', 'รับจากคลังหลัก', 'โอนคืนคลังหลัก', 'ขาย', 'ยกเลิกขาย', 'ปรับเพิ่ม', 'ปรับลด', 'คงเหลือ'].map(H)];
  items.forEach((r, i) => {
    const n = k => Number(r[k] ?? 0), row = i + 2;
    rows.push([T(r.name), T(r.item_kind === 'model' ? 'ชุดสำเร็จรูป' : 'อะไหล่'), T(r.unit), N(n('opening')), N(n('transfer_in')), N(n('transfer_out')), N(n('sold')), N(n('sale_cancelled')), N(n('adjust_in')), N(n('adjust_out')),
      F(`D${row}+E${row}-F${row}-G${row}+H${row}+I${row}-J${row}`, round(n('opening') + n('transfer_in') - n('transfer_out') - n('sold') + n('sale_cancelled') + n('adjust_in') - n('adjust_out')))]);
  });
  return {name: 'หน้าร้าน', widths: [36, 14, 8, 10, 16, 14, 10, 12, 10, 10, 12], rows};
}
// Main store + storefront (loose parts and the parts inside finished sets) on the same end date, for
// the company forecast. Typed counts win over system balances: the main count comes from the count
// sheet, the set count from the breakdown sheet. recipes: model id -> [{material_id, name, unit, qty}].
const COUNT = 'ลำดับนับสต็อก', SETS = 'ย่อยชุดสำเร็จรูป';
const exact = ref => `SUBSTITUTE(${ref},"*","~*")`;   // names such as 75*155 are not wildcards
const closingOf = r => round(Number(r.closing ?? 0));
function setsSheet(sets, recipes) {
  const lines = sets.flatMap(s => {
    const bom = recipes.get(s.item_id) || [];
    return bom.length ? bom.map(b => ({set: s, ...b})) : closingOf(s) ? [{set: s, none: true}] : [];
  });
  const rows = [['ชุดสำเร็จรูป', 'หน่วย', 'คงเหลือ (ระบบ)'].map(H).concat({t: 'นับจริง (กรอก)', s: 7}, H('ใช้คำนวณ'), null, ['ย่อยจากชุด', 'วัตถุดิบ', 'ใช้ต่อชุด', 'รวม', 'หน่วย'].map(H), null, ['สรุปแต่ละวัตถุดิบ', 'รวมในทุกชุด', 'หน่วย'].map(H))];
  const totals = new Map();   // one line per material: how many pieces sit in all sets together
  for (const l of lines) if (!l.none) totals.set(l.material_id, {name: l.name, unit: l.unit, qty: round((totals.get(l.material_id)?.qty || 0) + l.qty * closingOf(l.set))});
  const list = [...totals.values()].sort((a, b) => a.name.localeCompare(b.name));
  for (let i = 0; i < Math.max(sets.length, lines.length); i++) {
    const n = i + 2, s = sets[i], l = lines[i], t = list[i];
    const left = s ? [T(s.name), T(s.unit), N(closingOf(s)), B(6), F(`IF(D${n}="",C${n},D${n})`, closingOf(s))] : Array(5).fill(null);
    const right = !l ? Array(5).fill(null) : l.none ? [T(l.set.name), T('ยังไม่มีสูตร จึงย่อยไม่ได้', 4), null, null, null]
      : [T(l.set.name), T(l.name), N(l.qty), F(`I${n}*INDEX($E:$E,MATCH(${exact(`G${n}`)},$A:$A,0))`, round(l.qty * closingOf(l.set))), T(l.unit)];
    rows.push([...left, null, ...right, ...(t ? [null, T(t.name), F(`SUMIF($H:$H,${exact(`M${n}`)},$J:$J)`, t.qty), T(t.unit)] : [])]);
  }
  return {name: SETS, widths: [28, 8, 15, 15, 12, 3, 28, 44, 10, 10, 8, 3, 44, 14, 8], rows};
}
export function combinedSheets(stock, items, recipes, balances = null) {
  const sets = items.filter(r => r.item_kind === 'model');
  const store = new Map(items.filter(r => r.item_kind === 'material').map(r => [r.item_id, r]));
  const inSets = new Map(), others = new Map();
  const known = new Set(stock.map(m => m.id));
  for (const s of sets) for (const b of recipes.get(s.item_id) || []) {
    inSets.set(b.material_id, round((inSets.get(b.material_id) || 0) + b.qty * closingOf(s)));
    if (!known.has(b.material_id) && closingOf(s)) others.set(b.material_id, b);
  }
  for (const r of store.values()) if (!known.has(r.item_id) && closingOf(r)) others.set(r.item_id, r);
  const rows = [['วัตถุดิบ', 'หน่วย', 'คลังหลัก', 'หน้าร้าน: อะไหล่ (ระบบ)'].map(H).concat({t: 'หน้าร้าน: อะไหล่ นับจริง (กรอก)', s: 7}, H('หน้าร้าน: อยู่ในชุด'), H('รวมทั้งหมด'))];
  const add = (id, name, unit, main, mainCell) => {
    const n = rows.length + 1, front = store.has(id) ? closingOf(store.get(id)) : 0, packed = inSets.get(id) || 0;
    rows.push([T(name), T(unit), mainCell(n), N(front), B(6), sets.length ? F(`SUMIF(${q(SETS)}!$H:$H,${exact(`A${n}`)},${q(SETS)}!$J:$J)`, packed) : N(0),
      F(`IF(C${n}="","",C${n}+IF(E${n}="",D${n},E${n})+F${n})`, main === null ? '' : round(main + front + packed))]);
  };
  for (const m of stock) {
    const main = !balances ? Number(m.qty) : balances.get(m.id) === null ? null : balances.get(m.id) ?? 0;
    const at = (col, n) => `INDEX(${q(COUNT)}!$${col}:$${col},MATCH(${exact(`A${n}`)},${q(COUNT)}!$A:$A,0))`;
    add(m.id, m.name, m.unit, main, n => F(`IF(${at('D', n)}="",${main === null ? '""' : at('C', n)},${at('D', n)})`, main ?? ''));
  }
  // Switched-off materials that still sit at the storefront: shown, with the main column left to fill.
  for (const [id, r] of others) add(id, r.name, r.unit, null, () => B(6));
  rows.push([], [T('รวมทั้งหมด = คลังหลัก + อะไหล่หน้าร้าน + ที่อยู่ในชุดสำเร็จรูป', 4)], [T('คลังหลักดึงจากยอดนับจริงในชีทลำดับนับสต็อก · จำนวนชุดแก้ได้ในชีทย่อยชุดสำเร็จรูป · ช่องสีฟ้าที่เว้นว่างใช้ยอดในระบบ')]);
  const missing = sets.filter(s => closingOf(s) && !recipes.get(s.item_id)?.length).map(s => s.name);
  if (missing.length) rows.push([T(`ยังไม่รวมชุดที่ไม่มีสูตร: ${missing.join(', ')}`, 4)]);
  return [{name: 'ยอดรวม 2 คลัง', widths: [44, 8, 12, 22, 28, 20, 14], rows}, ...(sets.length ? [setsSheet(sets, recipes)] : [])];
}
function mainSalesSheet(items) {
  const rows = [['วัตถุดิบ', 'หน่วย', 'ขายจากคลังหน้าร้าน (อื่นๆ)'].map(H)];
  items.forEach(r => rows.push([T(r.name), T(r.unit), N(Number(r.qty))]));
  return {name: 'ขายจากคลังหลัก', widths: [44, 8, 26], rows};
}
// One row per sold line (who, when, tag, where it was taken from), with item totals on the right.
// Cancelled sales stay visible but are left out of the totals.
function storeSalesSheet(sales) {
  const SRC = {store: 'หน้าร้าน', main: 'คลังหลัก (อื่นๆ)'};
  const lines = [];
  for (const s of [...sales].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))) {
    const status = s.status === 'cancelled' ? 'ยกเลิก' : s.pending ? 'รอแท็ก' : 'ขายแล้ว';
    for (const l of s.lines || []) lines.push({day: localDay(s.created_at), time: bangkokTime(s.created_at), seller: s.seller_name || '', tag: s.tag || '', status, source: SRC[l.source] || SRC.store,
      name: l.name, kind: l.item_kind === 'model' ? 'ชุดสำเร็จรูป' : 'อะไหล่', qty: Number(l.qty), unit: l.item_kind === 'model' ? 'ชุด' : l.unit});
  }
  const totals = new Map();
  for (const l of lines.filter(x => x.status !== 'ยกเลิก')) {
    const k = `${l.name}\u0000${l.source}`;
    const cur = totals.get(k) || {name: l.name, source: l.source, unit: l.unit, qty: 0};
    cur.qty = round(cur.qty + l.qty); totals.set(k, cur);
  }
  const list = [...totals.values()].sort((a, b) => a.source.localeCompare(b.source) || b.qty - a.qty || a.name.localeCompare(b.name));
  const height = Math.max(lines.length, list.length);
  const out = [['วันที่', 'เวลา', 'ผู้ขาย', 'แท็กการขาย', 'สถานะ', 'ตัดจาก', 'รายการ', 'ประเภท', 'จำนวน', 'หน่วย'].map(H).concat([null, H('รายการ (ไม่นับที่ยกเลิก)'), H('ตัดจาก'), H('หน่วย'), H('ยอดขายรวม')])];
  for (let i = 0; i < height; i++) {
    const l = lines[i], t = list[i];
    const left = l ? [D(l.day), T(l.time), T(l.seller), T(l.tag), T(l.status), T(l.source), T(l.name), T(l.kind), N(l.qty), T(l.unit)] : Array(10).fill(null);
    const right = t ? [null, T(t.name), T(t.source), T(t.unit), F(`SUMIFS($I:$I,$G:$G,L${i + 2},$F:$F,M${i + 2},$E:$E,"<>ยกเลิก")`, t.qty)] : [null, null, null, null, null];
    out.push([...left, ...right]);
  }
  return {name: 'รายการขายหน้าร้าน', widths: [12, 8, 16, 18, 10, 18, 40, 14, 10, 8, 3, 40, 18, 8, 14], rows: out};
}
// ---- main warehouse sheets (from lib/stockReport.js) ----
function stockSheets(s) {
  const summary = [['วัตถุดิบ', 'หน่วย', 'ต้นงวด', 'รับเข้า', 'เบิกใช้', 'คืนจากยกเลิก', 'โอนไปหน้าร้าน', 'ขายจากคลังหลัก', 'ปรับเพิ่ม', 'ปรับลด', 'ปลายงวด'].map(H)];
  s.summary.forEach((m, i) => {
    const n = i + 2;
    summary.push([T(m.name), T(m.unit), m.opening === null ? B(2) : N(m.opening), N(m.purchase), N(m.issue), N(m.returned), N(m.transfer), N(m.sale), N(m.adjustIn), N(m.adjustOut),
      m.closing === null ? B(2) : F(`C${n}+D${n}-E${n}+F${n}-G${n}-H${n}+I${n}-J${n}`, m.closing)]);
  });
  summary.push([], [T(`ช่วงวันที่คลัง ${s.from} ถึง ${s.to} (นับตามวันที่บันทึกในแอป)`, 4)], [T('ปลายงวด = ต้นงวด + รับเข้า − เบิกใช้ + คืน − โอน − ขาย + ปรับเพิ่ม − ปรับลด')]);
  const receipts = [['วันที่บันทึก', 'เวลา', 'วัตถุดิบ', 'จำนวน', 'หน่วย', 'ผู้ขาย / แหล่งที่ซื้อ', 'PO', 'Invoice', 'วันที่เอกสาร', 'เลขรับเข้า', 'หมายเหตุ', 'ผู้บันทึก'].map(H),
    ...s.receipts.map(r => [D(r.date), T(r.time), T(r.material), N(r.delta), T(r.unit), T(r.supplier), T(r.po), T(r.invoice), r.documentDate ? D(r.documentDate) : null, T(r.reference), T(r.note), T(r.person)])];
  const adjustments = [['วันที่บันทึก', 'เวลา', 'วัตถุดิบ', 'ก่อนปรับ', 'หลังปรับ', 'ส่วนต่าง', 'หน่วย', 'เหตุผล', 'ผู้บันทึก'].map(H),
    ...s.adjustments.map((r, i) => [D(r.date), T(r.time), T(r.material), N(r.before), N(r.after), F(`E${i + 2}-D${i + 2}`, r.delta), T(r.unit), T(r.note), T(r.person)])];
  const history = [['วันที่บันทึก', 'เวลา', 'วัตถุดิบ', 'ประเภท', 'เข้า (+) / ออก (−)', 'หน่วย', 'ก่อน', 'หลัง', 'ออเดอร์ / อ้างอิง', 'หมายเหตุ', 'ผู้บันทึก'].map(H),
    ...s.history.map(r => [D(r.date), T(r.time), T(r.material), T(r.type), N(r.delta), T(r.unit), N(r.before), N(r.after), T(r.reference), T(r.note), T(r.person)])];
  return [
    {name: 'สรุปคลัง', widths: [44, 8, 12, 12, 12, 14, 14, 15, 11, 11, 12], rows: summary},
    {name: 'รับเข้า', widths: [13, 8, 44, 12, 8, 24, 14, 14, 13, 20, 36, 14], rows: receipts, filter: `A1:L${receipts.length}`},
    {name: 'ปรับยอด', widths: [13, 8, 44, 12, 12, 12, 8, 44, 14], rows: adjustments, filter: `A1:I${adjustments.length}`},
    {name: 'ประวัติเข้า-ออก', widths: [13, 8, 44, 24, 18, 8, 12, 12, 28, 36, 14], rows: history, filter: `A1:K${history.length}`},
  ];
}
const sheetNameFor = cat => cat.replace(/[\[\]:*?/\\]/g, ' ').slice(0, 31);

const wholeMonth = ({from, to}) => { const m = monthRange(Number(from.slice(0, 4)), Number(from.slice(5, 7))); return m.from === from && m.to === to; };
export function buildMonthlyWorkbook(report, {stock = [], storeItems = null, setRecipes = null, mainSales = null, storeSales = null, stockReport = null} = {}) {
  const prod = rawProduction(report);
  const sheets = [summarySheet(report, prod.rows)];
  const allMaterials = new Map();
  for (const m of report.materials) { const k = `${m.material}\u0000${m.unit}`; allMaterials.set(k, {material: m.material, unit: m.unit, qty: round((allMaterials.get(k)?.qty || 0) + m.qty)}); }
  sheets.push({name: 'วัตถุดิบรวม', widths: [44, 8, 14], rows: [
    ['วัตถุดิบ', 'หน่วย', 'ยอดใช้ตาม BOM'].map(H),
    ...[...allMaterials.values()].sort((a, b) => a.material.localeCompare(b.material)).map((m, i) => [T(m.material), T(m.unit),
      F(`SUMIF(${q(MAT)}!$B:$B,A${i + 2},${q(MAT)}!$C:$C)`, m.qty)]),
  ]});
  for (const cat of report.categories) {
    sheets.push(logSheet(sheetNameFor(cat.name), report.materials.filter(m => m.category === cat.name), {byModel: cat.name === 'Sleepplug', pairsRows: prod.rows.filter(p => p.category === cat.name), groupByNumber: cat.name === 'CIEM'}));
  }
  if (report.repairs.length || report.materials.some(m => m.category === REPAIR_CATEGORY)) {
    sheets.push(logSheet('ซ่อมและอื่นๆ', report.materials.filter(m => m.category === REPAIR_CATEGORY), {withReason: true}));
  }
  if (report.unfinished.length) sheets.push(unfinishedSheet(report));
  sheets.push(prod.sheet, rawMaterials(report, stock));
  if (stock.length) sheets.push(stockSheet(stock, report, stockReport?.closingById));
  // Only when the storefront figures and recipes loaded: a total without them would look complete and be wrong.
  if (stock.length && storeItems && setRecipes) sheets.push(...combinedSheets(stock, storeItems, setRecipes, stockReport?.closingById));
  if (storeItems?.length) sheets.push(storeSheet(storeItems));
  if (mainSales?.length) sheets.push(mainSalesSheet(mainSales));
  if (storeSales?.length) sheets.push(storeSalesSheet(storeSales));
  if (stockReport) sheets.push(...stockSheets(stockReport));
  return {
    filename: `stock_report_${wholeMonth(report) ? report.from.slice(0, 7) : `${report.from}_${report.to}`}.xlsx`, type: XLSX_TYPE,
    sheetNames: sheets.map(s => s.name), body: reportFilesZIP(workbookFiles(sheets)),
  };
}

// Master Stock for the accounting office. Blue columns are typed by hand (ใช้คำนวณ, นับเอง); the rest
// are system values or formulas. Count = typed count if there is one, otherwise the system balance.
// front (optional): material id -> {loose, inSets} at the storefront on the end date. Adds three columns
// after Diff; the columns before them, and Diff, stay main-store only.
export function buildMasterStockWorkbook(rows, {from, to, front = null}) {
  const head = ['Master Stock Name', 'หน่วย', 'ยอดยก', 'ซื้อเข้า', 'CIEM', 'Tactical', 'Lifestyle', 'SLP (Sleepplug)', 'Universal (โอนหน้าร้าน)', 'Fix & อื่นๆ', 'ใช้จริง'].map(H);
  head.push({t: 'ใช้คำนวณ (กรอกเอง)', s: 7}, H('นับจากระบบ'), {t: 'นับเอง (กรอก)', s: 7}, H('ตรวจนับจริง'), H('ควรเหลือ'), H('Diff'));
  if (front) head.push(H('หน้าร้าน: อะไหล่'), H('หน้าร้าน: อยู่ในชุด'), H('รวมทั้งบริษัท'));
  const out = [head];
  rows.forEach((r, i) => {
    const n = i + 2;
    const used = round(r.ciem + r.tactical + r.lifestyle + r.slp + r.universal + r.fix);
    const count = r.systemCount ?? 0;
    out.push([T(r.name), T(r.unit), r.noOpening ? B(6) : N(r.opening), N(r.purchase),
      N(r.ciem), N(r.tactical), N(r.lifestyle), N(r.slp), N(r.universal), N(r.fix),
      F(`SUM(E${n}:J${n})`, used), B(6), r.systemCount === null ? B(2) : N(r.systemCount), B(6),
      F(`IF(N${n}<>"",N${n},M${n})`, count),
      F(`IF(L${n}="","",C${n}+D${n}-L${n})`, ''), F(`IF(P${n}="","",O${n}-P${n})`, ''),
      ...(front ? [N(front.get(r.id)?.loose || 0), N(front.get(r.id)?.inSets || 0), F(`O${n}+R${n}+S${n}`, round(count + (front.get(r.id)?.loose || 0) + (front.get(r.id)?.inSets || 0)))] : [])]);
  });
  const last = rows.length + 1;
  out.push([], [T(`ช่วงข้อมูล ${from} ถึง ${to}`, 4)], [T('ช่องสีฟ้ากรอกเอง · ควรเหลือ = ยอดยก + ซื้อเข้า − ใช้คำนวณ · Diff = ตรวจนับจริง − ควรเหลือ (ติดลบ = ของน้อยกว่าที่ควร) · Universal = โอนไปคลังหน้าร้าน (หักคืนและขายจากคลังหลัก)')]);
  if (front) out.push([T('หน้าร้าน = ยอด ณ วันสิ้นสุด · อยู่ในชุด = ชุดสำเร็จรูปย่อยเป็นชิ้นตามสูตรปัจจุบัน · รวมทั้งบริษัท = ตรวจนับจริง (คลังหลัก) + หน้าร้าน · Diff ยังเทียบเฉพาะคลังหลัก')]);
  const missing = rows.filter(r => r.noOpening).length;
  if (missing) out.push([T(`${missing} รายการไม่มียอดยกในช่วงนี้ (ยังไม่มียอดตั้งต้น) ช่องยอดยกเป็นสีฟ้า กรอกเองก่อนใช้สูตร`)]);
  if (rows.some(r => r.unallocated)) out.push([T('บางรายการมีของที่เบิกแต่ไม่ได้ผูกหมวดสินค้า รวมไว้ในช่อง Fix & อื่นๆ')]);
  return {
    filename: `master_stock_${from}_${to}.xlsx`, type: XLSX_TYPE, rowCount: rows.length, lastRow: last,
    body: reportFilesZIP(workbookFiles([{name: 'Master Stock', widths: [42, 7, 10, 10, 9, 9, 9, 12, 14, 10, 10, 14, 12, 12, 12, 11, 9, ...(front ? [16, 18, 14] : [])], rows: out}])),
  };
}
