import { assertInventoryMutation } from './inventoryEnvironment.js';
import { rpcData } from './inventoryFailure.js';
import { createInventoryOperation } from './inventoryOperation.js';

// Exact named RPC parameters; omitted optional arguments use database defaults.
export const mutationParameters = Object.freeze({
  create_material: 'name unit low_stock_threshold initial_qty reason requires_picking',
  update_material: 'material_id name unit low_stock_threshold requires_picking',
  set_material_active: 'material_id is_active reason',
  receive_purchase: 'material_id quantity reference note',
  receive_purchase_v21: 'material_id quantity supplier_source document_type po_number invoice_number note',
  receive_purchase_batch: 'lines supplier_source document_type po_number invoice_number document_date note',
  stocktake: 'material_id counted_qty reason expected_version',
  create_request: 'model_id order_ref repair_spec',
  create_request_v2: 'model_id order_ref repair_spec work_mode',
  set_model_prefix: 'model_id prefix expected_revision reason',
  set_model_settings: 'model_id prefix is_package expected_revision reason',
  confirm_pick: 'items',
  cancel_request: 'transaction_id reason legacy_return_verified',
  close_not_completed: 'transaction_id reason returns',
  issue_finished: 'packing_request_id quantity reference note',
  save_model: 'model_id name category bom',
  save_model_audited: 'model_id name category bom reason expected_bom',
  set_model_active: 'model_id is_active reason',
  store_transfer: 'lines note',
  store_return: 'lines note',
  submit_feedback: 'message category page context',
  resolve_feedback: 'feedback_id done',
  store_set_min: 'item_kind item_id min_qty',
  store_set_order: 'items',
  store_create_sale: 'tag lines reason other',
  store_add_sale_lines: 'sale_id lines reason',
  store_cancel_sale: 'sale_id reason',
  store_set_sale_tag: 'sale_id tag other',
  store_save_channel: 'code name color prefix digits with_date with_seq',
  store_channel_action: 'code action',
  store_set_pin: 'material_id pinned',
  store_adjust: 'item_kind item_id counted_qty reason',
});
export const readParameters = Object.freeze({
  bom_history: 'model_id',
  request_policy: '',
  request_reference_settings: '',
  reference_history: 'reference category',
  ciem_reference_peers: 'reference',
  get_operation_result: 'operation_id',
  purchase_category_usage_report: 'date_from date_to after_sequence cutoff_sequence limit',
  list_finished_stock: '',
  finished_balance_report: 'date_from date_to timezone',
  list_materials: 'include_inactive',
  list_my_requests: 'after_at after_id limit',
  list_pick_queue: 'after_at after_id limit',
  balance_report: 'date_from date_to timezone',
  list_movements: 'material_id from to after_sequence cutoff_sequence limit',
  store_list_stock: '',
  store_list_main_items: '',
  store_list_sales: 'date_from date_to timezone limit',
  store_report: 'date_from date_to timezone',
  store_list_transfers: 'date_from date_to timezone limit',
  store_list_order: '',
  store_list_channels: '',
  list_feedback: 'status limit',
  combined_balance: '',
  plan_check: 'category days start_number',
  plan_lookup: 'category codes',
});
function parameters(allowed, input) {
  if (!input || Array.isArray(input) || typeof input !== 'object') throw new Error('RPC input must be an object');
  const keys = allowed.split(' ').filter(Boolean);
  for (const key of Object.keys(input)) {
    if (!keys.includes(key)) throw new Error(`Unsupported RPC parameter: ${key}`);
  }
  return Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)
    .map(([key, value]) => [`p_${key}`, value]));
}
export function createInventoryApi(client, { uuid, operationStore, mutationsEnabled = false, assertAccess = () => {} } = {}) {
  async function call(name, args) {
    assertAccess();
    if(Object.hasOwn(mutationParameters,name))assertInventoryMutation(mutationsEnabled);
    const result = await client.rpc(`inventory_${name}`, args);
    return rpcData(result,{mutation:Object.hasOwn(mutationParameters,name)});
  }
  const api = {};
  // Separate read-only reporting contract; existing inventory RPCs stay unchanged.
  api.reporting_read_evidence = (args) => {
    assertAccess();
    return client.rpc('reporting_read_evidence_v1', args);
  };
  for (const [name, allowed] of Object.entries(mutationParameters)) {
    // Preparing is local only. execute()/retry() is the sole network entry point.
    api[name] = (input, { intentKey = name } = {}) => {
      assertAccess();assertInventoryMutation(mutationsEnabled);
      return createInventoryOperation(
      (id, args) => call(name, { ...args, p_operation_id: id }), parameters(allowed, input), uuid,
      { store: operationStore, intentKey: `${name}:${intentKey}` });
    };
  }
  for (const [name, allowed] of Object.entries(readParameters)) {
    api[name] = (input = {}) => call(name, parameters(allowed, input));
  }
  return Object.freeze(api);
}
