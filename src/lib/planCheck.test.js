import test from 'node:test';
import assert from 'node:assert/strict';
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
