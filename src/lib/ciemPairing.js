// CIEM order pairing: a Driver and a Package belong to the same order only when the FULL reference
// matches (prefix + number, e.g. NA915 = NA915). Case and surrounding spaces are ignored.
// Duplicate-order blocking is unchanged (it stays number-based in the database).
export const PAIR_RULE_FROM = '2026-12-15'; // requests issued before this date used bare numbers on Packages
export const isPackageModel = model => /^package/i.test(String(model || '').trim());
const isDemo = order => /^demo/i.test(String(order || '').trim());
export const fullRef = order => String(order ?? '').trim().toUpperCase().replace(/\s+/g, '');
export const refNumber = order => { const m = String(order ?? '').match(/(\d+)\D*$/); return m ? Number(m[1]) : null; };

export const PAIR_STATUS = Object.freeze({
  match: 'ตรงคู่',
  prefix: 'เลขตรงแต่รหัสไม่ตรง ตรวจสอบ',
  legacy: 'ข้อมูลเก่า เลขตรง (ก่อนใช้รหัสเต็ม)',
  noPackage: 'ไม่มี Package คู่',
  noDriver: 'ไม่มี Driver คู่',
  demo: 'Demo ไม่ต้องมีคู่',
});

// rows: [{order, model, date}] of CIEM requests that count (cancelled ones must already be excluded).
// Returns Map(rowObject -> status text).
export function ciemPairStatus(rows) {
  const out = new Map();
  const drivers = rows.filter(r => !isPackageModel(r.model));
  const packages = rows.filter(r => isPackageModel(r.model));
  const judge = (row, others, missing) => {
    if (isDemo(row.order)) return PAIR_STATUS.demo;
    const f = fullRef(row.order), n = refNumber(row.order);
    if (others.some(o => fullRef(o.order) === f)) return PAIR_STATUS.match;
    const sameNumber = n === null ? [] : others.filter(o => refNumber(o.order) === n);
    if (!sameNumber.length) return missing;
    const legacy = [row, ...sameNumber].some(r => String(r.date || '') < PAIR_RULE_FROM);
    return legacy ? PAIR_STATUS.legacy : PAIR_STATUS.prefix;
  };
  for (const d of drivers) out.set(d, judge(d, packages, PAIR_STATUS.noPackage));
  for (const p of packages) out.set(p, judge(p, drivers, PAIR_STATUS.noDriver));
  return out;
}
