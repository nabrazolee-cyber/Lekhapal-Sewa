import { useCallback, useEffect, useMemo, useState } from 'react';
import { adToBs, bsToAd, formatBs, daysInBsMonth } from '@inicrea/bikram-sambat-core';
import { fetchAllRows } from './lib/fetchAllRows.js';
import { nepalTodayIso } from './lib/nepalFiscalYear.js';

const t = (ne,en,lang) => lang==='en'?en:ne;
const money = n => new Intl.NumberFormat('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(n||0));
const isoDate = date => [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
const currentBsMonth = () => {const d=adToBs(nepalTodayIso());return {year:d.year,month:d.month};};
const dualDate = value => {if(!value)return '—';try{const d=adToBs(value);return `${value} / ${d.year}-${String(d.month).padStart(2,'0')}-${String(d.day).padStart(2,'0')}`;}catch{return value;}};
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
  const [accountId,setAccountId]=useState('');
  const [bsPeriod,setBsPeriod]=useState(currentBsMonth);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const [saveNote,setSaveNote]=useState('');
  const [savedAt,setSavedAt]=useState('');
  const load=useCallback(async()=>{
    if(!businessId||!supabase){setItems([]);setMoves([]);setAccounts([]);setEntries([]);setInvoices([]);return;}
    setLoading(true);setError('');
    try{
      if(active==='inventory'){
        const [i,m,b]=await Promise.all([
          supabase.from('items').select('id,name,item_code,unit,item_type,opening_stock,purchase_rate').eq('business_id',businessId).eq('item_type','goods').order('name'),
          fetchAllRows(supabase.from('stock_movements').select('id,item_id,movement_date,created_at,movement_type,quantity_in,quantity_out,unit_cost,invoice_id').eq('business_id',businessId).order('movement_date',{ascending:true}).order('created_at',{ascending:true}).order('id',{ascending:true})),
          supabase.from('businesses').select('stock_cost_method').eq('id',businessId).single()
        ]);
        if(i.error||m.error)throw i.error||m.error;
        if(b.error)throw b.error;
        setItems(i.data||[]);setMoves(m.data||[]);setStockCostMethod(b.data?.stock_cost_method||'weighted_average');
      }else if(active==='cashbank'){
        const [a,v]=await Promise.all([
          supabase.from('accounts').select('id,code,name,opening_balance,opening_balance_side').eq('business_id',businessId).eq('account_type','asset').eq('is_active',true).order('name'),
          fetchAllRows(supabase.from('voucher_lines').select('id,account_id,debit,credit,description,vouchers!inner(voucher_number,voucher_date,status)').eq('business_id',businessId).eq('vouchers.status','posted').order('voucher_date',{referencedTable:'vouchers',ascending:true}).order('id',{ascending:true}))
        ]);
        if(a.error||v.error)throw a.error||v.error;
        setAccounts(a.data||[]);setEntries(v.data||[]);
        setAccountId(old=>(a.data||[]).some(x=>x.id===old)?old:(a.data||[])[0]?.id||'');
      }else if(active==='vat'){
        const start=isoDate(bsToAd({year:bsPeriod.year,month:bsPeriod.month,day:1}));const end=isoDate(bsToAd({year:bsPeriod.year,month:bsPeriod.month,day:daysInBsMonth(bsPeriod.year,bsPeriod.month)}));
        const {data:rows,error}=await fetchAllRows(supabase.from('invoices').select('id,invoice_number,invoice_date,invoice_type,subtotal,discount_total,taxable_amount,vat_amount,grand_total,contact_id').eq('business_id',businessId).eq('status','posted').gte('invoice_date',start).lte('invoice_date',end).order('invoice_date').order('id'));
        if(error)throw error;
        setInvoices(rows);
        setSaveNote('');setSavedAt('');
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
  useEffect(()=>{load();},[load]);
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
  const cashLines=entries.filter(x=>x.account_id===accountId);
  const cashAccount=accounts.find(x=>x.id===accountId);
  const opening=(cashAccount?.opening_balance_side==='credit'?-1:1)*Number(cashAccount?.opening_balance||0);
  const cashTotal=cashLines.reduce((s,x)=>s+Number(x.debit||0)-Number(x.credit||0),opening);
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
      <div className="report-summary"><b>{t('सामान','Items',lang)}: {stock.length}</b><b>{t('स्टक मूल्याङ्कन विधि','Stock costing method',lang)}: {stockCostMethod==='fifo'?'FIFO':'Weighted Average'}</b><b>{t('कुल मौज्दात मूल्य','Total stock value',lang)}: रु. {money(stock.reduce((s,x)=>s+x.value,0))}</b></div>
      <div className="table-wrap"><table><thead><tr><th>{t('सामान','Item',lang)}</th><th>{t('कोड','Code',lang)}</th><th>{t('एकाइ','Unit',lang)}</th><th>{t('सुरु स्टक','Opening',lang)}</th><th>{t('आएको','In',lang)}</th><th>{t('गएको','Out',lang)}</th><th>{t('हालको स्टक','Balance',lang)}</th><th>{t('अनुमानित मूल्य','Est. Value',lang)}</th></tr></thead><tbody>{stock.map(x=><tr key={x.id}><td>{x.name}</td><td>{x.item_code||'—'}</td><td>{x.unit}</td><td>{money(x.opening_stock)}</td><td>{money(x.incoming)}</td><td>{money(x.outgoing)}</td><td>{money(x.quantity)}</td><td>{money(x.value)}</td></tr>)}{!stock.length&&<tr><td colSpan="8">{t('सामान छैन।','No goods found.',lang)}</td></tr>}</tbody></table></div>
      <button className="lightbtn" onClick={()=>downloadCsv('lekhapal-stock.csv',[[ 'Item','Code','Unit','Opening','In','Out','Balance','Estimated Value'],...stock.map(x=>[x.name,x.item_code,x.unit,x.opening_stock,x.incoming,x.outgoing,x.quantity,x.value])])}>{t('Excel / CSV डाउनलोड','Download CSV for Excel',lang)}</button>
      <p className="module-note">{t('मौज्दात मूल्य प्रारम्भिक स्टक र पोस्ट भएका स्टक आवागमनका लागत तहबाट गणना हुन्छ। यो प्रतिवेदनको मूल्यलाई आफ्नो स्टक लेजरसँग मिलाएर जाँच गर्नुहोस्।','Stock value is calculated from opening stock and the cost layers of posted stock movements. Reconcile this report with your stock ledger.',lang)}</p>
    </>}
    {active==='cashbank'&&<>
      <label>{t('नगद / बैंक खाता','Cash / Bank account',lang)} <select value={accountId} onChange={e=>setAccountId(e.target.value)}><option value="">{t('खाता छान्नुहोस्','Select account',lang)}</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.code? a.code+' · ':''}{a.name}</option>)}</select></label>
      <div className="report-summary"><b>{t('खाता','Account',lang)}: {cashAccount?.name||'—'}</b><b>{t('हालको लेजर मौज्दात','Current ledger balance',lang)}: रु. {money(cashTotal)}</b></div>
      <div className="table-wrap"><table><thead><tr><th>{t('मिति','Date',lang)}</th><th>{t('भौचर नं.','Voucher No.',lang)}</th><th>{t('विवरण','Description',lang)}</th><th>{t('डेबिट','Debit',lang)}</th><th>{t('क्रेडिट','Credit',lang)}</th><th>{t('मौज्दात','Balance',lang)}</th></tr></thead><tbody>{(()=>{let bal=opening;return cashLines.map(x=>{bal+=Number(x.debit||0)-Number(x.credit||0);return <tr key={x.id}><td>{x.vouchers?.voucher_date}</td><td>{x.vouchers?.voucher_number}</td><td>{x.description||'—'}</td><td>{money(x.debit)}</td><td>{money(x.credit)}</td><td>{money(bal)}</td></tr>})})()}{!cashLines.length&&<tr><td colSpan="6">{t('यस खातामा पोस्ट भएको कारोबार छैन।','No posted transactions for this account.',lang)}</td></tr>}</tbody></table></div>
      <button className="lightbtn" disabled={!accountId} onClick={()=>downloadCsv('lekhapal-cash-bank.csv',[[ 'Date','Voucher','Description','Debit','Credit'],...cashLines.map(x=>[x.vouchers?.voucher_date,x.vouchers?.voucher_number,x.description,x.debit,x.credit])])}>{t('CSV डाउनलोड','Download CSV',lang)}</button>
      <p className="module-note">{t('यो लेजरमा आधारित नगद/बैंक किताब हो। बैंक मिलान र कारोबार आयात सुविधा पछि जोडिनेछ।','This cash/bank book is derived from posted ledger entries. Bank reconciliation and statement import remain future work.',lang)}</p>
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
