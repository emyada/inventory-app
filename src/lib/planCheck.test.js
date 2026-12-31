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
test('cancelled orders are listed week by week (folded), with a hint to check them', () => {
  const src = readFileSync('src/components/PlanCheckPanel.jsx', 'utf8');
  assert.match(src, /weekCancelled = check\.cancelled\.filter\(m => m\.finished_on >= week\.from && m\.finished_on <= week\.to\)/);
  assert.match(src, /<summary>ไม่นับออเดอร์ที่ถือว่ายกเลิก \{weekCancelled\.length\}[^<]*ลืมใส่ชื่อ'\}<\/summary>/);
});

import {ciemEntryCheck, ciemExpected, ciemLacks} from './planCheck.js';
test('CIEM: plan model -> app model; _LFE takes the Lifestyle package; new models follow the pattern', () => {
  assert.equal(ciemExpected('OCL', 'driver'), 'OCL-Driver');
  assert.equal(ciemExpected(' ocl_lfe ', 'driver'), 'OCL-Driver');
  assert.equal(ciemExpected('MRA', 'package'), 'Package-CIEM');
  assert.equal(ciemExpected('MRA_LFE', 'package'), 'Package-LifestyleCIEM');
  assert.equal(ciemExpected('ABC', 'driver'), 'ABC-Driver');
  assert.equal(ciemExpected('', 'driver'), null);
  assert.equal(ciemExpected('OCL', null), null);
});
test('CIEM entry: number decides, Package allowed after Driver, same kind twice blocked, no technician check', () => {
  const plan = {code: 'CA918', model: 'OCL_LFE', technician: 'Done!', finished_on: '2026-12-10'};
  const driver = {order_ref: 'CA918', model_name: 'OCL-Driver', staff_name: 'Golf'};
  const ok = (code, modelName, hit) => ciemEntryCheck({code, modelName}, {similar: [], withdrawn_all: [], ...hit});
  assert.equal(ok('CA918', 'OCL-Driver', {found: true, ...plan}).level, 'ok');
  assert.deepEqual(ok('918', 'OCL-Driver', {found: false, similar: [plan]}), {code: '918', level: 'ok', text: 'ตรงกับแผน (ในแผนเป็น CA918)'});
  assert.equal(ok('CA918', 'Package-LifestyleCIEM', {found: true, ...plan, withdrawn_all: [driver]}).level, 'ok');
  const wrongPack = ok('CA918', 'Package-CIEM', {found: true, ...plan, withdrawn_all: [driver]});
  assert.equal(wrongPack.level, 'problem'); assert.equal(wrongPack.target, 'Package-LifestyleCIEM');
  assert.equal(ok('CA918', 'MRA-Driver', {found: true, ...plan}).target, 'OCL-Driver');
  assert.equal(ok('CA918', 'OCL-Driver', {found: true, ...plan, withdrawn_all: [driver]}).level, 'blocked');
  assert.equal(ok('CA999', 'OCL-Driver', {found: false}).level, 'problem');
  assert.match(ok('CA918', 'OCL-Driver', {found: true, ...plan, technician: 'Cancel'}).text, /Cancel/);
  assert.equal(ok('CA918', 'OCL-Driver', {found: true, ...plan, model: 'แบบพิเศษ'}).level, 'problem');
});
test('CIEM panel: requests by model, missing lists what is still to withdraw, cancelled status kept apart', () => {
  const data = {synced_at: at, requests: [
    {order_ref: 'CA918', model_name: 'OCL-Driver', created_at: at, found: true, plan_model: 'OCL', plan_technician: 'Done!'},
    {order_ref: '930', model_name: 'Package-CIEM', created_at: at, found: false, same_number: {code: 'NA930', model: 'MRA_LFE', technician: ''}},
    {order_ref: 'X1', model_name: 'OCL-Driver', created_at: at, found: false, same_number: null}],
    missing: [{code: 'N950', model: 'PLX', technician: '', finished_on: '2026-12-15', driver: false, package: false},
      {code: 'N951', model: 'GIA', technician: 'ยกเลิก', finished_on: '2026-12-16', driver: false, package: false},
      {code: 'N900', model: 'GIA', technician: '', finished_on: '2026-11-20', driver: true, package: false}]};
  const c = buildPlanCheck(data, Date.parse(at), 'CIEM');
  assert.deepEqual(c.rows.map(r => r.status), ['ok', 'model', 'notFound']);
  assert.match(c.rows[1].detail, /ควรเป็น Package-LifestyleCIEM/);
  assert.deepEqual(c.missing.map(m => [m.code, ciemLacks(m)]), [['N950', 'Driver และ แพ็กเกจ']]);
  assert.deepEqual(c.cancelled.map(m => m.code), ['N951']);
  assert.equal(buildPlanCheck({synced_at: null}, Date.now(), 'CIEM').ready, false);
});

test('CIEM: assembled without a Driver is listed from December on, cancelled status left out', () => {
  const a = (code, assembled_on, technician = '') => ({code, model: 'OCL', technician, assembled_on});
  const c = buildPlanCheck({synced_at: at, requests: [], missing: [], assembled: [a('N950', '2026-12-18'), a('N900', '2026-11-28'), a('N951', '2026-12-18', 'Cancel')]}, Date.parse(at), 'CIEM');
  assert.deepEqual(c.assembled.map(m => m.code), ['N950']);
  assert.deepEqual(buildPlanCheck({synced_at: at, requests: [], missing: []}, Date.parse(at), 'CIEM').assembled, []);
});

test('CIEM: a Driver with a note after it ("MRA-Driver (ข้างเดียว)") counts as that model\'s Driver', () => {
  const plan = {code: 'N942', model: 'MRA', technician: '', finished_on: null};
  const hit = extra => ({found: true, similar: [], withdrawn_all: [], ...plan, ...extra});
  assert.equal(ciemEntryCheck({code: 'N942', modelName: 'MRA-Driver (ข้างเดียว)'}, hit()).level, 'ok');
  assert.equal(ciemEntryCheck({code: 'N942', modelName: 'OCL-Driver (ข้างเดียว)'}, hit()).target, 'MRA-Driver');
  assert.equal(ciemEntryCheck({code: 'N942', modelName: 'MRA-Driver (ข้างเดียว)'}, hit({withdrawn_all: [{order_ref: 'N942', model_name: 'MRA-Driver', staff_name: 'Golf'}]})).level, 'blocked');
  assert.equal(ciemEntryCheck({code: 'N942', modelName: 'MRA-Driver'}, hit({withdrawn_all: [{order_ref: 'N942', model_name: 'MRA-Driver (ข้างเดียว)', staff_name: 'Mie'}]})).level, 'blocked');
  assert.equal(ciemEntryCheck({code: 'N942', modelName: 'MRA-Drivers'}, hit()).level, 'problem');
  const c = buildPlanCheck({synced_at: at, missing: [], requests: [{order_ref: 'N942', model_name: 'MRA-Driver (ข้างเดียว)', created_at: at, found: true, plan_model: 'MRA', plan_technician: ''}]}, Date.parse(at), 'CIEM');
  assert.equal(c.rows[0].status, 'ok');
});
