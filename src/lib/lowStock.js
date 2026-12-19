// Derived only from authorized material reads; never supplies a default threshold.
function validNumber(value) {
  if ((typeof value !== 'number' && typeof value !== 'string') || String(value).trim()==='') return null;
  const number=Number(value);
  return Number.isFinite(number)&&number>=0?number:null;
}
export function stockAlert(material) {
  const quantity=validNumber(material.qty),threshold=validNumber(material.low_stock_threshold);
  const status=quantity===null?'unknown':quantity===0?'out':threshold===null?'unconfigured':quantity<=threshold?'low':'ok';
  return {status,quantity,threshold,affected:status==='out'||status==='low'};
}
export function stockSummary(materials) {
  const active=materials.filter(m=>m.is_active);
  return {affected:active.filter(m=>stockAlert(m).affected),out:active.filter(m=>stockAlert(m).status==='out').length,
    low:active.filter(m=>stockAlert(m).status==='low').length,unconfigured:active.filter(m=>stockAlert(m).threshold===null).length};
}

// How much of each material sits at the storefront: loose spare parts, and inside finished sets (sets x recipe).
// Shown beside the main-store balance only; it never changes the low-stock level.
export function storefrontQuantities(combined, boms) {
  const result=new Map();const add=(id,key,qty)=>{if(!(qty>0))return;const row=result.get(id)||{loose:0,inSets:0};row[key]=Math.round((row[key]+qty)*1e6)/1e6;result.set(id,row);};
  for(const m of combined?.materials||[])add(m.material_id,'loose',Number(m.store_qty));
  for(const s of combined?.store_sets||[])for(const line of boms.get(s.model_id)||[])add(line.material_id,'inSets',Number(s.store_sets)*Number(line.qty));
  return result;
}
export async function loadStorefrontQuantities(api, loadBom) {
  const combined=await api.combined_balance();
  const boms=new Map(await Promise.all((combined?.store_sets||[]).map(async s=>[s.model_id,await loadBom(s.model_id)])));
  return storefrontQuantities(combined,boms);
}
