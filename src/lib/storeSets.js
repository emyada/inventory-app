// Recipes of every finished set the storefront has handled, so the report can break sets into pieces.
// Uses today's recipe. A set without a recipe keeps an empty list and is flagged in the workbook.
export async function loadSetRecipes(api, loadBom, storeItems) {
  const sets = (storeItems || []).filter(r => r.item_kind === 'model');
  if (!sets.length) return new Map();
  const [materials, boms] = await Promise.all([api.list_materials({include_inactive: true}), Promise.all(sets.map(s => loadBom(s.item_id)))]);
  const byId = new Map(materials.map(m => [m.id, m]));
  return new Map(sets.map((s, i) => [s.item_id, boms[i].map(line => {
    const m = byId.get(line.material_id);
    if (!m) throw new Error('ไม่พบวัตถุดิบในสูตรของชุด ' + s.name);
    return {material_id: m.id, name: m.name, unit: m.unit, qty: Number(line.qty)};
  })]));
}

// Storefront pieces per material on the report end date: loose parts, and parts inside finished sets
// (sets x today's recipe). material id -> {loose, inSets}.
export function storefrontPieces(storeItems, recipes) {
  const out = new Map(), r6 = v => Math.round(v * 1e6) / 1e6;
  const add = (id, key, qty) => { if (!qty) return; const cur = out.get(id) || {loose: 0, inSets: 0}; cur[key] = r6(cur[key] + qty); out.set(id, cur); };
  for (const it of storeItems || []) {
    const qty = Number(it.closing ?? 0);
    if (it.item_kind === 'material') add(it.item_id, 'loose', qty);
    else for (const b of recipes.get(it.item_id) || []) add(b.material_id, 'inSets', b.qty * qty);
  }
  return out;
}
