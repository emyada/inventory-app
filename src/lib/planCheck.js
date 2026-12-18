// Compares withdrawal requests with the copy of the Master Plan (order code, model, technician only).
// Labels only: nothing here blocks a withdrawal.
// First Sleepplug order number handled in the app; older plan orders are not "missing".
export const PLAN_START_NUMBER = 13117;
export const PLAN_DAYS = 60;
export const STALE_HOURS = 3;
export const PLAN_STATUS = {
  notFound: 'ไม่พบรหัสใน Master Plan', model: 'รุ่นไม่ตรง', technician: 'ช่างไม่ตรง', special: 'รุ่นพิเศษ ตรวจเอง',
  waiting: 'รอข้อมูลรอบถัดไป', noTechnician: 'แผนยังไม่ระบุช่าง', ok: 'ตรง',
};
export const PROBLEMS = ['notFound', 'model', 'technician', 'special'];

// Plan name -> app family. ข้างเดียว / ตัน are written after the customer's name in the plan, so only the family is compared.
const PLAN_MODELS = {SLP: 'SLP', SLPG: 'SLPG', SLPP: 'SLPP', SLPPRO: 'SLPP'};
const SPECIAL = new Set(['SLPS']);
const appFamily = name => (/pro/i.test(name) ? 'SLPP' : /glow/i.test(name) ? 'SLPG' : 'SLP');
const TECHNICIANS = {'ดาลี่': 'daly', 'โม': 'mo', 'ตาล': 'tan', 'นุ่น': 'noon'};

export function planStatus(r, syncedAt) {
  if (!r.found) return r.similar || Date.parse(r.created_at) <= Date.parse(syncedAt) ? 'notFound' : 'waiting';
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
  if (status === 'model' || status === 'special') return `แอป: ${r.model_name} · แผน: ${r.plan_model || 'ไม่ได้ระบุ'}`;
  if (status === 'technician') return `แอป: ${r.staff_name} · แผน: ${r.plan_technician}`;
  return '';
}
export function buildPlanCheck(data, now = Date.now()) {
  if (!data?.synced_at) return {ready: false, rows: [], counts: {}, missing: []};
  const rows = data.requests.map(r => { const status = planStatus(r, data.synced_at); return {...r, status, detail: planDetail(r, status)}; });
  const counts = Object.fromEntries(Object.keys(PLAN_STATUS).map(k => [k, rows.filter(r => r.status === k).length]));
  return {ready: true, rows, counts, missing: data.missing, stale: now - Date.parse(data.synced_at) > STALE_HOURS * 3600000};
}
