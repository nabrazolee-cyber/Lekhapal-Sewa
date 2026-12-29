import { openDB } from 'idb';
const DB_NAME='lekhapal-offline-v1';
const DB_VERSION=3;
const dbPromise=openDB(DB_NAME,DB_VERSION,{
 upgrade(db){
  if(!db.objectStoreNames.contains('invoiceDrafts')){
   const store=db.createObjectStore('invoiceDrafts',{keyPath:'local_id'});
   store.createIndex('by_business','business_id');
   store.createIndex('by_user','user_id');
  }
  if(!db.objectStoreNames.contains('masterDrafts')){const store=db.createObjectStore('masterDrafts',{keyPath:'local_id'});store.createIndex('by_business','business_id');store.createIndex('by_user','user_id');}
  if(!db.objectStoreNames.contains('voucherDrafts')){const store=db.createObjectStore('voucherDrafts',{keyPath:'local_id'});store.createIndex('by_business','business_id');store.createIndex('by_user','user_id');}
  if(!db.objectStoreNames.contains('snapshots'))db.createObjectStore('snapshots',{keyPath:'business_id'});
 }
});
export async function queueInvoiceDraft(draft){const db=await dbPromise;await db.put('invoiceDrafts',draft);}
export async function getPendingInvoiceDrafts(businessId,userId){
 const db=await dbPromise;const all=await db.getAllFromIndex('invoiceDrafts','by_business',businessId);
 return all.filter(x=>x.user_id===userId).sort((a,b)=>a.queued_at.localeCompare(b.queued_at));
}
export async function removePendingInvoiceDraft(localId){const db=await dbPromise;await db.delete('invoiceDrafts',localId);}
export async function saveBusinessSnapshot(snapshot){const db=await dbPromise;await db.put('snapshots',snapshot);}
export async function getBusinessSnapshot(businessId){const db=await dbPromise;return (await db.get('snapshots',businessId))??null;}

export async function syncQueuedInvoiceDrafts(supabase,userId){
 if(!supabase||!userId||!navigator.onLine)return {synced:0,remaining:0};
 const db=await dbPromise;
 const pending=(await db.getAll('invoiceDrafts')).filter(x=>x.user_id===userId).sort((a,b)=>a.queued_at.localeCompare(b.queued_at));
 let synced=0;
 for(const draft of pending){
  let syncDraft=draft;
  if(!syncDraft.sync_invoice_number){
   const {data:reservedNumber,error:reserveError}=await supabase.rpc('reserve_invoice_number',{
    p_business_id:draft.business_id,p_fiscal_year_id:draft.fiscal_year_id,p_invoice_type:draft.invoice_type
   });
   if(reserveError||!reservedNumber)break;
   syncDraft={...draft,sync_invoice_number:reservedNumber};
   await db.put('invoiceDrafts',syncDraft);
  }
  const {data:existing,error:lookupError}=await supabase.from('invoices')
   .select('id,invoice_type,invoice_date,contact_id,status,subtotal,discount_total,taxable_amount,vat_amount,grand_total,original_invoice_id')
   .eq('business_id',syncDraft.business_id).eq('invoice_type',syncDraft.invoice_type)
   .eq('invoice_number',syncDraft.sync_invoice_number).maybeSingle();
  if(lookupError)break;
  if(existing){
   const sameHeader=existing.invoice_type===syncDraft.invoice_type&&
    existing.invoice_date===syncDraft.invoice_date&&
    existing.contact_id===syncDraft.contact_id&&
    (existing.original_invoice_id||null)===(syncDraft.original_invoice_id||null)&&
    Number(existing.subtotal)===Number(syncDraft.subtotal)&&
    Number(existing.discount_total)===Number(syncDraft.discount_total)&&
    Number(existing.taxable_amount)===Number(syncDraft.taxable_amount)&&
    Number(existing.vat_amount)===Number(syncDraft.vat_amount)&&
    Number(existing.grand_total)===Number(syncDraft.grand_total);
   if(!sameHeader||existing.status==='cancelled')break;
   const {data:existingLines,error:linesLookupError}=await supabase.from('invoice_lines')
    .select('item_id,original_invoice_line_id,description,unit,quantity,rate,discount_amount,vat_rate,line_order')
    .eq('business_id',syncDraft.business_id).eq('invoice_id',existing.id).order('line_order');
   if(linesLookupError)break;
   const expectedLines=[...(syncDraft.lines||[])];
   const sameLines=(existingLines||[]).length===expectedLines.length&&expectedLines.every((line,index)=>{
    const saved=existingLines[index];
    return saved.item_id===(line.item_id||null)&&
     (saved.original_invoice_line_id||null)===(line.original_invoice_line_id||null)&&
     saved.description===line.description&&saved.unit===(line.unit||'pcs')&&
     Number(saved.quantity)===Number(line.quantity)&&Number(saved.rate)===Number(line.rate)&&
     Number(saved.discount_amount)===Number(line.discount_amount||0)&&
     Number(saved.vat_rate)===Number(line.vat_rate||0)&&Number(saved.line_order)===index+1;
   });
   if(!sameLines)break;
   await db.delete('invoiceDrafts',draft.local_id);synced++;continue;
  }
  let syncError=null;
  if(syncDraft.invoice_type==='sales_return'||syncDraft.invoice_type==='purchase_return'){
   const {error}=await supabase.rpc('create_invoice_return_draft',{
    p_business_id:syncDraft.business_id,p_fiscal_year_id:syncDraft.fiscal_year_id,p_invoice_type:syncDraft.invoice_type,
    p_invoice_number:syncDraft.sync_invoice_number,p_invoice_date:syncDraft.invoice_date,p_contact_id:syncDraft.contact_id,
    p_narration:syncDraft.narration,p_lines:syncDraft.lines,p_original_invoice_id:syncDraft.original_invoice_id
   });
   syncError=error;
  }else{
   const {error}=await supabase.rpc('create_invoice_draft',{
    p_business_id:syncDraft.business_id,p_fiscal_year_id:syncDraft.fiscal_year_id,p_invoice_type:syncDraft.invoice_type,
    p_invoice_number:syncDraft.sync_invoice_number,p_invoice_date:syncDraft.invoice_date,p_contact_id:syncDraft.contact_id,
    p_narration:syncDraft.narration,p_lines:syncDraft.lines
   });
   syncError=error;
  }
  if(syncError)break;
  await db.delete('invoiceDrafts',draft.local_id);synced++;
 }
 const remaining=(await db.getAll('invoiceDrafts')).filter(x=>x.user_id===userId).length;
 return {synced,remaining};
}

export async function queueVoucherDraft(draft){const db=await dbPromise;await db.put('voucherDrafts',draft);}
export async function getPendingVoucherDrafts(businessId,userId){const db=await dbPromise;return (await db.getAllFromIndex('voucherDrafts','by_business',businessId)).filter(x=>x.user_id===userId).sort((a,b)=>a.queued_at.localeCompare(b.queued_at));}
export async function removePendingVoucherDraft(localId){const db=await dbPromise;await db.delete('voucherDrafts',localId);}
export async function syncQueuedVoucherDrafts(supabase,userId){
 if(!supabase||!userId||!navigator.onLine)return {synced:0,remaining:0};
 const db=await dbPromise;const pending=(await db.getAll('voucherDrafts')).filter(x=>x.user_id===userId).sort((a,b)=>a.queued_at.localeCompare(b.queued_at));let synced=0;
 for(const draft of pending){
  const {data:existing,error:lookupError}=await supabase.from('vouchers').select('id,status,fiscal_year_id,voucher_type,voucher_date,total_debit,total_credit').eq('business_id',draft.business_id).eq('voucher_number',draft.voucher_number).maybeSingle();
  if(lookupError)break;
  const amount=Number(draft.amount);
  let voucherId=existing?.id;
  if(existing&&(
   existing.fiscal_year_id!==draft.fiscal_year_id||
   existing.voucher_type!==draft.voucher_type||
   existing.voucher_date!==draft.voucher_date||
   Number(existing.total_debit)!==amount||
   Number(existing.total_credit)!==amount
  ))break;
  if(!voucherId){
   const {data:head,error:headError}=await supabase.from('vouchers').insert({
    business_id:draft.business_id,fiscal_year_id:draft.fiscal_year_id,voucher_number:draft.voucher_number,
    voucher_type:draft.voucher_type,voucher_date:draft.voucher_date,narration:draft.narration||null,
    status:'draft',total_debit:amount,total_credit:amount
   }).select('id').single();
   if(headError)break;
   voucherId=head.id;
  }
  const {data:existingLines,error:existingLinesError}=await supabase.from('voucher_lines').select('id,account_id,contact_id,debit,credit,line_order').eq('voucher_id',voucherId);
  if(existingLinesError)break;
  const matchesDraft=lines=>lines.length===2&&
   lines.some(x=>x.line_order===1&&x.account_id===draft.debit_account&&
    (x.contact_id||null)===(draft.contact_id||null)&&Number(x.debit)===amount&&Number(x.credit)===0)&&
   lines.some(x=>x.line_order===2&&x.account_id===draft.credit_account&&
    (x.contact_id||null)===(draft.contact_id||null)&&Number(x.credit)===amount&&Number(x.debit)===0);
  if(!existingLines?.length){
   if(existing?.status==='posted')break;
   const lines=[
    {voucher_id:voucherId,business_id:draft.business_id,account_id:draft.debit_account,contact_id:draft.contact_id||null,debit:amount,credit:0,line_order:1,description:draft.narration||null},
    {voucher_id:voucherId,business_id:draft.business_id,account_id:draft.credit_account,contact_id:draft.contact_id||null,debit:0,credit:amount,line_order:2,description:draft.narration||null}
   ];
   const {error:lineError}=await supabase.from('voucher_lines').insert(lines);
   if(lineError)break;
  }else if(!matchesDraft(existingLines))break;
  if(existing?.status==='posted'){
   await db.delete('voucherDrafts',draft.local_id);synced++;continue;
  }
  const {data:posted,error:postError}=await supabase.from('vouchers').update({status:'posted'}).eq('id',voucherId).eq('business_id',draft.business_id).eq('status','draft').select('id').maybeSingle();
  if(postError||(!posted&&existing?.status!=='posted'))break;
  await db.delete('voucherDrafts',draft.local_id);synced++;
 }
 const remaining=(await db.getAll('voucherDrafts')).filter(x=>x.user_id===userId).length;
 return {synced,remaining};
}

export async function queueMasterDraft(draft){const db=await dbPromise;await db.put('masterDrafts',draft);}
export async function syncQueuedMasterDrafts(supabase,userId){
 if(!supabase||!userId||!navigator.onLine)return {synced:0,remaining:0};
 const allowed=['accounts','contacts','items'];
 const db=await dbPromise;const pending=(await db.getAll('masterDrafts')).filter(x=>x.user_id===userId).sort((a,b)=>a.queued_at.localeCompare(b.queued_at));let synced=0;
 for(const draft of pending){
  if(!allowed.includes(draft.table))continue;
  const {data:existing,error:lookupError}=await supabase.from(draft.table).select('id').eq('id',draft.payload.id).maybeSingle();
  if(lookupError)continue;
  if(!existing){
   const {error}=await supabase.from(draft.table).insert(draft.payload);
   if(error)continue;
  }
  await db.delete('masterDrafts',draft.local_id);synced++;
 }
 const remaining=(await db.getAll('masterDrafts')).filter(x=>x.user_id===userId).length;
 return {synced,remaining};
}
