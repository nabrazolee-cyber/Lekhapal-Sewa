import { useCallback, useEffect, useRef, useState } from 'react';
import { queueInvoiceDraft, getPendingInvoiceDrafts, removePendingInvoiceDraft, saveBusinessSnapshot, getBusinessSnapshot } from './lib/offlineQueue.js';
import { fetchAllRows } from './lib/fetchAllRows.js';
import { nepalTodayIso } from './lib/nepalFiscalYear.js';
import { adToBs, formatBs } from '@inicrea/bikram-sambat-core';
import DualDateField from './DualDateField.jsx';
import { incrementInvoiceNumber } from './lib/invoiceNumber.js';

const translations = {
  'बिक्री बिल':'Sales Invoices','खरिद बिल':'Purchase Bills','बिक्रीको बिल तयार गर्नुहोस्।':'Create and save a sales invoice draft.','खरिदको बिल तयार गर्नुहोस्।':'Create and save a purchase bill draft.','नयाँ बिल':'New Invoice','बिल नम्बर':'Invoice Number','अफलाइनमा नयाँ बिल नम्बर लिन पहिले एकपटक अनलाइन हुनुहोस्।':'Connect online once to reserve an invoice number before working offline.','बिल नम्बर लिन सकिएन: ':'Could not reserve invoice number: ','मिति':'Date','ग्राहक':'Customer','सप्लायर':'Supplier','आर्थिक वर्ष':'Fiscal Year','छान्नुहोस्':'Select','विवरण':'Description','सामान / सेवा':'Item / Service','मात्रा':'Quantity','एकाइ':'Unit','दर':'Rate','छुट':'Discount','VAT %':'VAT %','जम्मा':'Total','लाइन थप्नुहोस्':'Add Line','लाइन हटाउनुहोस्':'Remove Line','टिप्पणी':'Notes','उप-जम्मा':'Subtotal','कुल छुट':'Total Discount','करयोग्य रकम':'Taxable Amount','VAT रकम':'VAT Amount','कुल जम्मा':'Grand Total','ड्राफ्ट सुरक्षित गर्नुहोस्':'Save Draft','सुरक्षित गरी प्रिन्ट गर्नुहोस्':'Save & Print','बिक्री बिल सुरक्षित गर्नुहोस्':'Save Sales Bill','खरिद बिल सुरक्षित गर्नुहोस्':'Save Purchase Bill','ड्राफ्ट पोस्ट गर्दा लेजर भौचर र स्टक आवागमन सिर्जना हुन्छ। स्टक मूल्य FIFO वा Weighted Average विधिबाट गणना हुन्छ।':'Invoices are saved as drafts. Posting creates the ledger voucher and stock movement; inventory valuation follows the selected FIFO or weighted-average method.','सुरक्षित भयो।':'Invoice draft saved.','बिल सूची':'Invoice List','स्थिति':'Status','कार्य':'Action','ड्राफ्ट':'Draft','कुनै बिल छैन।':'No invoices yet.','पहिले आर्थिक वर्ष थप्नुहोस्।':'Add a fiscal year first in Vouchers or Settings.','बिल बनाउन ग्राहक/सप्लायर छान्नुहोस्।':'Select a customer/supplier for this invoice.','कम्तीमा एउटा सही लाइन राख्नुहोस्।':'Add at least one valid invoice line.','ड्राफ्ट बिल पोस्ट गरेपछि लेजर भौचर र सामानको स्टक आवागमन स्वतः सिर्जना हुन्छ।':'Posting a draft creates its ledger voucher and stock movement automatically.','सामान छान्नुहोस्':'Select item','हातैले विवरण लेख्नुहोस्':'Enter description manually','रकम':'Amount','बिल मिति आर्थिक वर्षभित्र हुनुपर्छ।':'Invoice date must be within the fiscal year.','सुरक्षित गर्न सकिएन: ':'Could not save: ','लोड गर्न सकिएन: ':'Could not load: ','ग्राहक / सप्लायर':'Customer / Supplier','हालसम्म कुनै रेकर्ड छैन।':'No records yet.','बिक्री':'Sales','खरिद':'Purchase','पोस्ट भएको':'Posted','पोस्ट गर्नुहोस्':'Post','बिल सफलतापूर्वक पोस्ट भयो।':'Invoice posted successfully.','पोस्ट गर्न सकिएन: ':'Could not post invoice: ','सिंक हुन बाँकी':'Pending Sync','सिंक हुन बाँकी बिल':'Invoices waiting to sync','इन्टरनेट आएपछि बिल स्वतः Sync हुनेछ।':'This draft will sync automatically when the internet connection returns.','अफलाइनमा बिल सुरक्षित गर्न पहिले एकपटक अनलाइनमा व्यवसायको विवरण लोड गर्नुहोस्।':'Load this business once while online before creating invoices offline.','प्रिन्ट गर्नुहोस्':'Print','बिल प्रिन्ट ढाँचा':'Bill Print Template','व्यावसायिक':'Professional','साधारण':'Classic','थर्मल ८० मिमि':'Thermal 80 mm','मस्यौदा बिल मेटाउने':'Delete draft invoice','बिल मेटाउने':'Delete Invoice','यो मस्यौदा बिल मेटाउने निश्चित हो?':'Are you sure you want to delete this draft invoice?','बिल मेटाउन सकिएन: ':'Could not delete invoice: ','बिल मेटाइयो।':'Invoice deleted.','पोस्ट भइसकेको बिल मेटाउन मिल्दैन।':'Posted invoices cannot be deleted.','मूल बिक्री बिलसँग जोडेर बिक्री फिर्ता दर्ता गर्नुहोस्।':'Record a sales return against its original posted invoice.','मूल खरिद बिलसँग जोडेर खरिद फिर्ता दर्ता गर्नुहोस्।':'Record a purchase return against its original posted invoice.','सामान्य बिक्री बिल':'Regular Sales Bill','सामान्य खरिद बिल':'Regular Purchase Bill','बिक्री फिर्ता':'Sales Return','खरिद फिर्ता':'Purchase Return','मूल बिल छान्नुहोस्':'Select Original Invoice','बिक्री फिर्ता बिल':'Sales Return Bill','खरिद फिर्ता बिल':'Purchase Return Bill','बिक्री फिर्ता सुरक्षित गर्नुहोस्':'Save Sales Return','खरिद फिर्ता सुरक्षित गर्नुहोस्':'Save Purchase Return'
};
const tx=(v,lang)=>lang==='en'?(translations[v]||v):v;
const localDate=()=>nepalTodayIso();
const money=n=>new Intl.NumberFormat('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(n||0));
const newLine=()=>({item_id:'',description:'',unit:'pcs',quantity:'1',rate:'0',discount_amount:'0',vat_rate:'13'});

export default function InvoiceModule({active,businessId,supabase,lang='ne'}){
  const baseType=active==='sales'?'sales':'purchase';
  const [returnMode,setReturnMode]=useState(false);
  const type=returnMode?(baseType==='sales'?'sales_return':'purchase_return'):baseType;
  const [originalInvoices,setOriginalInvoices]=useState([]);
  const [originalInvoiceId,setOriginalInvoiceId]=useState('');
  const [originalInvoiceLines,setOriginalInvoiceLines]=useState([]);
  const [items,setItems]=useState([]);
  const [contacts,setContacts]=useState([]);
  const [years,setYears]=useState([]);
  const [invoices,setInvoices]=useState([]);
  const [pendingDrafts,setPendingDrafts]=useState([]);
  const [loading,setLoading]=useState(false);
  const [saving,setSaving]=useState(false);
  const submitGuard=useRef(false);
  const [postingId,setPostingId]=useState('');
  const [cancellingId,setCancellingId]=useState('');
  const [auditInvoiceId,setAuditInvoiceId]=useState('');
  const [auditRows,setAuditRows]=useState([]);
  const [auditLoading,setAuditLoading]=useState(false);
  const [deletingId,setDeletingId]=useState('');
  const [printTemplate,setPrintTemplate]=useState('professional');
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const [contactId,setContactId]=useState('');
  const [fiscalYearId,setFiscalYearId]=useState('');
  const [invoiceDate,setInvoiceDate]=useState(localDate());
  const [invoiceNumber,setInvoiceNumber]=useState('');
  const [narration,setNarration]=useState('');
  const [lines,setLines]=useState([newLine()]);
  const [itemSearch,setItemSearch]=useState('');
  const invoiceNumberStorageKey=`lekhapal-invoice-number-${businessId}-${fiscalYearId||'no-fy'}-${type}`;
  useEffect(()=>{
    if(!businessId||!supabase||!fiscalYearId||invoiceNumber)return;
    let cancelled=false;
    if(!navigator.onLine){const cached=localStorage.getItem(invoiceNumberStorageKey);if(cached)setInvoiceNumber(cached);else setError(tx('अफलाइनमा नयाँ बिल नम्बर लिन पहिले एकपटक अनलाइन हुनुहोस्।',lang));return()=>{cancelled=true;};}
    supabase.rpc('preview_invoice_number',{p_business_id:businessId,p_fiscal_year_id:fiscalYearId,p_invoice_type:type}).then(({data,error})=>{
      if(cancelled)return;
      if(error)setError(tx('बिल नम्बर लिन सकिएन: ',lang)+error.message);
      else if(data){setInvoiceNumber(data);localStorage.setItem(invoiceNumberStorageKey,data);}
    }).catch(err=>{if(!cancelled)setError(tx('बिल नम्बर लिन सकिएन: ',lang)+(err.message||String(err)));});
    return()=>{cancelled=true;};
  },[businessId,supabase,fiscalYearId,type,invoiceNumber,invoiceNumberStorageKey,lang]);

  const load=useCallback(async()=>{
    if(!businessId||!supabase){setItems([]);setContacts([]);setYears([]);setInvoices([]);return;}
    setLoading(true);setError('');
    const {data:sessionData}=await supabase.auth.getSession();
    const userId=sessionData.session?.user?.id;
    if(!navigator.onLine){
      const snapshot=await getBusinessSnapshot(businessId);
      if(snapshot){setItems(snapshot.items||[]);setContacts(snapshot.contacts||[]);setYears(snapshot.years||[]);setFiscalYearId(old=>old||snapshot.years?.find(x=>x.is_active)?.id||snapshot.years?.[0]?.id||'');}
      else setError(tx('अफलाइनमा बिल सुरक्षित गर्न पहिले एकपटक अनलाइनमा व्यवसायको विवरण लोड गर्नुहोस्।',lang));
      setInvoices([]);
      setPendingDrafts(userId?await getPendingInvoiceDrafts(businessId,userId).then(x=>x.filter(d=>d.invoice_type===type)):[]);
      setLoading(false);return;
    }
    const [i,c,y,v,o]=await Promise.all([
      supabase.from('items').select('id,name,item_code,unit,item_type,sales_rate,purchase_rate,vat_applicable').eq('business_id',businessId).eq('is_active',true).order('name'),
      supabase.from('contacts').select('id,name,contact_type').eq('business_id',businessId).order('name'),
      supabase.from('fiscal_years').select('id,name,start_date,end_date,is_active').eq('business_id',businessId).order('start_date',{ascending:false}),
      fetchAllRows(supabase.from('invoices').select('id,invoice_number,invoice_date,invoice_type,contact_id,status,voucher_id,subtotal,discount_total,taxable_amount,vat_amount,grand_total,narration,original_invoice_id').eq('business_id',businessId).eq('invoice_type',type).order('invoice_date',{ascending:false}).order('id',{ascending:false})),
      fetchAllRows(supabase.from('invoices').select('id,invoice_number,invoice_date,contact_id').eq('business_id',businessId).eq('invoice_type',baseType).eq('status','posted').order('invoice_date',{ascending:false}))
    ]);
    const err=i.error||c.error||y.error||v.error||o.error;
    if(err)setError(tx('लोड गर्न सकिएन: ',lang)+err.message);
    else{
      setItems(i.data||[]);setContacts(c.data||[]);setYears(y.data||[]);setInvoices(v.data||[]);setOriginalInvoices(o.data||[]);
      try{const snapshot=await getBusinessSnapshot(businessId);await saveBusinessSnapshot({...snapshot,business_id:businessId,items:i.data||[],contacts:c.data||[],years:y.data||[],saved_at:new Date().toISOString()});}catch{}
      setPendingDrafts(userId?await getPendingInvoiceDrafts(businessId,userId).then(x=>x.filter(d=>d.invoice_type===type)):[]);
      setFiscalYearId(old=>old||y.data?.find(x=>x.is_active)?.id||y.data?.[0]?.id||'');
      
    }
    setLoading(false);
  },[businessId,supabase,type,baseType,lang]);
  useEffect(()=>{setContactId('');setFiscalYearId('');setInvoiceNumber('');setNarration('');setLines([newLine()]);setOriginalInvoiceId('');setOriginalInvoiceLines([]);setReturnMode(false);},[businessId,baseType]);
  useEffect(()=>{setInvoiceNumber('');setOriginalInvoiceId('');setOriginalInvoiceLines([]);setItemSearch('');},[businessId,type]);
  useEffect(()=>{setInvoiceNumber('');},[fiscalYearId]);
  useEffect(()=>{load();},[load]);

  const allowedContacts=contacts.filter(c=>c.contact_type===((type==='sales'||type==='sales_return')?'customer':'supplier')||c.contact_type==='both');
  const totals=lines.reduce((a,l)=>{
    const gross=Math.round((Number(l.quantity)||0)*(Number(l.rate)||0)*100)/100;
    const discount=Number(l.discount_amount)||0;
    const taxable=Math.max(0,Math.round((gross-discount)*100)/100);
    const vat=Math.round(taxable*(Number(l.vat_rate)||0))/100;
    return {subtotal:a.subtotal+gross,discount:a.discount+discount,taxable:a.taxable+taxable,vat:a.vat+vat,total:a.total+taxable+vat};
  },{subtotal:0,discount:0,taxable:0,vat:0,total:0});

  function updateLine(index,patch){
    setLines(old=>old.map((l,i)=>i===index?{...l,...patch}:l));
  }
  async function selectOriginalInvoice(id){
    if(id&&!navigator.onLine){setError(lang==='en'?'Connect to the internet to load original invoice details.':'मूल बिलको विवरण लोड गर्न इन्टरनेट जडान गर्नुहोस्।');return;}
    setOriginalInvoiceId(id);setOriginalInvoiceLines([]);setLines([newLine()]);
    if(!id)return;
    const {data:sourceLines,error:sourceError}=await supabase.from('invoice_lines')
      .select('id,item_id,description,quantity,unit,rate,discount_amount,vat_rate')
      .eq('invoice_id',id).eq('business_id',businessId).order('line_order');
    if(sourceError){setError(sourceError.message);return;}
    const {data:returns,error:returnError}=await supabase.from('invoices')
      .select('id').eq('original_invoice_id',id).eq('invoice_type',type).eq('status','posted').eq('business_id',businessId);
    if(returnError){setError(returnError.message);return;}
    const returnIds=(returns||[]).map(x=>x.id);let used={},usedDiscount={};
    if(returnIds.length){
      const {data:returnedLines,error:linesError}=await supabase.from('invoice_lines')
        .select('original_invoice_line_id,item_id,quantity,unit,rate,discount_amount,vat_rate').eq('business_id',businessId).in('invoice_id',returnIds);
      if(linesError){setError(linesError.message);return;}
      const keyFor=line=>[line.item_id,line.unit,Number(line.rate||0).toFixed(4),Number(line.vat_rate||0).toFixed(4),(Number(line.discount_amount||0)/Math.max(0.0001,Number(line.quantity||0))).toFixed(4)].join('|');
      for(const row of returnedLines||[]){
        if(row.original_invoice_line_id){
          used[row.original_invoice_line_id]=(used[row.original_invoice_line_id]||0)+Number(row.quantity||0);
          usedDiscount[row.original_invoice_line_id]=(usedDiscount[row.original_invoice_line_id]||0)+Number(row.discount_amount||0);
        }else{
          const key='legacy:'+keyFor(row);
          used[key]=(used[key]||0)+Number(row.quantity||0);
          usedDiscount[key]=(usedDiscount[key]||0)+Number(row.discount_amount||0);
        }
      }
    }
    const available=[];
    for(const line of sourceLines||[]){
      const directUsed=Number(used[line.id]||0),directDiscount=Number(usedDiscount[line.id]||0);
      const key='legacy:'+keyFor(line),legacyPending=Number(used[key]||0),legacyDiscountPending=Number(usedDiscount[key]||0);
      const legacyConsumed=Math.min(Math.max(0,Number(line.quantity||0)-directUsed),legacyPending);
      const legacyDiscountConsumed=legacyPending>0?Number((legacyDiscountPending*legacyConsumed/legacyPending).toFixed(2)):0;
      used[key]=Math.max(0,legacyPending-legacyConsumed);
      usedDiscount[key]=Math.max(0,legacyDiscountPending-legacyDiscountConsumed);
      const remaining=Number(line.quantity||0)-directUsed-legacyConsumed;
      const remainingDiscount=Math.max(0,Number(line.discount_amount||0)-directDiscount-legacyDiscountConsumed);
      if(remaining>0)available.push({...line,remaining,remaining_discount_amount:Number(remainingDiscount.toFixed(2))});
    }
    setOriginalInvoiceLines(available);
    setLines(available.map(line=>({item_id:line.item_id,original_invoice_line_id:line.id,description:line.description,unit:line.unit||'pcs',
      quantity:String(line.remaining),max_quantity:String(line.remaining),rate:String(line.rate),discount_per_unit:Number(line.remaining_discount_amount||0)/Math.max(0.0001,Number(line.remaining||0)),discount_amount:Number(line.remaining_discount_amount||0).toFixed(2),vat_rate:String(line.vat_rate||0)})));
    const original=originalInvoices.find(x=>x.id===id);
    if(original)setContactId(original.contact_id||'');
    if(!available.length)setError(lang==='en'?'No returnable item quantities remain on this invoice.':'यस बिलमा फिर्ता गर्न बाँकी सामान छैन।');
    else setError('');
  }
  function selectItem(index,itemId){
    const item=items.find(x=>x.id===itemId);
    if(!item){updateLine(index,{item_id:'',description:'',unit:'pcs',rate:'0',vat_rate:'13'});return;}
    updateLine(index,{item_id:item.id,description:item.name,unit:item.unit,rate:String(type==='sales'||type==='sales_return'?item.sales_rate:item.purchase_rate),vat_rate:item.vat_applicable?'13':'0'});
  }
  function addItemFromSearch(){
    const query=itemSearch.trim().toLocaleLowerCase();
    if(!query)return;
    const item=items.find(x=>String(x.item_code||'').trim().toLocaleLowerCase()===query)
      ||items.find(x=>String(x.name||'').trim().toLocaleLowerCase()===query)
      ||items.find(x=>String(x.item_code||'').toLocaleLowerCase().includes(query)||String(x.name||'').toLocaleLowerCase().includes(query));
    if(!item){setError(lang==='en'?'No item matches that code or name.':'यो कोड वा नामको सामान भेटिएन।');return;}
    const selected={item_id:item.id,description:item.name,unit:item.unit||'pcs',quantity:'1',rate:String(type==='sales'||type==='sales_return'?item.sales_rate:item.purchase_rate),discount_amount:'0',vat_rate:item.vat_applicable?'13':'0'};
    setLines(old=>{
      const blank=old.findIndex(line=>!line.item_id&&!line.description.trim());
      if(blank<0)return [...old,selected];
      return old.map((line,index)=>index===blank?selected:line);
    });
    setItemSearch('');setError('');
  }
  useEffect(()=>{const refresh=()=>load();window.addEventListener('lekhapal:offline-synced',refresh);return()=>window.removeEventListener('lekhapal:offline-synced',refresh);},[load]);

  async function postInvoice(invoiceId){
    setPostingId(invoiceId);setError('');setMessage('');
    const {error}=await supabase.rpc('post_invoice',{p_invoice_id:invoiceId});
    if(error)setError(tx('पोस्ट गर्न सकिएन: ',lang)+error.message);
    else{setMessage(tx('बिल सफलतापूर्वक पोस्ट भयो।',lang));await load();}
    setPostingId('');
  }
  async function toggleInvoiceAudit(invoice){
    if(auditInvoiceId===invoice.id){setAuditInvoiceId('');setAuditRows([]);return;}
    setAuditInvoiceId(invoice.id);setAuditRows([]);setAuditLoading(true);
    try{
      const {data,error}=await supabase.from('invoice_audit_log')
        .select('id,action,actor_id,occurred_at,metadata')
        .eq('invoice_id',invoice.id).eq('business_id',businessId)
        .order('occurred_at',{ascending:false}).limit(25);
      if(error)throw error;
      setAuditRows(data||[]);
    }catch(err){setError((lang==='en'?'Could not load audit history: ':'अडिट इतिहास लोड गर्न सकिएन: ')+(err.message||String(err)));}
    finally{setAuditLoading(false);}
  }
  async function cancelInvoiceDraft(invoice){
    const reason=window.prompt(lang==='en'?'Enter the reason for cancelling this draft invoice:':'यो मस्यौदा बिल रद्द गर्नुको कारण लेख्नुहोस्:');
    if(reason===null)return;
    if(!reason.trim()){setError(lang==='en'?'Cancellation reason is required.':'रद्द गर्ने कारण अनिवार्य छ।');return;}
    setCancellingId(invoice.id);setError('');setMessage('');
    try{
      const {error}=await supabase.rpc('cancel_invoice_draft',{p_invoice_id:invoice.id,p_reason:reason.trim()});
      if(error)throw error;
      setMessage(lang==='en'?'Draft invoice cancelled.':'मस्यौदा बिल रद्द भयो।');
      await load();
    }catch(err){setError((lang==='en'?'Could not cancel invoice: ':'बिल रद्द गर्न सकिएन: ')+(err.message||String(err)));}
    finally{setCancellingId('');}
  }
  async function deleteInvoice(invoice){
    if(!window.confirm(tx('यो मस्यौदा बिल मेटाउने निश्चित हो?',lang)))return;
    setDeletingId(invoice.id||invoice.local_id);setError('');setMessage('');
    try{
      if(invoice.local_id){
        await removePendingInvoiceDraft(invoice.local_id);
        setPendingDrafts(old=>old.filter(x=>x.local_id!==invoice.local_id));
      }else{
        const {data,error}=await supabase.from('invoices').delete().eq('id',invoice.id).eq('business_id',businessId).eq('status','draft').select('id');
        if(error)throw error;
        if(!data?.length)throw new Error(tx('पोस्ट भइसकेको बिल मेटाउन मिल्दैन।',lang));
        await load();
      }
      setMessage(tx('बिल मेटाइयो।',lang));
    }catch(err){setError(tx('बिल मेटाउन सकिएन: ',lang)+(err.message||String(err)));}
    finally{setDeletingId('');}
  }
  const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  async function printInvoice(invoice,preparedWindow=null){
    const win=preparedWindow||window.open('','_blank','width=980,height=760');
    if(!win){setError(lang==='en'?'Please allow pop-ups to print the bill.':'बिल प्रिन्ट गर्न ब्राउजरमा Pop-up अनुमति दिनुहोस्।');return;}
    setError('');
    try{
      const {data:printCount,error:printError}=await supabase.rpc('record_invoice_print',{p_invoice_id:invoice.id});
      if(printError)throw printError;
      const isReprint=Number(printCount)>1;
      const [b,c,l,original]=await Promise.all([
        supabase.from('businesses').select('name,pan_number,vat_number,address,phone,email').eq('id',businessId).single(),
        supabase.from('contacts').select('name,pan_number,phone,address').eq('id',invoice.contact_id).eq('business_id',businessId).single(),
        supabase.from('invoice_lines').select('description,quantity,unit,rate,discount_amount,vat_rate,taxable_amount,vat_amount,line_total,line_order').eq('invoice_id',invoice.id).eq('business_id',businessId).order('line_order'),
        invoice.original_invoice_id?supabase.from('invoices').select('invoice_number').eq('id',invoice.original_invoice_id).eq('business_id',businessId).single():Promise.resolve({data:null,error:null})
      ]);
      if(b.error||c.error||l.error||original.error)throw new Error((b.error||c.error||l.error||original.error).message);
      const business=b.data,customer=c.data,rows=l.data||[],originalInvoiceNumber=original.data?.invoice_number||'',isNe=lang!=='en',compact=printTemplate==='thermal';
      const labels=isNe?{invoice:type==='sales'?'बिक्री बिल':type==='purchase'?'खरिद बिल':type==='sales_return'?'बिक्री फिर्ता बिल':'खरिद फिर्ता बिल',date:'मिति (ई.सं.)',bsDate:'मिति (वि.सं.)',billNo:'बिल नं.',originalBill:'मूल बिल नं.',to:type==='sales'||type==='sales_return'?'ग्राहक':'सप्लायर',pan:'PAN नं.',sn:'क्र.सं.',particular:'विवरण',qty:'परिमाण',unit:'एकाइ',rate:'दर',discount:'छुट',taxable:'करयोग्य रकम',vat:'VAT',total:'जम्मा',subtotal:'उप-जम्मा',discountTotal:'कुल छुट',vatTotal:'VAT जम्मा',grand:'कुल जम्मा',note:'कैफियत',signature:'अधिकृत हस्ताक्षर',draft:'ड्राफ्ट'}:{invoice:type==='sales'?'SALES INVOICE':type==='purchase'?'PURCHASE BILL':type==='sales_return'?'SALES RETURN':'PURCHASE RETURN',date:'Date (A.D.)',bsDate:'Date (B.S.)',billNo:'Bill No.',originalBill:'Original Bill No.',to:type==='sales'||type==='sales_return'?'Customer':'Supplier',pan:'PAN No.',sn:'S.N.',particular:'Description',qty:'Qty',unit:'Unit',rate:'Rate',discount:'Discount',taxable:'Taxable Amount',vat:'VAT',total:'Total',subtotal:'Subtotal',discountTotal:'Discount',vatTotal:'VAT Total',grand:'Grand Total',note:'Note',signature:'Authorized Signature',draft:'DRAFT'};
      const fmt=n=>money(n);
      let invoiceBsDate='';
      try{invoiceBsDate=formatBs(adToBs(invoice.invoice_date),'YYYY-MM-DD',{locale:isNe?'ne':'en'});}catch{invoiceBsDate='—';}
      const rowsHtml=rows.map((r,i)=>'<tr><td>'+(i+1)+'</td><td>'+escapeHtml(r.description)+'</td><td class="num">'+fmt(r.quantity)+'</td><td>'+escapeHtml(r.unit||'')+'</td><td class="num">'+fmt(r.rate)+'</td><td class="num">'+fmt(r.discount_amount)+'</td><td class="num">'+fmt(r.taxable_amount)+'</td><td class="num">'+fmt(r.vat_amount)+'</td><td class="num">'+fmt(r.line_total)+'</td></tr>').join('');
      const totals='<section class="totals"><div><span>'+labels.subtotal+'</span><b>'+fmt(invoice.subtotal)+'</b></div><div><span>'+labels.discountTotal+'</span><b>'+fmt(invoice.discount_total)+'</b></div><div><span>'+labels.taxable+'</span><b>'+fmt(invoice.taxable_amount)+'</b></div><div><span>'+labels.vatTotal+'</span><b>'+fmt(invoice.vat_amount)+'</b></div><div class="grand"><span>'+labels.grand+'</span><b>Rs. '+fmt(invoice.grand_total)+'</b></div></section>';
      const css='@page{size:'+(compact?'80mm auto':'A4 portrait')+';margin:'+(compact?'5mm':'14mm')+'}*{box-sizing:border-box}body{font-family:Arial,"Noto Sans Devanagari",sans-serif;color:#172b3a;margin:0;font-size:'+(compact?'10px':'12px')+'}.sheet{max-width:'+(compact?'72mm':'190mm')+';margin:auto}.head{text-align:center;border-bottom:2px solid #1f536d;padding-bottom:14px;margin-bottom:18px}.head h1{font-size:'+(compact?'17px':'23px')+';margin:0 0 6px}.head p{margin:3px 0;color:#536979}.doc-title{text-align:center;font-weight:700;font-size:16px;margin:14px 0}.meta{display:flex;justify-content:space-between;gap:12px;margin:12px 0}.party{padding:10px;background:#f3f7f9;border:1px solid #dce6ec;border-radius:6px;margin:12px 0}.party b{display:block;margin-bottom:5px}.status{color:#a13c2e;font-weight:bold;text-align:right}table{width:100%;border-collapse:collapse;margin-top:14px;font-size:'+(compact?'9px':'10px')+'}th,td{border:1px solid #cbd7de;padding:'+(compact?'4px':'7px')+' 5px;text-align:left}th{background:#edf3f6}.num{text-align:right;white-space:nowrap}.totals{width:'+(compact?'100%':'320px')+';margin:14px 0 14px auto}.totals div{display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid #e3e9ed}.totals .grand{font-size:14px;font-weight:bold;border-top:2px solid #345a70;margin-top:5px;padding-top:8px}.note{margin-top:16px}.sign{display:flex;justify-content:space-between;margin-top:'+(compact?'25px':'65px')+';gap:25px}.sign span{border-top:1px solid #687d89;padding-top:7px;min-width:130px;text-align:center}.footer{text-align:center;color:#657986;border-top:1px solid #dce5ea;padding-top:10px;margin-top:20px;font-size:9px}.classic .head{text-align:left;border-bottom:1px solid #777}.classic th{background:#fff}.thermal .head{border-bottom:1px dashed #555}.thermal th,.thermal td{border:0;border-bottom:1px dashed #aaa}.thermal .party{background:#fff;border:1px dashed #aaa}.thermal .totals{border-top:1px dashed #555;padding-top:7px}';
      const html='<!doctype html><html><head><meta charset="utf-8"><title>'+escapeHtml(invoice.invoice_number)+'</title><style>'+css+(isReprint?'.copy-watermark{position:fixed;z-index:5;top:42%;left:8%;width:84%;text-align:center;font-size:44px;font-weight:800;letter-spacing:5px;color:rgba(90,90,90,.18);transform:rotate(-28deg);pointer-events:none}@media print{.copy-watermark{position:fixed}}':'')+'</style></head><body>'+(isReprint?'<div class="copy-watermark">'+(lang==='en'?'COPY OF ORIGINAL':'मूल प्रतिलिपि')+'</div>':'')+'<main class="sheet '+(printTemplate==='classic'?'classic':compact?'thermal':'professional')+'"><header class="head"><h1>'+escapeHtml(business.name)+'</h1><p>'+escapeHtml(business.address||'')+'</p><p>'+[business.phone,business.email].filter(Boolean).map(escapeHtml).join(' · ')+'</p><p>'+(business.pan_number?labels.pan+': '+escapeHtml(business.pan_number):'')+(business.vat_number?' | VAT: '+escapeHtml(business.vat_number):'')+'</p></header><div class="doc-title">'+labels.invoice+'</div><div class="meta"><span>'+labels.billNo+': <b>'+escapeHtml(invoice.invoice_number)+'</b></span><span>'+labels.date+': <b>'+escapeHtml(invoice.invoice_date)+'</b></span><span>'+labels.bsDate+': <b>'+escapeHtml(invoiceBsDate)+'</b></span>'+(originalInvoiceNumber?'<span>'+labels.originalBill+': <b>'+escapeHtml(originalInvoiceNumber)+'</b></span>':'')+'</div><div class="party"><b>'+labels.to+': '+escapeHtml(customer.name)+'</b><div>'+(customer.address?escapeHtml(customer.address)+' · ':'')+(customer.phone?escapeHtml(customer.phone):'')+'</div><div>'+(customer.pan_number?labels.pan+': '+escapeHtml(customer.pan_number):'')+'</div></div>'+(invoice.status!=='posted'?'<div class="status">'+labels.draft+'</div>':'')+'<table><thead><tr><th>'+labels.sn+'</th><th>'+labels.particular+'</th><th>'+labels.qty+'</th><th>'+labels.unit+'</th><th>'+labels.rate+'</th><th>'+labels.discount+'</th><th>'+labels.taxable+'</th><th>'+labels.vat+'</th><th>'+labels.total+'</th></tr></thead><tbody>'+rowsHtml+'</tbody></table>'+totals+(invoice.narration?'<p class="note"><b>'+labels.note+':</b> '+escapeHtml(invoice.narration)+'</p>':'')+'<div class="sign"><span>'+labels.signature+'</span><span>'+labels.to+'</span></div><div class="footer">'+escapeHtml(business.name)+' · '+escapeHtml(invoice.invoice_number)+'</div></main><script>window.onload=()=>setTimeout(()=>window.print(),350);<\/script></body></html>';
      win.document.open();win.document.write(html);win.document.close();
    }catch(err){win.close();setError((lang==='en'?'Could not prepare bill for printing: ':'बिल प्रिन्ट तयार गर्न सकिएन: ')+err.message);}
  }

  async function save(e){
    e.preventDefault();
    if(submitGuard.current)return;
    submitGuard.current=true;
    const shouldPrint=e.nativeEvent?.submitter?.value==='save-print';
    const printWindow=shouldPrint?window.open('','_blank','width=980,height=760'):null;
    const closePrintWindow=()=>{if(printWindow&&!printWindow.closed)printWindow.close();};
    if(shouldPrint&&!printWindow){setError(lang==='en'?'Allow pop-ups to use Save & Print.':'Save & Print प्रयोग गर्न Pop-up अनुमति दिनुहोस्।');submitGuard.current=false;return;}
    setSaving(true);setError('');setMessage('');
    if(!fiscalYearId){setError(tx('पहिले आर्थिक वर्ष थप्नुहोस्।',lang));closePrintWindow();submitGuard.current=false;setSaving(false);return;}
    if(!invoiceDate||!invoiceNumber.trim()){setError(tx('बिल नम्बर',lang)+' / '+tx('मिति',lang)+' required');closePrintWindow();submitGuard.current=false;setSaving(false);return;}
    if(!allowedContacts.length){setError(tx('बिल बनाउन ग्राहक/सप्लायर छान्नुहोस्।',lang));closePrintWindow();submitGuard.current=false;setSaving(false);return;}
    if(!contactId){setError(tx('बिल बनाउन ग्राहक/सप्लायर छान्नुहोस्।',lang));closePrintWindow();submitGuard.current=false;setSaving(false);return;}
    const valid=lines.filter(l=>l.description.trim()&&Number(l.quantity)>0&&Number(l.rate)>=0&&Number(l.discount_amount)>=0&&Number(l.discount_amount)<=Number(l.quantity)*Number(l.rate));
    if(!valid.length){setError(tx('कम्तीमा एउटा सही लाइन राख्नुहोस्।',lang));closePrintWindow();submitGuard.current=false;setSaving(false);return;}
    const year=years.find(y=>y.id===fiscalYearId);
    if(year&&(invoiceDate<year.start_date||invoiceDate>year.end_date)){setError(tx('बिल मिति आर्थिक वर्षभित्र हुनुपर्छ।',lang));closePrintWindow();submitGuard.current=false;setSaving(false);return;}
    const payload=valid.map(l=>({item_id:l.item_id||null,original_invoice_line_id:returnMode?(l.original_invoice_line_id||null):null,description:l.description,unit:l.unit||'pcs',quantity:Number(l.quantity),rate:Number(l.rate),discount_amount:Number(l.discount_amount),vat_rate:Number(l.vat_rate)||0}));
    const draftTotals=payload.reduce((a,l)=>{const gross=Math.round(l.quantity*l.rate*100)/100;const discount=l.discount_amount;const taxable=Math.max(0,Math.round((gross-discount)*100)/100);const vat=Math.round(taxable*l.vat_rate)/100;return {subtotal:a.subtotal+gross,discount:a.discount+discount,taxable:a.taxable+taxable,vat:a.vat+vat,total:a.total+taxable+vat};},{subtotal:0,discount:0,taxable:0,vat:0,total:0});
    if(returnMode&&!originalInvoiceId){setError(lang==='en'?'Select the original posted invoice.':'मूल पोस्ट भएको बिल छान्नुहोस्।');closePrintWindow();submitGuard.current=false;setSaving(false);return;}
    const queueLocally=async()=>{
      const {data:sessionData}=await supabase.auth.getSession();const userId=sessionData.session?.user?.id;
      if(!userId)throw new Error('Login session is unavailable');
      const localDraft={local_id:crypto.randomUUID(),business_id:businessId,user_id:userId,invoice_type:type,original_invoice_id:originalInvoiceId||null,fiscal_year_id:fiscalYearId,invoice_number:invoiceNumber.trim(),invoice_date:invoiceDate,contact_id:contactId,narration,lines:payload,subtotal:draftTotals.subtotal,discount_total:draftTotals.discount,taxable_amount:draftTotals.taxable,vat_amount:draftTotals.vat,grand_total:draftTotals.total,queued_at:new Date().toISOString()};
      await queueInvoiceDraft(localDraft);
      setPendingDrafts(old=>[...old,localDraft]);const nextLocalNumber=incrementInvoiceNumber(invoiceNumber.trim());setInvoiceNumber(nextLocalNumber);localStorage.setItem(invoiceNumberStorageKey,nextLocalNumber);setMessage((lang==='en'?'Invoice saved on this device. It will sync when online; print after sync.':'बिल यस उपकरणमा सुरक्षित भयो। इन्टरनेट आएपछि Sync हुन्छ; Sync भएपछि प्रिन्ट गर्नुहोस्।'));closePrintWindow();
      setNarration('');setLines([newLine()]);
    };
    if(!navigator.onLine){
      try{await queueLocally();}catch(err){setError(err.message);}
      submitGuard.current=false;setSaving(false);return;
    }
    let result;
    try{
      result=returnMode
        ? await supabase.rpc('create_invoice_return_draft',{p_business_id:businessId,p_fiscal_year_id:fiscalYearId,p_invoice_type:type,p_invoice_number:'',p_invoice_date:invoiceDate,p_contact_id:contactId,p_narration:narration,p_lines:payload,p_original_invoice_id:originalInvoiceId})
        : await supabase.rpc('create_invoice_draft',{p_business_id:businessId,p_fiscal_year_id:fiscalYearId,p_invoice_type:type,p_invoice_number:'',p_invoice_date:invoiceDate,p_contact_id:contactId,p_narration:narration,p_lines:payload});
    }catch(err){
      setError(tx('सुरक्षित गर्न सकिएन: ',lang)+(err.message||String(err)));
      closePrintWindow();submitGuard.current=false;setSaving(false);return;
    }
    const {data,error}=result;
    if(error){
      if(!navigator.onLine){try{await queueLocally();}catch(err){setError(err.message);}}
      else setError(tx('सुरक्षित गर्न सकिएन: ',lang)+error.message);
    } else{setMessage(tx('सुरक्षित भयो।',lang));setInvoiceNumber('');setNarration('');setLines([newLine()]);setOriginalInvoiceId('');setOriginalInvoiceLines([]);if(shouldPrint){const {data:created,error:findError}=await supabase.from('invoices').select('id,invoice_number,invoice_date,invoice_type,contact_id,status,voucher_id,subtotal,discount_total,taxable_amount,vat_amount,grand_total,narration,original_invoice_id').eq('id',data).eq('business_id',businessId).single();if(findError||!created){closePrintWindow();setError((lang==='en'?'Saved, but could not load the bill for printing: ':'बिल सुरक्षित भयो तर प्रिन्टका लागि लोड गर्न सकिएन: ')+(findError?.message||''));}else await printInvoice(created,printWindow);}await load();}
    submitGuard.current=false;setSaving(false);
  }
  if(!businessId)return <div className="panel module"><h2>{lang==='en'?'Select a business first':'पहिले व्यवसाय छान्नुहोस्'}</h2></div>;
  return <div className="panel module invoice-module">
    <span className="kicker">{type==='sales'||type==='sales_return'?'SALES':'PURCHASE'} / INVOICE</span>
    <h2>{tx(type==='sales'?'बिक्री बिल':type==='purchase'?'खरिद बिल':type==='sales_return'?'बिक्री फिर्ता बिल':'खरिद फिर्ता बिल',lang)}</h2>
    <p>{tx(type==='sales'?'बिक्रीको बिल तयार गर्नुहोस्।':type==='purchase'?'खरिदको बिल तयार गर्नुहोस्।':type==='sales_return'?'मूल बिक्री बिलसँग जोडेर बिक्री फिर्ता दर्ता गर्नुहोस्।':'मूल खरिद बिलसँग जोडेर खरिद फिर्ता दर्ता गर्नुहोस्।',lang)}</p>
    <div className="report-actions"><button type="button" className={returnMode?'lightbtn':'primary'} onClick={()=>{setReturnMode(false);setOriginalInvoiceId('');setOriginalInvoiceLines([]);setLines([newLine()]);}}>{tx(baseType==='sales'?'सामान्य बिक्री बिल':'सामान्य खरिद बिल',lang)}</button><button type="button" className={returnMode?'primary':'lightbtn'} onClick={()=>{setReturnMode(true);setOriginalInvoiceId('');setOriginalInvoiceLines([]);setLines([newLine()]);}}>{tx(baseType==='sales'?'बिक्री फिर्ता':'खरिद फिर्ता',lang)}</button></div>
    {error&&<div className="account-error">{error}</div>}{message&&<div className="account-success">{message}</div>}
    <form className="invoice-form" onSubmit={save}>
      <h3>{tx('नयाँ बिल',lang)}</h3>
      <label>{tx('बिल नम्बर',lang)}<input required value={invoiceNumber} readOnly aria-readonly="true" title={lang==='en'?'Automatically generated sequential invoice number':'क्रमअनुसार स्वतः तयार हुने बिल नम्बर'}/></label>
      <DualDateField label={tx('मिति',lang)} required value={invoiceDate} onChange={setInvoiceDate} lang={lang}/>
      {returnMode&&<label>{tx('मूल बिल छान्नुहोस्',lang)}<select required value={originalInvoiceId} onChange={e=>selectOriginalInvoice(e.target.value)}><option value="">{tx('छान्नुहोस्',lang)}</option>{originalInvoices.map(x=><option key={x.id} value={x.id}>{x.invoice_number} · {x.invoice_date}</option>)}</select></label>}
      <label>{tx(type==='sales'||type==='sales_return'?'ग्राहक':'सप्लायर',lang)}<select required value={contactId} onChange={e=>setContactId(e.target.value)} disabled={returnMode}><option value="">{tx('छान्नुहोस्',lang)}</option>{allowedContacts.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label>{tx('आर्थिक वर्ष',lang)}<select required value={fiscalYearId} onChange={e=>setFiscalYearId(e.target.value)}><option value="">{tx('छान्नुहोस्',lang)}</option>{years.map(y=><option key={y.id} value={y.id}>{y.name} ({y.start_date} – {y.end_date})</option>)}</select></label>
      <div className="invoice-lines">
        <div className="invoice-lines-heading"><h3>{tx('सामान / सेवा',lang)}</h3><button type="button" className="lightbtn" disabled={returnMode} onClick={()=>setLines(old=>[...old,newLine()])}>+ {tx('लाइन थप्नुहोस्',lang)}</button></div>
        {!returnMode&&<div className="invoice-item-search"><label>{lang==='en'?'Find item / Scan barcode':'सामान खोज्नुहोस् / Barcode Scan'}<input value={itemSearch} onChange={e=>setItemSearch(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();addItemFromSearch();}}} placeholder={lang==='en'?'Type item name or scan item code, then press Enter':'सामानको नाम लेख्नुहोस् वा Barcode Scan गरी Enter थिच्नुहोस्'} list="invoice-item-suggestions" autoComplete="off"/></label><datalist id="invoice-item-suggestions">{items.filter(it=>{const q=itemSearch.trim().toLocaleLowerCase();return q&&(String(it.name||'').toLocaleLowerCase().includes(q)||String(it.item_code||'').toLocaleLowerCase().includes(q));}).slice(0,20).map(it=><option key={it.id} value={it.item_code||it.name}>{it.item_code?it.item_code+' · ':''}{it.name}</option>)}</datalist><button type="button" className="lightbtn" onClick={addItemFromSearch}>{lang==='en'?'Add item':'सामान थप्नुहोस्'}</button></div>}
        {lines.map((l,index)=><div className="invoice-line" key={index}>
          <label>{tx('सामान / सेवा',lang)}<select value={l.item_id} onChange={e=>selectItem(index,e.target.value)} disabled={returnMode}><option value="">{tx('हातैले विवरण लेख्नुहोस्',lang)}</option>{items.filter(it=>{const q=itemSearch.trim().toLocaleLowerCase();return !q||String(it.name||'').toLocaleLowerCase().includes(q)||String(it.item_code||'').toLocaleLowerCase().includes(q)||it.id===l.item_id;}).map(it=><option key={it.id} value={it.id}>{it.item_code?it.item_code+' · ':''}{it.name}</option>)}</select></label>
          <label>{tx('विवरण',lang)}<input required value={l.description} onChange={e=>updateLine(index,{description:e.target.value,item_id:''})} disabled={returnMode}/></label>
          <label>{tx('मात्रा',lang)}<input type="number" min="0.0001" max={returnMode?l.max_quantity:undefined} step="0.0001" required value={l.quantity} onChange={e=>updateLine(index,{quantity:e.target.value,...(returnMode?{discount_amount:(Number(e.target.value||0)*Number(l.discount_per_unit||0)).toFixed(2)}:{})})}/></label>
          <label>{tx('एकाइ',lang)}<input value={l.unit} onChange={e=>updateLine(index,{unit:e.target.value})} disabled={returnMode}/></label>
          <label>{tx('दर',lang)}<input type="number" min="0" step="0.01" required value={l.rate} onChange={e=>updateLine(index,{rate:e.target.value})} disabled={returnMode}/></label>
          <label>{tx('छुट',lang)}<input type="number" min="0" step="0.01" value={l.discount_amount} onChange={e=>updateLine(index,{discount_amount:e.target.value})} disabled={returnMode}/></label>
          <label>{tx('VAT %',lang)}<input type="number" min="0" max="100" step="0.01" value={l.vat_rate} onChange={e=>updateLine(index,{vat_rate:e.target.value})} disabled={returnMode}/></label>
          <div className="invoice-line-total"><small>{tx('जम्मा',lang)}</small><b>रु. {money(Math.max(0,(Number(l.quantity)||0)*(Number(l.rate)||0)-(Number(l.discount_amount)||0))*(1+(Number(l.vat_rate)||0)/100))}</b></div>
          {lines.length>1&&<button type="button" className="textbtn remove-line" onClick={()=>setLines(old=>old.filter((_,i)=>i!==index))}>{tx('लाइन हटाउनुहोस्',lang)}</button>}
        </div>)}
      </div>
      <label className="invoice-narration">{tx('टिप्पणी',lang)}<input value={narration} onChange={e=>setNarration(e.target.value)}/></label>
      <div className="invoice-totals">
        <div><span>{tx('उप-जम्मा',lang)}</span><b>रु. {money(totals.subtotal)}</b></div>
        <div><span>{tx('कुल छुट',lang)}</span><b>रु. {money(totals.discount)}</b></div>
        <div><span>{tx('करयोग्य रकम',lang)}</span><b>रु. {money(totals.taxable)}</b></div>
        <div><span>{tx('VAT रकम',lang)}</span><b>रु. {money(totals.vat)}</b></div>
        <div className="grand"><span>{tx('कुल जम्मा',lang)}</span><b>रु. {money(totals.total)}</b></div>
      </div>
      {(type==='sales'||type==='sales_return')?<div className="invoice-submit-actions"><button className="primary" type="submit" value="save" disabled={saving||!years.length}>{saving?(lang==='en'?'Saving…':'सुरक्षित हुँदै…'):tx(type==='sales_return'?'बिक्री फिर्ता सुरक्षित गर्नुहोस्':'बिक्री बिल सुरक्षित गर्नुहोस्',lang)}</button><button className="primary print-save" type="submit" name="action" value="save-print" disabled={saving||!years.length}>{saving?(lang==='en'?'Saving…':'सुरक्षित हुँदै…'):(lang==='en'?'Save & Print':'सुरक्षित गरी प्रिन्ट गर्नुहोस्')}</button></div>:<button className="primary" type="submit" value="save" disabled={saving||!years.length}>{saving?(lang==='en'?'Saving…':'सुरक्षित हुँदै…'):tx(type==='purchase_return'?'खरिद फिर्ता सुरक्षित गर्नुहोस्':'खरिद बिल सुरक्षित गर्नुहोस्',lang)}</button>}
    </form>
    {!years.length&&<div className="coming">{tx('पहिले आर्थिक वर्ष थप्नुहोस्।',lang)}</div>}
    <p className="module-note">{tx('ड्राफ्ट पोस्ट गर्दा लेजर भौचर र स्टक आवागमन सिर्जना हुन्छ। स्टक मूल्य FIFO वा Weighted Average विधिबाट गणना हुन्छ।',lang)} {(lang==='en'?'Offline invoice drafts are stored on this device and sync when online. Posting requires an internet connection.':'अफलाइनमा बिल ड्राफ्ट यस उपकरणमा सुरक्षित हुन्छ र इन्टरनेट आएपछि Sync हुन्छ। पोस्ट गर्न इन्टरनेट चाहिन्छ।')}</p>
    <div className="invoice-list"><div className="invoice-lines-heading"><h3>{tx('बिल सूची',lang)}</h3><label style={{display:'flex',alignItems:'center',gap:8,fontSize:11}}>{tx('बिल प्रिन्ट ढाँचा',lang)}<select value={printTemplate} onChange={e=>setPrintTemplate(e.target.value)}><option value="professional">{tx('व्यावसायिक',lang)}</option><option value="classic">{tx('साधारण',lang)}</option><option value="thermal">{tx('थर्मल ८० मिमि',lang)}</option></select></label></div> {pendingDrafts.length>0&&<small>· {pendingDrafts.length} {tx('सिंक हुन बाँकी बिल',lang)}</small>}
      {loading?<p>Loading…</p>:<div className="table-wrap"><table><thead><tr><th>{tx('बिल नम्बर',lang)}</th><th>{tx('मिति',lang)}</th><th>{tx(type==='sales'||type==='sales_return'?'ग्राहक':'सप्लायर',lang)}</th><th>{tx('स्थिति',lang)}</th><th>{tx('करयोग्य रकम',lang)}</th><th>{tx('VAT रकम',lang)}</th><th>{tx('कुल जम्मा',lang)}</th><th>{tx('कार्य',lang)}</th></tr></thead><tbody>
      {invoices.map(v=><tr key={v.id}><td>{v.invoice_number}</td><td>{v.invoice_date}</td><td>{contacts.find(c=>c.id===v.contact_id)?.name||'—'}</td><td>{v.status==='posted'?tx('पोस्ट भएको',lang):v.status==='cancelled'?(lang==='en'?'Cancelled':'रद्द भएको'):tx('ड्राफ्ट',lang)}</td><td>{money(v.taxable_amount)}</td><td>{money(v.vat_amount)}</td><td>{money(v.grand_total)}</td><td><div style={{display:'flex',gap:6}}><button type="button" className="lightbtn" onClick={()=>printInvoice(v)}>{tx('प्रिन्ट गर्नुहोस्',lang)}</button><button type="button" className="lightbtn" onClick={()=>toggleInvoiceAudit(v)}>{auditInvoiceId===v.id?(lang==='en'?'Hide History':'इतिहास बन्द'):(lang==='en'?'History':'इतिहास')}</button>{v.status==='draft'&&<><button type="button" className="lightbtn" disabled={postingId===v.id||deletingId===v.id||cancellingId===v.id} onClick={()=>postInvoice(v.id)}>{postingId===v.id?'…':tx('पोस्ट गर्नुहोस्',lang)}</button><button type="button" className="lightbtn" disabled={deletingId===v.id||cancellingId===v.id} onClick={()=>cancelInvoiceDraft(v)}>{cancellingId===v.id?'…':(lang==='en'?'Cancel':'रद्द गर्नुहोस्')}</button><button type="button" className="lightbtn" disabled={deletingId===v.id||cancellingId===v.id} onClick={()=>deleteInvoice(v)}>{deletingId===v.id?'…':tx('बिल मेटाउने',lang)}</button></>}</div></td></tr>)}{auditInvoiceId&&<tr><td colSpan="8"><strong>{lang==='en'?'Audit history':'अडिट इतिहास'} · {invoices.find(x=>x.id===auditInvoiceId)?.invoice_number||''}</strong>{auditLoading?<p>Loading…</p>:auditRows.length?<div className="table-wrap"><table><thead><tr><th>{lang==='en'?'Event':'कार्य'}</th><th>{lang==='en'?'Date & Time':'मिति र समय'}</th><th>{lang==='en'?'User ID':'प्रयोगकर्ता ID'}</th><th>{lang==='en'?'Details':'विवरण'}</th></tr></thead><tbody>{auditRows.map(a=><tr key={a.id}><td>{a.action==='PRINT'?(lang==='en'?'Print':'प्रिन्ट'):a.action==='INSERT'?(lang==='en'?'Created':'सिर्जना'):a.action==='UPDATE'?(lang==='en'?'Updated':'परिमार्जन'):a.action==='DELETE'?(lang==='en'?'Deleted':'मेटाइएको'):a.action}</td><td>{new Date(a.occurred_at).toLocaleString()}</td><td>{a.actor_id||'—'}</td><td>{a.metadata&&Object.keys(a.metadata).length?JSON.stringify(a.metadata):'—'}</td></tr>)}</tbody></table></div>:<p>{lang==='en'?'No audit events found.':'अडिट रेकर्ड भेटिएन।'}</p>}</td></tr>}
      {pendingDrafts.map(v=><tr key={v.local_id}><td>{v.invoice_number}</td><td>{v.invoice_date}</td><td>{contacts.find(c=>c.id===v.contact_id)?.name||'—'}</td><td>{tx('सिंक हुन बाँकी',lang)}</td><td>{money(v.taxable_amount)}</td><td>{money(v.vat_amount)}</td><td>{money(v.grand_total)}</td><td><button type="button" className="lightbtn" disabled={deletingId===v.local_id} onClick={()=>deleteInvoice(v)}>{deletingId===v.local_id?'…':tx('बिल मेटाउने',lang)}</button></td></tr>)}
      {!invoices.length&&!pendingDrafts.length&&<tr><td colSpan="8">{tx('कुनै बिल छैन।',lang)}</td></tr>}
      </tbody></table></div>}
    </div>
  </div>;
}
