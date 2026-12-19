import {test} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';
import {readFileSync} from 'node:fs';
// Entire UI module graph is compiled, but authentication/network are unavailable.
test('offline component render: role navigation, report detail and modal contracts',async()=>{
 const originalFetch=globalThis.fetch;let network=0;globalThis.fetch=()=>{network++;throw new Error('Network forbidden in component test');};
 // Keep linked pnpm CommonJS packages external to Vite's ESM SSR evaluator.
 const server=await createServer({configFile:false,envDir:false,resolve:{preserveSymlinks:true},ssr:{external:['react','react-dom','lucide-react']},server:{middlewareMode:true,hmr:false,watch:null},plugins:[{name:'offline-supabase',enforce:'pre',resolveId(id){if(id.endsWith('/supabaseClient.js')||id==='./supabaseClient.js')return '\0offline-supabase';},load(id){if(id==='\0offline-supabase')return 'export const supabase=null;';}}]});
 try {
  const {default:Workspace}=await server.ssrLoadModule('/src/views/InventoryV2.jsx');
  for(const role of ['admin','staff','purchasing']){
   const html=renderToStaticMarkup(React.createElement(Workspace,{role,profile:{id:'offline',full_name:'Test user'},api:{},signOut:()=>{}}));
   assert.ok(html.includes('Test user'));assert.ok(html.includes('inv-bottom'));
   const nav=html.slice(html.lastIndexOf('<nav'));assert.equal((nav.match(/<button/g)||[]).length,role==='admin'?5:2);
  }
  const {OrderChips}=await server.ssrLoadModule('/src/components/OrderChips.jsx');
  const chips=renderToStaticMarkup(React.createElement(OrderChips,{values:['SLP-01','SLP-02'],draft:'',reviewed:false,onChange:()=>{},onDraftChange:()=>{},onReviewedChange:()=>{}}));
  assert.ok(chips.includes('Remove SLP-01'));assert.ok(chips.includes('Remove SLP-02'));assert.ok(chips.includes('enterKeyHint="done"'));assert.ok(chips.includes('type="checkbox"'));assert.ok(!chips.includes('<textarea'));
  const {ReportTable}=await server.ssrLoadModule('/src/components/InventoryReports.jsx');
  const {InventoryCategoryCards}=await server.ssrLoadModule('/src/components/InventoryCategoryCards.jsx');
  const reportSource=readFileSync(new URL('./InventoryReports.jsx',import.meta.url),'utf8');
  assert.match(reportSource,/tab==='dashboard'&&<InventoryCategoryCards/);
  assert.doesNotMatch(reportSource,/CanonicalReports/);
  const emptyReport={requests:[],movements:[],balances:[],categoryUsage:[]};
  for(const role of ['admin','purchasing']) {
   const cards=renderToStaticMarkup(React.createElement(InventoryCategoryCards,{data:emptyReport,role,from:'2026-10-01',to:'2026-10-31',Table:ReportTable}));
   assert.ok(cards.includes('สรุปหมวดและรายละเอียด'));assert.ok(cards.includes('สำรวจตามหมวด'));
   assert.ok(cards.includes('CIEM'));assert.ok(cards.includes('Sleepplug'));
   assert.equal(cards.includes('0 คำขอ'),role==='admin');
  }
  const table=renderToStaticMarkup(React.createElement(ReportTable,{rows:[{model_name:'Historical model',required_qty:'0.25'}],columns:[['model_name','Model'],['required_qty','Requirement']]}));
  assert.ok(table.includes('Historical model'));assert.ok(table.includes('0.25'));
  const {InventoryManagementForm}=await server.ssrLoadModule('/src/components/InventoryManagementForm.jsx');
  const {ReceiptFields}=await server.ssrLoadModule('/src/components/InventoryManagementForm.jsx');
  for(const type of ['none','po','invoice','both']){
   const receipt=renderToStaticMarkup(React.createElement(ReceiptFields,{values:{quantity:'1',supplier_source:'Shop',document_type:type,po_number:'PO-123',invoice_number:'INV-456',note:''},change:()=>{}}));
   assert.equal(receipt.includes('value="PO-123"'),['po','both'].includes(type));
   assert.equal(receipt.includes('value="INV-456"'),['invoice','both'].includes(type));
   assert.ok(receipt.includes('Shop'));assert.ok(!receipt.includes('RCV-'));
   assert.ok(receipt.includes('ระบบจะออกเลขเมื่อบันทึก'));
  }

  const form=renderToStaticMarkup(React.createElement(InventoryManagementForm,{task:{kind:'save_model',category:'Universal'},api:{},role:'admin',catalog:{},onClose:()=>{},onSuccess:()=>{}}));
  assert.ok(form.includes('Universal'));assert.ok(form.includes('disabled'));
  const {InventoryExtensionForm}=await server.ssrLoadModule('/src/components/InventoryExtensionForm.jsx');
  const returned=renderToStaticMarkup(React.createElement(InventoryExtensionForm,{task:{kind:'close_not_completed',row:{model_name:'Historical',returnable_lines:[{line_id:'l',returnable_qty:'0.25'}],bom_snapshot:[{line_id:'l',material_name:'Snapshot',unit:'ml'}]}},role:'admin',api:{},onClose:()=>{},onSuccess:()=>{}}));
  assert.ok(returned.includes('Snapshot'));assert.ok(returned.includes('max="0.25"'));assert.ok(returned.includes('value="0.25"'));
  const denied=renderToStaticMarkup(React.createElement(InventoryExtensionForm,{task:{kind:'issue_finished',row:{request_id:'p'}},role:'purchasing',api:{}}));assert.ok(denied.includes('<fieldset disabled=""'));
  const config=renderToStaticMarkup(React.createElement(InventoryManagementForm,{task:{kind:'create_material'},api:{},role:'admin',catalog:{},onClose:()=>{},onSuccess:()=>{}}));
  assert.ok(config.includes('ต้องหยิบ/ยืนยันโดยหัวหน้า'));assert.ok(config.includes('ตัดใช้ตาม BOM อัตโนมัติ'));assert.ok(config.includes('ไม่แก้ BOM Snapshot'));
  const {InventoryWorkflowForm}=await server.ssrLoadModule('/src/components/InventoryWorkflowForm.jsx');
  const mk=(id,qty,auto=false)=>{const lines=[{line_id:id,material_id:auto?'auto':'manual',material_name:auto?'Automatic material':'Manual material',unit:'pcs',qty,requires_picking:!auto,picked:false}];return {id,order_ref:id,model_name:'Model '+id,confirmation_contract:'admin-whole-order-v1',bom_snapshot:lines,lines};};
  const rows=[mk('one',2),mk('two',3),mk('auto',4,true)];
  const props={task:{kind:'pick',rows},api:{list_materials:()=>assert.fail('SSR must not read'),confirm_pick:()=>assert.fail('Render must never submit')},profile:{},onClose:()=>{},onSuccess:()=>{}};
  const pick=renderToStaticMarkup(React.createElement(InventoryWorkflowForm,{...props,role:'admin'}));
  assert.match(pick,/Admin ยืนยันตัดสต็อกต่อออเดอร์/);
  assert.equal((pick.match(/<select/g)||[]).length,1);
  assert.doesNotMatch(pick,/type="checkbox"|<select[^>]*multiple/);
  for(const row of rows)assert.ok(pick.includes(`value="${row.id}"`));
  assert.match(pick,/<button disabled="">ยืนยันทั้งออเดอร์<\/button>/);
  assert.match(pick,/กำลังตรวจยอด/);
  for(const role of ['staff','purchasing']) {
   const deniedPick=renderToStaticMarkup(React.createElement(InventoryWorkflowForm,{...props,role}));
   assert.match(deniedPick,/เฉพาะ Admin/);assert.doesNotMatch(deniedPick,/<select|<button|type="checkbox"/);
  }

  for(const category of ['CIEM','Tactical','Lifestyle','Sleepplug','Universal']){
   const normal=renderToStaticMarkup(React.createElement(InventoryWorkflowForm,{task:{kind:'create',model:{id:'model',name:'Selected',category}},api:{},role:'staff',profile:{},onClose:()=>{},onSuccess:()=>{}}));
   assert.ok(normal.includes('Selected'));assert.ok(!normal.includes('<select'));assert.ok(normal.includes('aria-label="ปิด"'));
   assert.ok(!normal.includes('type="checkbox"'));assert.ok(!normal.includes('ซ่อมและอื่นๆ'));
   assert.equal(normal.includes('เพิ่มหลายออเดอร์พร้อมกัน'),category==='Sleepplug');
   assert.equal(normal.includes('หลายออเดอร์ (รุ่นนี้)'),category!=='Sleepplug');
  }
  const repair=renderToStaticMarkup(React.createElement(InventoryWorkflowForm,{task:{kind:'create',repair:true},api:{},role:'staff',profile:{},onClose:()=>{},onSuccess:()=>{}}));
  assert.ok(repair.includes('ซ่อมและอื่นๆ'));assert.ok(repair.includes('เพิ่มวัตถุดิบ'));assert.ok(!repair.includes('เพิ่มหลายออเดอร์พร้อมกัน'));
  const {RequestsPanel,SupervisorRequests}=await server.ssrLoadModule('/src/components/InventoryWorkspacePanels.jsx');
  const {MaterialsPanel}=await server.ssrLoadModule('/src/components/InventoryWorkspacePanels.jsx');
  for(const role of ['admin','purchasing']) {
   const stock=renderToStaticMarkup(React.createElement(MaterialsPanel,{api:{},role,revision:0,onAction:()=>{}}));
   assert.ok(stock.includes('คลังวัตถุดิบ'));
   assert.ok(stock.includes('เครื่องคำนวณจำลอง Using / Used (ไม่เปลี่ยนสต็อก)'));
   assert.ok(stock.includes('aria-label="เครื่องคำนวณจำลองสต็อก"'));
   assert.ok(stock.includes('Used: ใช้ไปแล้ว ไม่บวกกลับ'));
  }
  const staffStock=renderToStaticMarkup(React.createElement(MaterialsPanel,{api:{},role:'staff',onAction:()=>{}}));
  assert.ok(!staffStock.includes('aria-label="เครื่องคำนวณจำลองสต็อก"'));
  const staffPage=renderToStaticMarkup(React.createElement(RequestsPanel,{api:{},role:'staff',userId:'s',onAction:()=>{}}));
  assert.ok(staffPage.includes('งานที่ยังไม่เสร็จ'));assert.ok(staffPage.includes('ประวัติคำขอ'));assert.ok(!staffPage.includes('<select'));assert.ok(!staffPage.includes('type="date"'));
  const supervisor=renderToStaticMarkup(React.createElement(SupervisorRequests,{api:{},role:'admin',userId:'a',onAction:()=>{}}));
  assert.ok(supervisor.includes('คิวหยิบ'));assert.ok(supervisor.includes('คำขอทั้งหมด'));
  const {ModalHeader,BomEditor,Overflow}=await server.ssrLoadModule('/src/components/InventoryUI.jsx');
  const close=renderToStaticMarkup(React.createElement(ModalHeader,{title:'Edit',busy:true,onClose:()=>{}}));
  assert.ok(close.includes('aria-label="ปิด"'));assert.ok(close.includes('disabled'));
  const bom=renderToStaticMarkup(React.createElement(BomEditor,{materials:[{id:'m',name:'Resin',unit:'ml',is_active:true}],rows:[{material_id:'m',qty:'0.25'}],onChange:()=>{}}));
  assert.equal((bom.match(/<select/g)||[]).length,1);assert.ok(bom.includes('value="0.25"'));assert.ok(bom.includes('นำ Resin ออกจาก BOM'));assert.ok(!bom.includes('เพิ่มบรรทัด'));
  const overflow=renderToStaticMarkup(React.createElement(Overflow,{label:'จัดการ'},React.createElement('button',null,'แก้ไข')));
  assert.ok(overflow.includes('<details'));assert.ok(!overflow.includes(' open'));assert.ok(overflow.includes('aria-label="จัดการ"'));
  const generic=renderToStaticMarkup(React.createElement(InventoryWorkflowForm,{task:{kind:'create'},api:{},role:'staff',profile:{},onClose:()=>{},onSuccess:()=>{}}));assert.ok(generic.includes('<select'));
  const blockedPage=renderToStaticMarkup(React.createElement(RequestsPanel,{api:{},role:'staff',userId:'s',createBlocked:true,onAction:()=>{}}));
  assert.ok(blockedPage.includes('<button disabled="">ยื่นคำขอเบิก</button>'));
  const {RequestPolicySwitch}=await server.ssrLoadModule('/src/components/InventoryRequestPolicy.jsx');
  const switchHtml=renderToStaticMarkup(React.createElement(RequestPolicySwitch,{policy:{employee_requests_enabled:false,revision:1},onChanged:()=>{}}));
  assert.ok(switchHtml.includes('aria-label="รับคำขอใหม่จากพนักงาน"'));assert.ok(switchHtml.includes('inv-hdr-dot off'));
  assert.equal(network,0);
 }finally{await server.close();globalThis.fetch=originalFetch;}
});
