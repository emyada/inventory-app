// Compares withdrawal requests with the copy of the Master Plan (order code, model, technician only).
// Nothing here stops work for good: a mismatch asks the technician to fix it or confirm it.
// First Sleepplug order number handled in the app; older plan orders are not "missing".
export const PLAN_START_NUMBER = 13117;
// The app went live in November. November was settled by the stocktake of 4 Dec, so only work finished from December on is listed.
export const PLAN_FINISHED_FROM = '2026-12-01';
export const PLAN_DAYS = 60;
// Products checked against the plan, with the first order number that counts as "missing" work.
export const PLAN_CATEGORIES = ['Sleepplug', 'CIEM'];
export const START_NUMBERS = {Sleepplug: PLAN_START_NUMBER, CIEM: 0};
export const STALE_HOURS = 3;
export const PLAN_STATUS = {
  notFound: 'ไม่พบรหัสใน Master Plan', cancelled: 'อาจถูกยกเลิก', model: 'รุ่นไม่ตรง', technician: 'ช่างไม่ตรง', special: 'รุ่นพิเศษ ตรวจเอง',
  waiting: 'รอข้อมูลรอบถัดไป', noTechnician: 'แผนยังไม่ระบุช่าง', ok: 'ตรง',
};
export const PROBLEMS = ['notFound', 'cancelled', 'model', 'technician', 'special'];

// Plan name -> app family. ข้างเดียว / ตัน are written after the customer's name in the plan, so only the family is compared.
const PLAN_MODELS = {SLP: 'SLP', SLPG: 'SLPG', SLPP: 'SLPP', SLPPRO: 'SLPP'};
const SPECIAL = new Set(['SLPS']);
const appFamily = name => (/pro/i.test(name) ? 'SLPP' : /glow/i.test(name) ? 'SLPG' : 'SLP');
const TECHNICIANS = {'ดาลี่': 'daly', 'โม': 'mo', 'ตาล': 'tan', 'นุ่น': 'noon'};

// In the plan a finished date without a technician means the customer cancelled.
const isCancelled = m => Boolean(m.finished_on) && !String(m.technician || '').trim();
const FAMILY_NAMES = {SLP: 'Sleepplug', SLPG: 'Sleepplug Glow', SLPP: 'Sleepplug PRO'};

// While typing an order, before anything is sent. level: ok | problem (fix or confirm) | blocked (already withdrawn).
export function entryCheck({code, modelName, staffName, role}, hit) {
  if (hit.withdrawn) return {code, level: 'blocked', text: `เลขนี้เบิกไปแล้ว โดย ${hit.withdrawn.staff_name} (${hit.withdrawn.order_ref})`};
  const own = appFamily(modelName || '');
  if (!hit.found) {
    const other = (hit.similar || []).find(s => PLAN_MODELS[String(s.model).trim().toUpperCase()] && PLAN_MODELS[String(s.model).trim().toUpperCase()] !== own);
    if (other) { const family = PLAN_MODELS[String(other.model).trim().toUpperCase()]; return {code, level: 'problem', family, text: `รุ่นไม่ตรง: เลขนี้ในแผนเป็น ${FAMILY_NAMES[family]} (${other.code})`}; }
    return {code, level: 'problem', text: hit.similar?.length ? `ในแผนเขียนเลขนี้เป็น ${hit.similar[0].code}` : 'ไม่พบเลขนี้ในแผน เช็กเลขอีกครั้ง (ออเดอร์ใหม่อาจยังมาไม่ถึง)'};
  }
  const status = planStatus({found: true, plan_model: hit.model, plan_technician: hit.technician, finished_on: hit.finished_on, model_name: modelName, staff_name: staffName});
  if (status === 'cancelled') return {code, level: 'problem', text: 'ออเดอร์นี้อาจถูกยกเลิก (แผนลงวันที่เสร็จ แต่ไม่มีชื่อช่าง) เช็กก่อนเบิก'};
  if (status === 'model') { const family = PLAN_MODELS[String(hit.model).trim().toUpperCase()]; return {code, level: 'problem', family, text: `รุ่นไม่ตรง: เลขนี้ในแผนเป็น ${FAMILY_NAMES[family] || hit.model || 'ไม่ได้ระบุรุ่น'}`}; }
  if (status === 'special') return {code, level: 'problem', text: `รุ่นพิเศษในแผน (${hit.model}) เช็กว่าเลือกรุ่นถูกแล้ว`};
  // The head may file for anyone, so only technicians are asked about the name.
  if (status === 'technician' && role !== 'admin') return {code, level: 'problem', text: `คนละช่าง: เลขนี้ในแผนเป็นของ${hit.technician}`};
  return {code, level: 'ok', text: status === 'noTechnician' ? 'รุ่นตรงกับแผน (แผนยังไม่ระบุช่าง)' : 'ตรงกับแผน'};
}
// The plain model of a family (not ข้างเดียว / ตัน / เฉพาะตัว), for the "change model" button.
export function modelForFamily(models, family) {
  return models.filter(m => m.category === 'Sleepplug' && appFamily(m.name) === family && !/ข้างเดียว|ตัน|เฉพาะ/.test(m.name)).sort((a, b) => a.name.length - b.name.length)[0] || null;
}
// Monday-Sunday week as YYYY-MM-DD, offset 0 = this week in Bangkok.
export function planWeek(offset = 0, now = Date.now()) {
  const today = new Date(now + 7 * 3600000);
  const monday = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - (today.getUTCDay() + 6) % 7 + offset * 7);
  const day = n => new Date(monday + n * 86400000).toISOString().slice(0, 10);
  return {from: day(0), to: day(6)};
}

export function planStatus(r, syncedAt) {
  if (!r.found) return r.similar || Date.parse(r.created_at) <= Date.parse(syncedAt) ? 'notFound' : 'waiting';
  if (isCancelled({finished_on: r.finished_on, technician: r.plan_technician})) return 'cancelled';
  const model = String(r.plan_model || '').trim().toUpperCase();
  if (SPECIAL.has(model)) return 'special';
  if (PLAN_MODELS[model] !== appFamily(r.model_name || '')) return 'model';
  const technician = String(r.plan_technician || '').trim();
  if (!technician) return 'noTechnician';
  if (technician === 'อื่นๆ') return 'ok';
  return (TECHNICIANS[technician] || technician.toLowerCase()) === String(r.staff_name || '').trim().toLowerCase() ? 'ok' : 'technician';
}
export function planDetail(r, status) {
  if (status === 'notFound') return r.similar ? `ใน Master Plan มีเลขนี้เป็น ${r.similar}` : 'ไม่มีเลขนี้ อาจพิมพ์ผิด';
  if (status === 'cancelled') return 'แผนลงวันที่เสร็จ แต่ไม่มีชื่อช่าง';
  if (status === 'model' || status === 'special') return `แอป: ${r.model_name} · แผน: ${r.plan_model || 'ไม่ได้ระบุ'}`;
  if (status === 'technician') return `แอป: ${r.staff_name} · แผน: ${r.plan_technician}`;
  return '';
}
// ---- CIEM: model only, no technician. Plan OCL -> OCL-Driver + Package-CIEM; OCL_LFE -> OCL-Driver + Package-LifestyleCIEM.
// New models follow the same pattern without code changes (ABC / ABC_LFE -> ABC-Driver).
// For CIEM the plan's third value is its Status column; a status saying cancel / ยกเลิก means cancelled.
// A Driver model may carry a note after it, e.g. "MRA-Driver (ข้างเดียว)": still the MRA Driver.
const DRIVER = /-Driver(?![A-Za-z0-9])/i;
const ciemKind = name => DRIVER.test(name || '') ? 'driver' : /^Package-/i.test(name || '') ? 'package' : null;
// Does the app model fit what the plan model calls for?
function ciemFits(planModel, modelName) {
  const expected = ciemExpected(planModel, ciemKind(modelName));
  if (!expected) return null;
  const name = String(modelName).trim();
  return ciemKind(name) === 'driver' ? name.split(DRIVER)[0].toUpperCase() === expected.replace(/-Driver$/, '').toUpperCase()
    : expected.toLowerCase() === name.toLowerCase();
}
export function ciemExpected(planModel, kind) {
  const m = /^([A-Z0-9]+)(_LFE)?$/.exec(String(planModel || '').trim().toUpperCase());
  if (!m || !kind) return null;
  return kind === 'driver' ? `${m[1]}-Driver` : m[2] ? 'Package-LifestyleCIEM' : 'Package-CIEM';
}
const ciemCancelled = m => /cancel|ยกเลิก/i.test(String(m.technician || ''));
const KIND_NAMES = {driver: 'Driver', package: 'แพ็กเกจ'};
export function ciemEntryCheck({code, modelName}, hit) {
  const kind = ciemKind(modelName);
  const again = (hit.withdrawn_all || []).find(w => ciemKind(w.model_name) === kind);
  if (kind && again) return {code, level: 'blocked', text: `เลขนี้เบิก${KIND_NAMES[kind]}ไปแล้ว โดย ${again.staff_name} (${again.order_ref} ${again.model_name})`};
  const plan = hit.found ? hit : (hit.similar || [])[0];   // CIEM: the number decides, the letters in front may differ
  if (!plan) return {code, level: 'problem', text: 'ไม่พบเลขนี้ในแผน เช็กเลขอีกครั้ง (ออเดอร์ใหม่อาจยังมาไม่ถึง)'};
  const via = hit.found ? '' : ` (ในแผนเป็น ${plan.code})`;
  if (ciemCancelled(plan)) return {code, level: 'problem', text: `ออเดอร์นี้สถานะในแผนเป็น "${plan.technician}" เช็กก่อนเบิก${via}`};
  const expected = ciemExpected(plan.model, kind);
  if (!expected) return {code, level: 'problem', text: `รุ่นในแผน (${plan.model || 'ไม่ได้ระบุ'}) ระบบเทียบให้ไม่ได้ เช็กเองว่าเลือกรุ่นถูก${via}`};
  if (!ciemFits(plan.model, modelName)) return {code, level: 'problem', target: expected, text: `รุ่นไม่ตรง: เลขนี้ในแผนเป็น ${plan.model} ควรเบิก ${expected}${via}`};
  return {code, level: 'ok', text: `ตรงกับแผน${via}`};
}
function ciemStatus(r, syncedAt) {
  const plan = r.found ? {model: r.plan_model, technician: r.plan_technician} : r.same_number;
  if (!plan) return Date.parse(r.created_at) <= Date.parse(syncedAt) ? 'notFound' : 'waiting';
  if (ciemCancelled(plan)) return 'cancelled';
  const fits = ciemFits(plan.model, r.model_name);
  return fits === null ? 'special' : fits ? 'ok' : 'model';
}
function ciemDetail(r, status) {
  const plan = r.found ? {code: r.order_ref, model: r.plan_model, technician: r.plan_technician} : r.same_number;
  if (status === 'notFound') return 'ไม่มีเลขนี้ อาจพิมพ์ผิด';
  if (status === 'cancelled') return `สถานะในแผน: ${plan.technician}`;
  if (status === 'model') return `แอป: ${r.model_name} · แผน: ${plan.model} (ควรเป็น ${ciemExpected(plan.model, ciemKind(r.model_name))})`;
  if (status === 'special') return `แอป: ${r.model_name} · แผน: ${plan.model || 'ไม่ได้ระบุ'}`;
  return '';
}
// What a finished CIEM order still lacks.
export const ciemLacks = m => [!m.driver && 'Driver', !m.package && 'แพ็กเกจ'].filter(Boolean).join(' และ ');

export function buildPlanCheck(data, now = Date.now(), category = 'Sleepplug') {
  if (category === 'CIEM') {
    if (!data?.synced_at) return {ready: false, rows: [], counts: {}, missing: [], cancelled: []};
    const rows = data.requests.map(r => { const status = ciemStatus(r, data.synced_at); return {...r, status, detail: ciemDetail(r, status)}; });
    const counts = Object.fromEntries(Object.keys(PLAN_STATUS).map(k => [k, rows.filter(r => r.status === k).length]));
    const missing = data.missing.filter(m => m.finished_on && m.finished_on >= PLAN_FINISHED_FROM);
    // Assembled (plan column O) from December on, not finished, no Driver withdrawn.
    const assembled = (data.assembled || []).filter(m => m.assembled_on >= PLAN_FINISHED_FROM && !ciemCancelled(m));
    return {ready: true, rows, counts, missing: missing.filter(m => !ciemCancelled(m)), cancelled: missing.filter(ciemCancelled), assembled, stale: now - Date.parse(data.synced_at) > STALE_HOURS * 3600000};
  }
  if (!data?.synced_at) return {ready: false, rows: [], counts: {}, missing: [], cancelled: []};
  const rows = data.requests.map(r => { const status = planStatus(r, data.synced_at); return {...r, status, detail: planDetail(r, status)}; });
  const counts = Object.fromEntries(Object.keys(PLAN_STATUS).map(k => [k, rows.filter(r => r.status === k).length]));
  const missing = data.missing.filter(m => !m.finished_on || m.finished_on >= PLAN_FINISHED_FROM);
  return {ready: true, rows, counts, missing: missing.filter(m => !isCancelled(m)), cancelled: missing.filter(isCancelled), stale: now - Date.parse(data.synced_at) > STALE_HOURS * 3600000};
}
