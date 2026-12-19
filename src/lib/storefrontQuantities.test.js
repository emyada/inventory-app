import test from 'node:test';
import assert from 'node:assert/strict';
import {loadStorefrontQuantities} from './lowStock.js';
test('storefront quantities: loose parts and sets x recipe, added over several sets', async () => {
  const api = {combined_balance: async () => ({materials: [{material_id: 'box', store_qty: '25'}, {material_id: 'x', store_qty: 0}], store_sets: [{model_id: 'music', store_sets: '38'}, {model_id: 'auris', store_sets: 134}, {model_id: 'music2', store_sets: 1}]})};
  const boms = {music: [{material_id: 'dm20', qty: '2'}], auris: [{material_id: 'auris', qty: 1}], music2: [{material_id: 'dm20', qty: 2}, {material_id: 'box', qty: 1}]};
  const q = await loadStorefrontQuantities(api, async id => boms[id]);
  assert.deepEqual(Object.fromEntries(q), {box: {loose: 25, inSets: 1}, dm20: {loose: 0, inSets: 78}, auris: {loose: 0, inSets: 134}});
});
