import { useCallback, useEffect, useMemo, useState } from 'react';
import { adToBs, bsToAd, formatBs, daysInBsMonth } from '@inicrea/bikram-sambat-core';
import { fetchAllRows } from './lib/fetchAllRows.js';
import { getBusinessSnapshot, saveBusinessSnapshot } from './lib/offlineQueue.js';
import { nepalTodayIso } from './lib/nepalFiscalYear.js';

const t = (ne,en,lang) => lang==='en'?en:ne;
const money = n => new Intl.NumberFormat('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(n||0));
const isoDate = date => [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
const currentBsMonth = () => {const d=adToBs(nepalTodayIso());return {year:d.year,month:d.month};};
const dualDate = value => {if(!value)return '—';try{const d=adToBs(value);return `${value} / ${d.year}-${String(d.month).padStart(2,'0')}-${String(d.day).padStart(2,'0')}`;}catch{return value;}};
const parseCsv = text => {
  const rows=[];let row=[],cell='',quoted=false;
  for(let i=0;i<text.length;i++){
    const ch=text[i],next=text[i+1];
    if(ch==='"'&&quoted&&next==='"'){cell+='"';i++;}
    else if(ch==='"')quoted=!quoted;
    else if(ch===','&&!quoted){row.push(cell);cell='';}
    else if((ch==='\n'||ch==='\r')&&!quoted){if(ch==='\r'&&next==='\n')i++;row.push(cell);if(row.some(x=>x.trim()))rows.push(row);row=[];cell='';}
    else cell+=ch;
  }
  row.push(cell);if(row.some(x=>x.trim()))rows.push(row);
  return rows;
};
const csvDate = value => {
  const v=String(value||'').trim();
  if(/^\d{4}-\d{2}-\d{2}$/.test(v))return v;
  const m=v.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
  return m?m[3]+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0'):'';
};
const downloadCsv = (name, rows) => {
  const csv = rows.map(row=>row.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',')).join('\r\n');
  const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'})); a.download=name; a.click(); URL.revokeObjectURL(a.href);
};

export default function OperationsModule({active,businessId,supabase,lang='ne'}){
  const [items,setItems]=useState([]);
  const [stockCostMethod,setStockCostMethod]=useState('weighted_average');
  const [moves,setMoves]=useState([]);
  const [accounts,setAccounts]=useState([]);
  const [entries,setEntries]=useState([]);
  const [invoices,setInvoices]=useState([]);
  const [reconciliations,setReconciliations]=useState([]);
  const [statementLines,setStatementLines]=useState([]);
  const [selectedReconId,setSelectedReconId]=useState('');
  const [reconForm,setReconForm]=useState({statement_start:nepalTodayIso(),statement_end:nepalTodayIso(),opening_balance:'0',closing_balance:'0',notes:''});
  const [statementForm,setStatementForm]=useState({transaction_date:nepalTodayIso(),description:'',reference:'',debit:'0',credit:'0'});
  const [accountId,setAccountId]=useState('');
  const [bsPeriod,setBsPeriod]=useState(currentBsMonth);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const [saveNote,setSaveNote]=useState('');
  const [savedAt,setSavedAt]=useState('');
  const [stockSearch,setStockSearch]=useState('');
  const load=useCallback(async()=>{
    if(!businessId||!supabase){setItems([]);setMoves([]);setAccounts([]);setEntries([]);setInvoices([]);return;}
    setLoading(true);setError('');
    try{
      if(!navigator.onLine&&active==='vat'){
        const snapshot=await getBusinessSnapshot(businessId);
        const key=`${bsPeriod.year}-${bsPeriod.month}`;
        const cached=snapshot?.vatPeriods?.[key];
        if(cached){
          setInvoices(cached.invoices||[]);
          setSavedAt(cached.saved_at||'');
          setSaveNote(t('अफलाइन प्रतिलिपिबाट VAT विवरण देखाइएको छ। इन्टरनेट आएपछि पुनः जाँच गरी सुरक्षित हुनेछ।','Showing the cached VAT period offline. It will be rechecked and saved after reconnecting.',lang));
        }else{
          setInvoices([]);setSavedAt('');
          setSaveNote(t('यो VAT महिना अफलाइनमा लोड गरिएको छैन। एकपटक इन्टरनेटमा खोलेपछि अफलाइनमा पनि हेर्न सकिन्छ।','This VAT month has not been cached. Open it online once to make it available offline.',lang));
        }
        setLoading(false);return;
      }
      if(active==='inventory'){
        const [i,m,b]=await Promise.all([
          supabase.from('items').select('id,name,item_code,unit,item_type,opening_stock,purchase_rate').eq('business_id',businessId).eq('item_type','goods').order('name'),
          fetchAllRows(supabase.from('stock_movements').select('id,item_id,movement_date,created_at,line_order,movement_type,quantity_in,quantity_out,unit_cost,invoice_id').eq('business_id',businessId).order('movement_date',{ascending:true}).order('created_at',{ascending:true}).order('line_order',{ascending:true}).order('id',{ascending:true})),
          supabase.from('businesses').select('stock_cost_method').eq('id',businessId).single()
        ]);
        if(i.error||m.error)throw i.error||m.error;
        if(b.error)throw b.error;
        setItems(i.data||[]);setMoves(m.data||[]);setStockCostMethod(b.data?.stock_cost_method||'weighted_average');
      }else if(active==='cashbank'){
        const [a,v,r,l]=await Promise.all([
          supabase.from('accounts').select('id,code,name,opening_balance,opening_balance_side').eq('business_id',businessId).eq('account_type','asset').eq('is_active',true).order('name'),
          fetchAllRows(supabase.from('voucher_lines').select('id,account_id,debit,credit,description,voucher_id,vouchers!inner(voucher_number,voucher_date,status)').eq('business_id',businessId).eq('vouchers.status','posted').order('voucher_date',{referencedTable:'vouchers',ascending:true}).order('id',{ascending:true})),
          fetchAllRows(supabase.from('bank_reconciliations').select('id,account_id,statement_start,statement_end,opening_balance,closing_balance,status,notes').eq('business_id',businessId).order('statement_end',{ascending:false})),
          fetchAllRows(supabase.from('bank_statement_lines').select('id,reconciliation_id,transaction_date,description,reference,debit,credit,matched_voucher_line_id,match_status').eq('business_id',businessId).order('transaction_date'))
        ]);
        if(a.error||v.error||r.error||l.error)throw a.error||v.error||r.error||l.error;
        const cashBankAccounts=(a.data||[]).filter(x=>!['SYS-AR','SYS-IVAT','SYS-STOCK'].includes(x.code));
        setAccounts(cashBankAccounts);setEntries(v.data||[]);setReconciliations(r.data||[]);setStatementLines(l.data||[]);
        setAccountId(old=>cashBankAccounts.some(x=>x.id===old)?old:cashBankAccounts[0]?.id||'');
        setSelectedReconId(old=>(r.data||[]).some(x=>x.id===old)?old:(r.data||[])[0]?.id||'');
      }else if(active==='vat'){
        const start=isoDate(bsToAd({year:bsPeriod.year,month:bsPeriod.month,day:1}));const end=isoDate(bsToAd({year:bsPeriod.year,month:bsPeriod.month,day:daysInBsMonth(bsPeriod.year,bsPeriod.month)}));
        const {data:rows,error}=await fetchAllRows(supabase.from('invoices').select('id,invoice_number,invoice_date,invoice_type,subtotal,discount_total,taxable_amount,vat_amount,grand_total,contact_id').eq('business_id',businessId).eq('status','posted').gte('invoice_date',start).lte('invoice_date',end).order('invoice_date').order('id'));
        if(error){
          const snapshot=await getBusinessSnapshot(businessId);
          const cached=snapshot?.vatPeriods?.[`${bsPeriod.year}-${bsPeriod.month}`];
          if(cached){
            setInvoices(cached.invoices||[]);setSavedAt(cached.saved_at||'');
            setSaveNote(t('नेटवर्क उपलब्ध नभएकाले पछिल्लो सुरक्षित VAT विवरण देखाइएको छ।','Network unavailable; showing the last cached VAT period.',lang));
            setLoading(false);return;
          }
          throw error;
        }
        setInvoices(rows);
        setSaveNote('');setSavedAt('');
        const cacheNow=new Date().toISOString();
        try{
          const snapshot=await getBusinessSnapshot(businessId);
          await saveBusinessSnapshot({...snapshot,business_id:businessId,vatPeriods:{...(snapshot?.vatPeriods||{}),[`${bsPeriod.year}-${bsPeriod.month}`]:{invoices:rows,saved_at:cacheNow}}});
        }catch{}
        const {data:authData,error:authError}=await supabase.auth.getUser();
        if(authError)throw authError;
        if(!authData?.user)throw new Error('Sign in is required to save this VAT period.');
        const totals=rows.reduce((a,v)=>{
          const sign=['sales_return','purchase_return'].includes(v.invoice_type)?-1:1;
          if(['sales','sales_return'].includes(v.invoice_type)){a.sales+=sign*Number(v.taxable_amount||0);a.output+=sign*Number(v.vat_amount||0);}
          else{a.purchases+=sign*Number(v.taxable_amount||0);a.input+=sign*Number(v.vat_amount||0);}
          return a;
        },{sales:0,output:0,purchases:0,input:0});
        setSaveNote(t('यस महिनाको VAT विवरण सुरक्षित हुँदैछ…','Saving this month’s VAT summary…',lang));
        const now=new Date().toISOString();
        const {data:saved,error:saveError}=await supabase.from('vat_monthly_summaries').upsert({
          business_id:businessId,
          bs_year:bsPeriod.year,
          bs_month:bsPeriod.month,
          ad_start_date:start,
          ad_end_date:end,
          taxable_sales:totals.sales,
          output_vat:totals.output,
          taxable_purchases:totals.purchases,
          input_vat:totals.input,
          net_vat:totals.output-totals.input,
          invoice_count:rows.length,
          invoice_details:rows.map(v=>({
            invoice_id:v.id,
            invoice_number:v.invoice_number,
            invoice_date:v.invoice_date,
            invoice_type:v.invoice_type,
            contact_id:v.contact_id,
            taxable_amount:v.taxable_amount,
            vat_amount:v.vat_amount,
            grand_total:v.grand_total
          })),
          generated_at:now,
          updated_at:now
        },{onConflict:'business_id,bs_year,bs_month'}).select('id,updated_at').single();
        if(saveError){
          if(saveError.code==='42501'||saveError.code==='PGRST301'){
            setSaveNote(t('यो खातामा विवरण हेर्न मिल्छ, तर स्वतः सुरक्षित गर्न Owner, Admin वा Accountant अनुमति चाहिन्छ।','You can view this report, but auto-saving requires Owner, Admin or Accountant access.',lang));
          }else{
            setSaveNote(t('VAT विवरण स्वतः सुरक्षित हुन सकेन: ','Could not auto-save VAT summary: ',lang)+(saveError.message||''));
          }
        }else{
          setSavedAt(saved?.updated_at||now);
          setSaveNote(t('यो महिनाको VAT विवरण स्वतः सुरक्षित भयो।','This month’s VAT summary was auto-saved.',lang));
        }
      }
    }catch(e){setError(e.message||String(e));}
    setLoading(false);
  },[active,businessId,supabase,bsPeriod]);
  useEffect(()=>{
    load();
    const refresh=()=>load();
    window.addEventListener('online',refresh);
    window.addEventListener('lekhapal:offline-synced',refresh);
    return()=>{window.removeEventListener('online',refresh);window.removeEventListener('lekhapal:offline-synced',refresh);};
  },[load]);
  const stock = useMemo(()=>items.map(i=>{
    const ms=moves.filter(m=>m.item_id===i.id);
    const incoming=ms.reduce((s,m)=>s+Number(m.quantity_in||0),0);
    const outgoing=ms.reduce((s,m)=>s+Number(m.quantity_out||0),0);
    let quantity=Number(i.opening_stock||0), value=quantity*Number(i.purchase_rate||0);
    if(stockCostMethod==='fifo'){
      const layers=quantity>0?[{qty:quantity,cost:Number(i.purchase_rate||0)}]:[];
      for(const m of ms){
        const qtyIn=Number(m.quantity_in||0),qtyOut=Number(m.quantity_out||0),cost=Number(m.unit_cost||0);
        if(qtyIn>0)layers.push({qty:qtyIn,cost});
        let remaining=qtyOut;
        while(remaining>0.0000001&&layers.length){
          const layer=layers[0],used=Math.min(remaining,layer.qty);
          layer.qty-=used;remaining-=used;
          if(layer.qty<=0.0000001)layers.shift();
        }
      }
      quantity=layers.reduce((s,l)=>s+l.qty,0);
      value=layers.reduce((s,l)=>s+l.qty*l.cost,0);
    }else{
      for(const m of ms){
        const qtyIn=Number(m.quantity_in||0),qtyOut=Number(m.quantity_out||0),cost=Number(m.unit_cost||0);
        if(qtyIn>0){quantity+=qtyIn;value+=qtyIn*cost;}
        if(qtyOut>0&&quantity>0){const used=Math.min(qtyOut,quantity);value-=used*(value/quantity);quantity-=used;}
      }
    }
    return {...i,incoming,outgoing,quantity,value};
  }),[items,moves,stockCostMethod]);
  const stockFiltered=stock.filter(x=>`${x.name||''} ${x.item_code||''}`.toLocaleLowerCase().includes(stockSearch.trim().toLocaleLowerCase()));
  const outOfStock=stock.filter(x=>x.quantity<=0.0000001).length;
  const cashLines=entries.filter(x=>x.account_id===accountId);
  const cashAccount=accounts.find(x=>x.id===accountId);
  const opening=(cashAccount?.opening_balance_side==='credit'?-1:1)*Number(cashAccount?.opening_balance||0);
  const cashTotal=cashLines.reduce((s,x)=>s+Number(x.debit||0)-Number(x.credit||0),opening);
  const selectedRecon=reconciliations.find(x=>x.id===selectedReconId);
  const reconLines=statementLines.filter(x=>x.reconciliation_id===selectedReconId);
  const matchedVoucherIds=new Set(reconLines.map(x=>x.matched_voucher_line_id).filter(Boolean));
  const reconLedgerLines=selectedRecon?entries.filter(x=>x.account_id===selectedRecon.account_id&&x.vouchers?.voucher_date>=selectedRecon.statement_start&&x.vouchers?.voucher_date<=selectedRecon.statement_end):[];
  const unmatchedLedgerLines=reconLedgerLines.filter(x=>!matchedVoucherIds.has(x.id));
  const unmatchedStatementLines=reconLines.filter(x=>x.match_status==='unmatched');
  const statementClosing=selectedRecon?Number(selectedRecon.opening_balance||0)+reconLines.reduce((s,x)=>s+Number(x.credit||0)-Number(x.debit||0),0):0;
  const reconAccount=accounts.find(x=>x.id===selectedRecon?.account_id);
  const ledgerOpening=selectedRecon?Number(reconAccount?.opening_balance||0)*(reconAccount?.opening_balance_side==='credit'?-1:1)+entries.filter(x=>x.account_id===selectedRecon.account_id&&x.vouchers?.voucher_date<selectedRecon.statement_start).reduce((s,x)=>s+Number(x.debit||0)-Number(x.credit||0),0):0;
  const openingDifference=selectedRecon?ledgerOpening-Number(selectedRecon.opening_balance||0):0;
  const ledgerClosing=selectedRecon?Number(reconAccount?.opening_balance||0)*(reconAccount?.opening_balance_side==='credit'?-1:1)+entries.filter(x=>x.account_id===selectedRecon.account_id&&x.vouchers?.voucher_date<=selectedRecon.statement_end).reduce((s,x)=>s+Number(x.debit||0)-Number(x.credit||0),0):0;
  async function createReconciliation(e){
    e.preventDefault();setError('');setMessage('');
    if(!accountId){setError(t('पहिले नगद / बैंक खाता छान्नुहोस्।','Select a cash/bank ledger account first.',lang));return;}
    if(!reconForm.statement_start||!reconForm.statement_end||reconForm.statement_start>reconForm.statement_end){setError(t('स्टेटमेन्टको मिति दायरा मिलाउनुहोस्।','Enter a valid statement date range.',lang));return;}
    if(!Number.isFinite(Number(reconForm.opening_balance))||!Number.isFinite(Number(reconForm.closing_balance))||Number(reconForm.opening_balance)<0||Number(reconForm.closing_balance)<0){setError(t('मौज्दात शून्य वा सकारात्मक हुनुपर्छ।','Balances must be zero or positive.',lang));return;}
    const {data,error}=await supabase.from('bank_reconciliations').insert({business_id:businessId,account_id:accountId,statement_start:reconForm.statement_start,statement_end:reconForm.statement_end,opening_balance:Number(reconForm.opening_balance||0),closing_balance:Number(reconForm.closing_balance||0),notes:reconForm.notes||null}).select('id').single();
    if(error){setError(error.message);return;}
    setSelectedReconId(data.id);setMessage(t('बैंक स्टेटमेन्ट सुरक्षित भयो।','Bank statement period saved.',lang));await load();
  }
  async function addStatementLine(e){
    e.preventDefault();if(!selectedRecon||selectedRecon.status!=='draft')return;
    const debit=Number(statementForm.debit||0),credit=Number(statementForm.credit||0);
    if((debit>0)===(credit>0)){setError(t('डेबिट वा क्रेडिटमध्ये एउटा मात्र रकम राख्नुहोस्।','Enter either debit or credit, not both.',lang));return;}
    const {error}=await supabase.from('bank_statement_lines').insert({business_id:businessId,reconciliation_id:selectedReconId,transaction_date:statementForm.transaction_date,description:statementForm.description.trim(),reference:statementForm.reference||null,debit,credit});
    if(error){setError(error.message);return;}
    setStatementForm({...statementForm,description:'',reference:'',debit:'0',credit:'0'});await load();
  }
  async function importStatementCsv(e){
    const file=e.target.files?.[0];if(!file||!selectedRecon)return;
    try{
      const rows=parseCsv(await file.text());if(rows.length<2)throw new Error('CSV has no transaction rows');
      const headers=rows[0].map(x=>x.trim().toLowerCase());
      const idx=(...keys)=>headers.findIndex(h=>keys.some(k=>h===k||h.includes(k)));
      const dateIdx=idx('date'),descIdx=idx('description','details','particular'),debitIdx=idx('debit','withdrawal'),creditIdx=idx('credit','deposit'),refIdx=idx('reference','ref','cheque');
      if(dateIdx<0||descIdx<0||debitIdx<0||creditIdx<0)throw new Error('CSV needs Date, Description, Debit and Credit columns');
      const payload=rows.slice(1).map(row=>({business_id:businessId,reconciliation_id:selectedReconId,transaction_date:csvDate(row[dateIdx]),description:String(row[descIdx]||'').trim(),reference:refIdx>=0?row[refIdx]||null:null,debit:Number(String(row[debitIdx]||'0').replace(/[, ]/g,''))||0,credit:Number(String(row[creditIdx]||'0').replace(/[, ]/g,''))||0})).filter(x=>x.transaction_date&&x.description&&((x.debit>0)!==(x.credit>0)));
      if(!payload.length)throw new Error('No valid CSV rows found');
      const {error}=await supabase.from('bank_statement_lines').insert(payload);if(error)throw error;
      setMessage(t('CSV बाट ','Imported ',lang)+payload.length+t(' कारोबार थपियो।',' statement lines.',lang));await load();
    }catch(err){setError(err.message||String(err));}
    finally{e.target.value='';}
  }
  async function matchStatementLine(line,selectedVoucherLineId=null){
    if(!selectedRecon||selectedRecon.status!=='draft')return;
    const used=new Set(reconLines.filter(x=>x.id!==line.id).map(x=>x.matched_voucher_line_id).filter(Boolean));
    const candidates=entries.filter(x=>x.account_id===selectedRecon.account_id&&!used.has(x.id)&&
      x.vouchers?.voucher_date>=selectedRecon.statement_start&&x.vouchers?.voucher_date<=selectedRecon.statement_end&&
      Math.abs((new Date(x.vouchers?.voucher_date+'T00:00:00')-new Date(line.transaction_date+'T00:00:00'))/86400000)<=3&&
      Math.abs(Number(x.debit||0)-Number(line.credit||0))<=0.01&&Math.abs(Number(x.credit||0)-Number(line.debit||0))<=0.01);
    const chosen=selectedVoucherLineId?candidates.find(x=>x.id===selectedVoucherLineId):(candidates.length===1?candidates[0]:null);
    if(!chosen){setError(selectedVoucherLineId?t('छानिएको लेजर कारोबार मिति वा रकमसँग मिलेन।','Selected ledger entry does not match the date or amount.',lang):candidates.length?t('एकभन्दा बढी मिल्ने लेजर भेटियो; म्यानुअल जाँच गर्नुहोस्।','Multiple ledger matches found; select one manually.',lang):t('मिल्ने लेजर भेटिएन।','No matching ledger entry found.',lang));return;}
    const {error}=await supabase.from('bank_statement_lines').update({matched_voucher_line_id:chosen.id,match_status:'matched'}).eq('id',line.id).eq('reconciliation_id',selectedReconId);
    if(error)setError(error.message);else{setMessage(t('बैंक कारोबार मिलान भयो।','Bank transaction matched.',lang));await load();}
  }
  async function setStatementLineStatus(line,status){
    const {error}=await supabase.from('bank_statement_lines').update({matched_voucher_line_id:null,match_status:status}).eq('id',line.id).eq('reconciliation_id',selectedReconId);
    if(error)setError(error.message);else await load();
  }
  async function finalizeReconciliation(){
    if(!selectedRecon)return;
    const {error}=await supabase.from('bank_reconciliations').update({status:'reconciled'}).eq('id',selectedReconId).eq('status','draft');
    if(error)setError(error.message);else{setMessage(t('बैंक मिलान अन्तिम भयो।','Bank reconciliation finalized.',lang));await load();}
  }
  const vatTotals=invoices.reduce((a,v)=>{
    const sign=['sales_return','purchase_return'].includes(v.invoice_type)?-1:1;
    if(['sales','sales_return'].includes(v.invoice_type)){a.sales+=sign*Number(v.taxable_amount||0);a.output+=sign*Number(v.vat_amount||0);}
    else{a.purchases+=sign*Number(v.taxable_amount||0);a.input+=sign*Number(v.vat_amount||0);}
    return a;
  },{sales:0,output:0,purchases:0,input:0});
  if(!businessId)return <div className="panel module"><h2>{t('पहिले व्यवसाय छान्नुहोस्','Select a business first',lang)}</h2></div>;
  return <div className="panel module">
    <span className="kicker">{active.toUpperCase()} / OPERATIONS</span>
    <h2>{active==='inventory'?t('स्टक मौज्दात','Inventory',lang):active==='cashbank'?t('नगद तथा बैंक किताब','Cash & Bank Book',lang):t('मासिक VAT विवरण','Monthly VAT Summary',lang)}</h2>
    {error&&<div className="account-error">{error}</div>}{message&&<div className="account-success">{message}</div>}
    {active==='inventory'&&<>
      <p>{t('पोस्ट भएका खरिद, बिक्री र फिर्ताका आधारमा सामानको परिमाण।','Item quantities based on posted purchases, sales and returns.',lang)}</p>
      <div className="report-summary"><b>{t('सामान','Items',lang)}: {stock.length}</b><b>{t('स्टक सकिएका सामान','Out of stock',lang)}: {outOfStock}</b><b>{t('स्टक मूल्याङ्कन विधि','Stock costing method',lang)}: {stockCostMethod==='fifo'?'FIFO':'Weighted Average'}</b><b>{t('कुल मौज्दात मूल्य','Total stock value',lang)}: रु. {money(stock.reduce((s,x)=>s+x.value,0))}</b></div>
      <div className="stock-toolbar"><label>{t('सामान खोज्नुहोस्','Search items',lang)}<input value={stockSearch} onChange={e=>setStockSearch(e.target.value)} placeholder={t('नाम वा सामान कोड लेख्नुहोस्','Enter item name or code',lang)}/></label><small>{stockFiltered.length} / {stock.length} {t('सामान देखाइयो','items shown',lang)}</small></div>
      <div className="table-wrap"><table><thead><tr><th>{t('सामान','Item',lang)}</th><th>{t('कोड','Code',lang)}</th><th>{t('एकाइ','Unit',lang)}</th><th>{t('सुरु स्टक','Opening',lang)}</th><th>{t('आएको','In',lang)}</th><th>{t('गएको','Out',lang)}</th><th>{t('हालको स्टक','Balance',lang)}</th><th>{t('अनुमानित मूल्य','Est. Value',lang)}</th><th>{t('अवस्था','Status',lang)}</th></tr></thead><tbody>{stockFiltered.map(x=><tr key={x.id} className={x.quantity<=0.0000001?'stock-empty-row':''}><td>{x.name}</td><td>{x.item_code||'—'}</td><td>{x.unit}</td><td>{money(x.opening_stock)}</td><td>{money(x.incoming)}</td><td>{money(x.outgoing)}</td><td>{money(x.quantity)}</td><td>{money(x.value)}</td><td><span className={x.quantity<=0.0000001?'stock-status-empty':'stock-status-ok'}>{x.quantity<=0.0000001?t('स्टक सकियो','Out of stock',lang):t('उपलब्ध','Available',lang)}</span></td></tr>)}{!stockFiltered.length&&<tr><td colSpan="9">{t('खोजिएको सामान भेटिएन।','No matching items.',lang)}</td></tr>}</tbody></table></div>
      <button className="lightbtn" onClick={()=>downloadCsv('lekhapal-stock.csv',[[ 'Item','Code','Unit','Opening','In','Out','Balance','Estimated Value'],...stock.map(x=>[x.name,x.item_code,x.unit,x.opening_stock,x.incoming,x.outgoing,x.quantity,x.value])])}>{t('Excel / CSV डाउनलोड','Download CSV for Excel',lang)}</button>
      <p className="module-note">{t('मौज्दात मूल्य प्रारम्भिक स्टक र पोस्ट भएका स्टक आवागमनका लागत तहबाट गणना हुन्छ। यो प्रतिवेदनको मूल्यलाई आफ्नो स्टक लेजरसँग मिलाएर जाँच गर्नुहोस्।','Stock value is calculated from opening stock and the cost layers of posted stock movements. Reconcile this report with your stock ledger.',lang)}</p>
    </>}
    {active==='cashbank'&&<>
      <label>{t('नगद / बैंक खाता','Cash / Bank account',lang)} <select value={accountId} onChange={e=>setAccountId(e.target.value)}><option value="">{t('खाता छान्नुहोस्','Select account',lang)}</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.code? a.code+' · ':''}{a.name}</option>)}</select></label>
      <div className="report-summary"><b>{t('खाता','Account',lang)}: {cashAccount?.name||'—'}</b><b>{t('हालको लेजर मौज्दात','Current ledger balance',lang)}: रु. {money(cashTotal)}</b></div>
      <div className="table-wrap"><table><thead><tr><th>{t('मिति','Date',lang)}</th><th>{t('भौचर नं.','Voucher No.',lang)}</th><th>{t('विवरण','Description',lang)}</th><th>{t('डेबिट','Debit',lang)}</th><th>{t('क्रेडिट','Credit',lang)}</th><th>{t('मौज्दात','Balance',lang)}</th></tr></thead><tbody>{(()=>{let bal=opening;return cashLines.map(x=>{bal+=Number(x.debit||0)-Number(x.credit||0);return <tr key={x.id}><td>{x.vouchers?.voucher_date}</td><td>{x.vouchers?.voucher_number}</td><td>{x.description||'—'}</td><td>{money(x.debit)}</td><td>{money(x.credit)}</td><td>{money(bal)}</td></tr>})})()}{!cashLines.length&&<tr><td colSpan="6">{t('यस खातामा पोस्ट भएको कारोबार छैन।','No posted transactions for this account.',lang)}</td></tr>}</tbody></table></div>
      <button className="lightbtn" disabled={!accountId} onClick={()=>downloadCsv('lekhapal-cash-bank.csv',[[ 'Date','Voucher','Description','Debit','Credit'],...cashLines.map(x=>[x.vouchers?.voucher_date,x.vouchers?.voucher_number,x.description,x.debit,x.credit])])}>{t('CSV डाउनलोड','Download CSV',lang)}</button>
      <section className="invoice-list">
        <h3>{t('बैंक स्टेटमेन्ट मिलान','Bank Reconciliation',lang)}</h3>
        <p>{t('CSV स्टेटमेन्ट आयात गरी बैंक कारोबारलाई लेजरसँग मिलाउनुहोस्।','Import a bank CSV statement and match transactions to the ledger.',lang)}</p>
        <form className="report-controls" onSubmit={createReconciliation}>
          <label>{t('स्टेटमेन्ट सुरु','Statement From',lang)}<input type="date" required value={reconForm.statement_start} onChange={e=>setReconForm({...reconForm,statement_start:e.target.value})}/></label>
          <label>{t('स्टेटमेन्ट अन्त्य','Statement To',lang)}<input type="date" required value={reconForm.statement_end} onChange={e=>setReconForm({...reconForm,statement_end:e.target.value})}/></label>
          <label>{t('सुरु मौज्दात','Opening Balance',lang)}<input type="number" step="0.01" value={reconForm.opening_balance} onChange={e=>setReconForm({...reconForm,opening_balance:e.target.value})}/></label>
          <label>{t('स्टेटमेन्ट अन्तिम मौज्दात','Statement Closing Balance',lang)}<input type="number" step="0.01" value={reconForm.closing_balance} onChange={e=>setReconForm({...reconForm,closing_balance:e.target.value})}/></label>
          <button className="primary" disabled={!accountId}>{t('नयाँ मिलान सुरु गर्नुहोस्','Start Reconciliation',lang)}</button>
        </form>
        <label>{t('मिलान अवधि','Reconciliation Period',lang)}<select value={selectedReconId} onChange={e=>setSelectedReconId(e.target.value)}><option value="">{t('अवधि छान्नुहोस्','Select a period',lang)}</option>{reconciliations.map(r=><option key={r.id} value={r.id}>{r.statement_start} – {r.statement_end} · {r.status}</option>)}</select></label>
        {selectedRecon&&<>
          <div className="report-summary"><b>{t('बैंक स्टेटमेन्ट सुरु मौज्दात','Statement Opening',lang)}: रु. {money(selectedRecon.opening_balance)}</b><b>{t('लेजर सुरु मौज्दात','Ledger Opening',lang)}: रु. {money(ledgerOpening)}</b><b>{t('सुरु मौज्दात फरक','Opening Difference',lang)}: रु. {money(openingDifference)}</b><b>{t('बैंक स्टेटमेन्ट अन्तिम मौज्दात','Statement Closing',lang)}: रु. {money(selectedRecon.closing_balance)}</b><b>{t('लेजर अन्तिम मौज्दात','Ledger Closing',lang)}: रु. {money(ledgerClosing)}</b><b>{t('मिलान हुन बाँकी स्टेटमेन्ट','Unmatched Statement',lang)}: {unmatchedStatementLines.length}</b><b>{t('मिलान हुन बाँकी लेजर','Unmatched Ledger',lang)}: {unmatchedLedgerLines.length}</b></div>
          {selectedRecon.status==='draft'&&<>
            <form className="report-controls" onSubmit={addStatementLine}>
              <label>{t('मिति','Date',lang)}<input type="date" required value={statementForm.transaction_date} onChange={e=>setStatementForm({...statementForm,transaction_date:e.target.value})}/></label>
              <label>{t('विवरण','Description',lang)}<input required value={statementForm.description} onChange={e=>setStatementForm({...statementForm,description:e.target.value})}/></label>
              <label>{t('रेफरेन्स','Reference',lang)}<input value={statementForm.reference} onChange={e=>setStatementForm({...statementForm,reference:e.target.value})}/></label>
              <label>{t('डेबिट / निकासी','Debit / Withdrawal',lang)}<input type="number" min="0" step="0.01" value={statementForm.debit} onChange={e=>setStatementForm({...statementForm,debit:e.target.value,credit:'0'})}/></label>
              <label>{t('क्रेडिट / जम्मा','Credit / Deposit',lang)}<input type="number" min="0" step="0.01" value={statementForm.credit} onChange={e=>setStatementForm({...statementForm,credit:e.target.value,debit:'0'})}/></label>
              <button className="primary">{t('कारोबार थप्नुहोस्','Add Statement Line',lang)}</button>
            </form>
            <label>{t('CSV स्टेटमेन्ट आयात','Import CSV Statement',lang)}<input type="file" accept=".csv,text/csv" onChange={importStatementCsv}/></label>
          </>}
          <div className="table-wrap"><table><thead><tr><th>{t('मिति','Date',lang)}</th><th>{t('विवरण','Description',lang)}</th><th>{t('रेफरेन्स','Reference',lang)}</th><th>{t('डेबिट','Debit',lang)}</th><th>{t('क्रेडिट','Credit',lang)}</th><th>{t('स्थिति','Status',lang)}</th><th>{t('कार्य','Action',lang)}</th></tr></thead><tbody>{reconLines.map(line=><tr key={line.id}><td>{line.transaction_date}</td><td>{line.description}</td><td>{line.reference||'—'}</td><td>{money(line.debit)}</td><td>{money(line.credit)}</td><td>{line.match_status}</td><td>{selectedRecon.status==='draft'&&<div style={{display:'flex',gap:5}}>{line.match_status==='matched'?<button type="button" className="lightbtn" onClick={()=>setStatementLineStatus(line,'unmatched')}>{t('मिलान हटाउनुहोस्','Unmatch',lang)}</button>:<><button type="button" className="lightbtn" onClick={()=>matchStatementLine(line)}>{t('लेजरसँग मिलाउनुहोस्','Auto Match',lang)}</button><select aria-label={t('म्यानुअल लेजर मिलान','Manual ledger match',lang)} defaultValue="" onChange={e=>{if(e.target.value)matchStatementLine(line,e.target.value);}}><option value="">{t('म्यानुअल मिलान','Manual match',lang)}</option>{entries.filter(x=>x.account_id===selectedRecon.account_id&&!matchedVoucherIds.has(x.id)&&x.vouchers?.voucher_date>=selectedRecon.statement_start&&x.vouchers?.voucher_date<=selectedRecon.statement_end&&Math.abs((new Date(x.vouchers?.voucher_date+'T00:00:00')-new Date(line.transaction_date+'T00:00:00'))/86400000)<=3&&Math.abs(Number(x.debit||0)-Number(line.credit||0))<=0.01&&Math.abs(Number(x.credit||0)-Number(line.debit||0))<=0.01).map(x=><option key={x.id} value={x.id}>{x.vouchers?.voucher_date} · {x.vouchers?.voucher_number} · {money(x.debit||x.credit)}</option>)}</select><button type="button" className="textbtn" onClick={()=>setStatementLineStatus(line,'ignored')}>{t('छोड्नुहोस्','Ignore',lang)}</button></>}</div>}</td></tr>)}{!reconLines.length&&<tr><td colSpan="7">{t('स्टेटमेन्ट लाइन थप्नुहोस् वा CSV आयात गर्नुहोस्।','Add statement lines or import a CSV.',lang)}</td></tr>}</tbody></table></div>
          {selectedRecon.status==='draft'&&<button className="primary" onClick={finalizeReconciliation} disabled={unmatchedStatementLines.length>0||unmatchedLedgerLines.length>0||Math.abs(statementClosing-Number(selectedRecon.closing_balance))>0.01||Math.abs(ledgerClosing-Number(selectedRecon.closing_balance))>0.01}>{t('मिलान अन्तिम गर्नुहोस्','Finalize Reconciliation',lang)}</button>}
        </>}
        {!reconciliations.length&&<p className="module-note">{t('पहिले Chart of Accounts मा नगद वा बैंकको Asset खाता बनाउनुहोस्।','First create a Cash or Bank asset account in Chart of Accounts.',lang)}</p>}
      </section>
    </>}
    {active==='vat'&&<>
      <div className="report-controls"><label>{t('नेपाली महिना','Nepali Month',lang)}<select value={bsPeriod.month} onChange={e=>setBsPeriod(old=>({...old,month:Number(e.target.value)}))}>{Array.from({length:12},(_,i)=>i+1).map(m=><option key={m} value={m}>{formatBs({year:bsPeriod.year,month:m,day:1},'MMMM',{locale:lang==='en'?'en':'ne'})}</option>)}</select></label><label>{t('विक्रम संवत् वर्ष','BS Year',lang)}<select value={bsPeriod.year} onChange={e=>setBsPeriod(old=>({...old,year:Number(e.target.value)}))}>{Array.from({length:2100-1975+1},(_,i)=>2100-i).map(y=><option key={y} value={y}>{y}</option>)}</select></label><small>{t('AD अवधि','AD period',lang)}: {isoDate(bsToAd({year:bsPeriod.year,month:bsPeriod.month,day:1}))} – {isoDate(bsToAd({year:bsPeriod.year,month:bsPeriod.month,day:daysInBsMonth(bsPeriod.year,bsPeriod.month)}))}</small></div>
      <div className="report-summary"><b>{t('करयोग्य बिक्री','Taxable sales',lang)}: रु. {money(vatTotals.sales)}</b><b>{t('Output VAT','Output VAT',lang)}: रु. {money(vatTotals.output)}</b><b>{t('करयोग्य खरिद','Taxable purchases',lang)}: रु. {money(vatTotals.purchases)}</b><b>{t('Input VAT','Input VAT',lang)}: रु. {money(vatTotals.input)}</b><b>{t('खुद VAT','Net VAT',lang)}: रु. {money(vatTotals.output-vatTotals.input)}</b></div>
      {saveNote&&<p className="module-note" role="status">{saveNote}{savedAt&&' · '+new Date(savedAt).toLocaleString(lang==='en'?'en-GB':'ne-NP')}</p>}
      <div className="table-wrap"><table><thead><tr><th>{t('मिति','Date',lang)}</th><th>{t('बिल नं.','Invoice No.',lang)}</th><th>{t('प्रकार','Type',lang)}</th><th>{t('करयोग्य रकम','Taxable',lang)}</th><th>{t('VAT','VAT',lang)}</th><th>{t('जम्मा','Total',lang)}</th></tr></thead><tbody>{invoices.map(v=><tr key={v.id}><td>{dualDate(v.invoice_date)}</td><td>{v.invoice_number}</td><td>{v.invoice_type}</td><td>{money(v.taxable_amount)}</td><td>{money(v.vat_amount)}</td><td>{money(v.grand_total)}</td></tr>)}{!invoices.length&&<tr><td colSpan="6">{t('यो महिनामा पोस्ट भएको बिल छैन।','No posted invoices for this month.',lang)}</td></tr>}</tbody></table></div>
      <button className="lightbtn" onClick={()=>downloadCsv('lekhapal-vat-'+bsPeriod.year+'-'+String(bsPeriod.month).padStart(2,'0')+'.csv',[[ 'Date','Invoice','Type','Taxable','VAT','Total'],...invoices.map(v=>[v.invoice_date,v.invoice_number,v.invoice_type,v.taxable_amount,v.vat_amount,v.grand_total])])}>{t('VAT विवरण CSV डाउनलोड','Download VAT CSV',lang)}</button>
      <p className="module-note">{t('यो पोस्ट भएका बिलको मासिक सारांश हो; आधिकारिक VAT return, कर छुट/समायोजन, credit note matching र IRD filing अझै समावेश छैन।','This is a monthly summary of posted invoices, not an official VAT return. Exemptions, adjustments, credit-note matching and IRD filing are not included.',lang)}</p>
    </>}
    {loading&&<p>{t('लोड हुँदैछ…','Loading…',lang)}</p>}
  </div>;
}
