import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildPlanCheck, planDetail, planStatus} from './planCheck.js';
const at = '2026-12-18T10:00:00Z';
const r = (over = {}) => ({order_ref: 'Z14000', model_name: 'Sleepplug', staff_name: 'Mo', created_at: '2026-12-18T03:00:00Z', found: true, plan_model: 'SLP', plan_technician: 'โม', similar: null, ...over});
test('model families, one-sided/solid variants, PRO spellings and special models', () => {
  for (const [plan, app] of [['SLP', 'Sleepplug-ข้างเดียว'], ['SLP', 'Sleepplug-ตัน'], ['SLPG', 'Sleepplug Glow ตัน'], ['SLPG', 'Sleepplug-Glow-ข้างเดียว'], ['SLPP', 'Sleepplug PRO'], ['SLPPRO', 'Sleepplug PRO (เฉพาะตัว)']]) assert.equal(planStatus(r({plan_model: plan, model_name: app}), at), 'ok', plan + app);
  assert.equal(planStatus(r({plan_model: 'SLPG'}), at), 'model');
  assert.equal(planStatus(r({plan_model: 'LFP'}), at), 'model');
  assert.equal(planStatus(r({plan_model: ''}), at), 'model');
  assert.equal(planStatus(r({plan_model: 'SLPS'}), at), 'special');
});
test('technician names match across languages and letter case; blank and other are not errors', () => {
  for (const [plan, app] of [['โม', 'mo'], ['ดาลี่', 'Daly'], ['ตาล', 'tan'], ['นุ่น', 'Noon'], ['อื่นๆ', 'Golf']]) assert.equal(planStatus(r({plan_technician: plan, staff_name: app}), at), 'ok');
  assert.equal(planStatus(r({plan_technician: 'ตาล'}), at), 'technician');
  assert.equal(planStatus(r({plan_technician: ''}), at), 'noTechnician');
});
test('unknown code: wrong prefix is named at once; a request newer than the copy waits', () => {
  const wrong = r({found: false, similar: 'ZG14000'});
  assert.equal(planStatus(wrong, at), 'notFound'); assert.match(planDetail(wrong, 'notFound'), /ZG14000/);
  assert.equal(planStatus(r({found: false}), at), 'notFound');
  assert.equal(planStatus(r({found: false, created_at: '2026-12-18T10:30:00Z'}), at), 'waiting');
});
test('an old copy is reported as stale; no copy yet is not an error', () => {
  const data = {synced_at: at, requests: [r()], missing: []};
  assert.equal(buildPlanCheck(data, Date.parse('2026-12-18T12:00:00Z')).stale, false);
  assert.equal(buildPlanCheck(data, Date.parse('2026-12-18T14:00:00Z')).stale, true);
  assert.equal(buildPlanCheck({synced_at: null, requests: [], missing: []}).ready, false);
});
test('entry check: right, wrong model with a switch target, other technician, unknown, already withdrawn', async () => {
  const {entryCheck, modelForFamily, planWeek} = await import('./planCheck.js');
  const me = {code: 'Z14000', modelName: 'Sleepplug', staffName: 'Mo', role: 'staff'};
  const hit = {found: true, model: 'SLP', technician: 'โม', similar: [], withdrawn: null};
  assert.equal(entryCheck(me, hit).level, 'ok');
  assert.equal(entryCheck(me, {...hit, technician: ''}).level, 'ok');
  const glow = entryCheck(me, {...hit, found: false, similar: [{code: 'ZG14000', model: 'SLPG', technician: 'โม'}]});
  assert.equal(glow.level, 'problem'); assert.equal(glow.family, 'SLPG'); assert.match(glow.text, /Glow \(ZG14000\)/);
  const models = ['Sleepplug-Glow-ข้างเดียว', 'Sleepplug Glow ตัน', 'Sleepplug Glow', 'Sleepplug'].map((name, id) => ({id, name, category: 'Sleepplug'}));
  assert.equal(modelForFamily(models, glow.family).name, 'Sleepplug Glow');
  assert.match(entryCheck(me, {...hit, technician: 'นุ่น'}).text, /นุ่น/);
  assert.equal(entryCheck({...me, role: 'admin', staffName: 'Mie'}, {...hit, technician: 'นุ่น'}).level, 'ok');
  assert.equal(entryCheck(me, {...hit, found: false}).level, 'problem');
  assert.equal(entryCheck(me, {...hit, withdrawn: {order_ref: 'Z14000', staff_name: 'Noon'}}).level, 'blocked');
  assert.deepEqual(planWeek(0, Date.parse('2026-12-20T16:59:00Z')), {from: '2026-12-14', to: '2026-12-20'});
  assert.deepEqual(planWeek(0, Date.parse('2026-12-20T17:00:00Z')), {from: '2026-12-21', to: '2026-12-27'});
});
test('missing work leaves out cancelled orders (finished, no technician) and work finished before the app', () => {
  const m = (code, technician, finished_on) => ({code, model: 'SLP', technician, finished_on});
  const c = buildPlanCheck({synced_at: at, requests: [], missing: [m('Z1', 'โม', '2026-12-12'), m('Z2', '', '2026-12-12'), m('Z3', ' ', '2026-12-01'), m('Z4', 'โม', '2026-11-30'), m('Z5', '', '2026-11-30'), m('Z6', 'นุ่น', null)]});
  assert.deepEqual(c.missing.map(x => x.code), ['Z1', 'Z6']);
  assert.deepEqual(c.cancelled.map(x => x.code), ['Z2', 'Z3']);
});
test('a cancelled order is warned about before withdrawal and in the queue, also for the head', async () => {
  const {entryCheck} = await import('./planCheck.js');
  const hit = {found: true, model: 'SLP', technician: '', finished_on: '2026-11-21', similar: [], withdrawn: null};
  for (const role of ['staff', 'admin']) { const c = entryCheck({code: 'Z13535', modelName: 'Sleepplug', staffName: 'Mo', role}, hit); assert.equal(c.level, 'problem'); assert.match(c.text, /ยกเลิก/); }
  assert.equal(entryCheck({code: 'Z1', modelName: 'Sleepplug', staffName: 'Mo', role: 'staff'}, {...hit, finished_on: null}).level, 'ok');
  assert.equal(entryCheck({code: 'Z1', modelName: 'Sleepplug', staffName: 'Mo', role: 'staff'}, {...hit, technician: 'โม'}).level, 'ok');
  assert.equal(planStatus(r({plan_technician: '', finished_on: '2026-11-21'}), at), 'cancelled');
});
test('cancelled orders are warned about week by week, not folded away', () => {
  const src = readFileSync('src/components/PlanCheckPanel.jsx', 'utf8');
  assert.match(src, /weekCancelled = check\.cancelled\.filter\(m => m\.finished_on >= week\.from && m\.finished_on <= week\.to\)/);
  assert.match(src, /className="plan-cancelled"/);
  assert.doesNotMatch(src, /<details[^>]*><summary>ไม่นับออเดอร์ที่ถือว่ายกเลิก/);
});
