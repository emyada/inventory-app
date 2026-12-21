import React, {useEffect, useState} from 'react';
import {PLAN_CATEGORIES, ciemEntryCheck, entryCheck, modelForFamily} from '../lib/planCheck.js';
import {previewReference} from '../lib/requestReferences.js';

const WAIT = 4000;   // never hold a withdrawal longer than this because of the plan

// Looks up the typed orders in the Master Plan copy. If the plan cannot be read, withdrawals go on as usual.
export function usePlanEntry(api, {model, role, staffName, refs}) {
  const active = PLAN_CATEGORIES.includes(model?.category) && typeof api.plan_lookup === 'function';
  const codes = active ? [...new Set(refs.flatMap(r => { try { return [previewReference(model, r).canonical.toUpperCase()]; } catch { return []; } }))].filter(c => /^[A-Z]{0,6}\d{1,6}$/.test(c)).slice(0, 100) : [];
  const key = codes.join(','), category = model?.category, stateKey = `${category}|${key}`;
  const [state, setState] = useState({key: '', data: null});
  const [ack, setAck] = useState('');
  useEffect(() => {
    if (!key) return;
    let live = true, limit;
    const done = data => { if (live) { live = false; setState({key: stateKey, data}); } };
    const timer = setTimeout(() => {
      limit = setTimeout(() => done(null), WAIT);
      api.plan_lookup({category, codes: key.split(',')}).then(done, () => done(null));
    }, 400);
    return () => { live = false; clearTimeout(timer); clearTimeout(limit); };
  }, [api, key, category, stateKey]);
  if (!key) return {active: false};
  if (state.key !== stateKey) return {active: true, checking: true, items: []};
  if (state.data && !state.data.synced_at) return {active: false};   // this product's plan copy is not set up yet
  if (!state.data?.synced_at) return {active: true, unavailable: true, items: []};
  const check = category === 'CIEM' ? ciemEntryCheck : entryCheck;
  const items = state.data.codes.map(hit => check({code: hit.code, modelName: model.name, staffName, role}, hit)).sort((a, b) => codes.indexOf(a.code) - codes.indexOf(b.code));
  const blocked = items.some(i => i.level === 'blocked'), problems = items.some(i => i.level === 'problem');
  const ackKey = `${key}|${model.id}`, acknowledged = ack === ackKey;
  return {active: true, items, blocked, problems, acknowledged, setAcknowledged: v => setAck(v ? ackKey : ''),
    problem: blocked ? 'มีเลขที่เบิกไปแล้ว แก้เลขก่อนส่ง' : problems && !acknowledged ? 'เลขไม่ตรงกับแผน แก้ให้ตรง หรือติ๊กยืนยันก่อนเบิก' : ''};
}

export function PlanEntryNotice({plan, models, onSwitch}) {
  if (!plan.active || plan.checking) return null;
  if (plan.unavailable) return <p className="inv-muted">ตรวจกับแผนไม่ได้ตอนนี้ เบิกได้ตามปกติ</p>;
  const bad = plan.items.filter(i => i.level !== 'ok'), good = plan.items.filter(i => i.level === 'ok');
  const many = plan.items.length > 1;
  return <div aria-live="polite">
    {good.length > 0 && <p className="plan-ok">✓ {many ? `ตรงกับแผน ${good.length} ออเดอร์` : `${good[0].code} ${good[0].text}`}</p>}
    {bad.length > 0 && <div className={'plan-warn' + (plan.blocked ? ' blocked' : '')} role="alert">
      {bad.map(i => {
        const target = !onSwitch ? null : i.family ? modelForFamily(models, i.family) : i.target ? models.find(m => m.is_active !== false && m.name.toLowerCase() === i.target.toLowerCase()) || null : null;
        return <div key={i.code}><p><strong>{i.code}</strong> {i.text}</p>{target && <button type="button" onClick={() => onSwitch(target)}>เปลี่ยนเป็น {target.name}</button>}</div>;
      })}
      {!plan.blocked && <label><input type="checkbox" checked={plan.acknowledged} onChange={e => plan.setAcknowledged(e.target.checked)}/> ตรวจแล้ว ยืนยันว่าถูกต้อง</label>}
    </div>}
  </div>;
}
