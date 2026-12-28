import { useCallback, useEffect, useMemo, useState } from 'react';
import DualDateField from './DualDateField.jsx';
import { adToBs } from '@inicrea/bikram-sambat-core';
import { fetchAllRows } from './lib/fetchAllRows.js';
import { nepalTodayIso } from './lib/nepalFiscalYear.js';

const money=n=>new Intl.NumberFormat('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(n||0));
const types={asset:['सम्पत्ति','Asset'],liability:['दायित्व','Liability'],equity:['पूँजी','Equity'],income:['आम्दानी','Income'],expense:['खर्च','Expense']};
const amount=n=>Math.round((Number(n)||0)*100)/100;
const csvCell=value=>'"'+String(value??'').replaceAll('"','""')+'"';

export default function ReportsModule({businessId,supabase,lang='ne'}){
 const en=lang==='en',t=(a,b)=>en?b:a;
 const [accounts,setAccounts]=useState([]),[lines,setLines]=useState([]),[invoices,setInvoices]=useState([]),[contacts,setContacts]=useState([]);
 const [ageingType,setAgeingType]=useState('receivable');
 const [partyId,setPartyId]=useState(''),[partyType,setPartyType]=useState('receivable');
 const [mode,setMode]=useState('trial'),[accountId,setAccountId]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState('');
 const [loading,setLoading]=useState(false),[error,setError]=useState('');
 const load=useCallback(async()=>{
  if(!businessId||!supabase){setAccounts([]);setLines([]);setInvoices([]);setContacts([]);return;}
  setLoading(true);setError('');
  try{
   const a=await fetchAllRows(supabase.from('accounts').select('id,code,name,account_type,opening_balance,opening_balance_side').eq('business_id',businessId).eq('is_active',true).order('code').order('id'));
   if(a.error)throw a.error;
   const vouchers=[];
   for(let offset=0;;offset+=1000){
    const page=await supabase.from('vouchers').select('id,voucher_number,voucher_date,voucher_type,reference_number').eq('business_id',businessId).eq('status','posted').order('voucher_date').order('voucher_number').range(offset,offset+999);
    if(page.error)throw page.error;
    vouchers.push(...(page.data||[]));
    if((page.data||[]).length<1000)break;
   }
   const voucherById=new Map(vouchers.map(v=>[v.id,v]));
   const allLines=[];
   for(let i=0;i<vouchers.length;i+=200){
    const ids=vouchers.slice(i,i+200).map(v=>v.id);
    if(!ids.length)continue;
    const result=await supabase.from('voucher_lines').select('voucher_id,account_id,contact_id,debit,credit,description,line_order').eq('business_id',businessId).in('voucher_id',ids).order('line_order');
    if(result.error)throw result.error;
    allLines.push(...(result.data||[]).map(line=>({...line,voucher:voucherById.get(line.voucher_id)})));
   }
   const [invoiceResult,contactResult]=await Promise.all([
    fetchAllRows(supabase.from('invoices').select('id,invoice_type,invoice_number,invoice_date,contact_id,original_invoice_id,grand_total,status').eq('business_id',businessId).eq('status','posted').order('invoice_date').order('id')),
    fetchAllRows(supabase.from('contacts').select('id,name,contact_type,opening_balance,balance_side').eq('business_id',businessId).order('name'))
   ]);
   if(invoiceResult.error||contactResult.error)throw invoiceResult.error||contactResult.error;
   setAccounts(a.data||[]);setLines(allLines);setInvoices(invoiceResult.data||[]);setContacts(contactResult.data||[]);
   setAccountId(old=>(a.data||[]).some(x=>x.id===old)?old:(a.data||[])[0]?.id||'');
   setPartyId(old=>(contactResult.data||[]).some(x=>x.id===old)?old:(contactResult.data||[])[0]?.id||'');
  }catch(e){setError(e.message||String(e));}
  finally{setLoading(false);}
 },[businessId,supabase]);
 useEffect(()=>{load();},[load]);

 const throughDate=useMemo(()=>lines.filter(x=>!to||x.voucher?.voucher_date<=to),[lines,to]);
 const period=useMemo(()=>throughDate.filter(x=>(!from||x.voucher?.voucher_date>=from)),[throughDate,from]);
 const balanceRows=useMemo(()=>accounts.map(a=>{
  const opening=Number(a.opening_balance||0)*(a.opening_balance_side==='credit'?-1:1);
  const movement=throughDate.filter(l=>l.account_id===a.id).reduce((s,l)=>s+Number(l.debit||0)-Number(l.credit||0),0);
  const net=amount(opening+movement);
  return {...a,net,debitBalance:Math.max(0,net),creditBalance:Math.max(0,-net)};
 }),[accounts,throughDate]);
 const trialTotals=balanceRows.reduce((s,a)=>({debit:s.debit+a.debitBalance,credit:s.credit+a.creditBalance}),{debit:0,credit:0});
 const periodByAccount=useMemo(()=>accounts.map(a=>{
  const entries=period.filter(l=>l.account_id===a.id);
  const debit=amount(entries.reduce((s,l)=>s+Number(l.debit||0),0));
  const credit=amount(entries.reduce((s,l)=>s+Number(l.credit||0),0));
  return {...a,debit,credit,net:amount(debit-credit)};
 }),[accounts,period]);
 const incomeRows=periodByAccount.filter(a=>a.account_type==='income');
 const expenseRows=periodByAccount.filter(a=>a.account_type==='expense');
 const income=amount(incomeRows.reduce((s,a)=>s-a.net,0));
 const expenses=amount(expenseRows.reduce((s,a)=>s+a.net,0));
 const profit=amount(income-expenses);
 const cumulativeIncome=amount(accounts.filter(a=>a.account_type==='income').reduce((sum,a)=>sum+throughDate.filter(l=>l.account_id===a.id).reduce((v,l)=>v+Number(l.credit||0)-Number(l.debit||0),0),0));
 const cumulativeExpenses=amount(accounts.filter(a=>a.account_type==='expense').reduce((sum,a)=>sum+throughDate.filter(l=>l.account_id===a.id).reduce((v,l)=>v+Number(l.debit||0)-Number(l.credit||0),0),0));
 const balanceSheetProfit=amount(cumulativeIncome-cumulativeExpenses);
 const ledger=useMemo(()=>{
  const selected=accounts.find(a=>a.id===accountId);
  if(!selected)return {opening:0,rows:[],closing:0};
  const openingBase=Number(selected.opening_balance||0)*(selected.opening_balance_side==='credit'?-1:1);
  const before=lines.filter(l=>l.account_id===accountId&&(!from||l.voucher?.voucher_date<from)&&(!to||l.voucher?.voucher_date<=to));
  let running=amount(openingBase+before.reduce((s,l)=>s+Number(l.debit||0)-Number(l.credit||0),0));
  const opening=running;
  const rows=lines.filter(l=>l.account_id===accountId&&(!from||l.voucher?.voucher_date>=from)&&(!to||l.voucher?.voucher_date<=to))
   .sort((a,b)=>(a.voucher?.voucher_date||'').localeCompare(b.voucher?.voucher_date||'')||(a.voucher?.voucher_number||'').localeCompare(b.voucher?.voucher_number||''))
   .map(l=>{running=amount(running+Number(l.debit||0)-Number(l.credit||0));return {...l,running};});
  return {opening,rows,closing:running};
 },[accounts,lines,accountId,from,to]);
 const assets=balanceRows.filter(a=>a.account_type==='asset');
 const liabilities=balanceRows.filter(a=>a.account_type==='liability'||a.account_type==='equity');
 const assetTotal=amount(assets.reduce((s,a)=>s+a.debitBalance-a.creditBalance,0));
 const liabilityEquityTotal=amount(liabilities.reduce((s,a)=>s+a.creditBalance-a.debitBalance,0)+balanceSheetProfit);
 const ageingRows=useMemo(()=>{
  const asOf=to||nepalTodayIso();
  const baseType=ageingType==='receivable'?'sales':'purchase';
  const returnType=ageingType==='receivable'?'sales_return':'purchase_return';
  const accountCode=ageingType==='receivable'?'SYS-AR':'SYS-AP';
  const normalSide=ageingType==='receivable'?'debit':'credit';
  const controlAccount=accounts.find(a=>a.code===accountCode);
  const returnTotals=new Map();
  for(const r of invoices.filter(x=>x.invoice_type===returnType&&x.invoice_date<=asOf&&x.original_invoice_id)){
   returnTotals.set(r.original_invoice_id,(returnTotals.get(r.original_invoice_id)||0)+Number(r.grand_total||0));
  }
  const docs=invoices.filter(x=>x.invoice_type===baseType&&x.invoice_date<=asOf)
   .map(x=>({...x,amount:Math.max(0,amount(Number(x.grand_total||0)-(returnTotals.get(x.id)||0)))}))
   .filter(x=>x.amount>0).sort((a,b)=>a.invoice_date.localeCompare(b.invoice_date)||a.invoice_number.localeCompare(b.invoice_number));
  const settlements=new Map();
  if(controlAccount){
   for(const l of lines.filter(x=>x.account_id===controlAccount.id&&x.voucher?.voucher_date<=asOf&&
     !['sales','purchase','sales_return','purchase_return'].includes(x.voucher?.voucher_type))){
    const net=ageingType==='receivable'?Number(l.credit||0)-Number(l.debit||0):Number(l.debit||0)-Number(l.credit||0);
    const key=l.contact_id||'__no_contact__';settlements.set(key,(settlements.get(key)||0)+net);
   }
  }
  const byContact=new Map();
  for(const d of docs){const key=d.contact_id||'__no_contact__';if(!byContact.has(key))byContact.set(key,[]);byContact.get(key).push(d);}
  const contactById=new Map(contacts.map(x=>[x.id,x]));
  const allIds=new Set([...byContact.keys(),...settlements.keys(),...contacts.filter(x=>Number(x.opening_balance||0)!==0).map(x=>x.id)]);
  const result=[];let totalAdvance=0;
  for(const key of allIds){
   const contactId=key==='__no_contact__'?null:key;
   const party=contactById.get(contactId);
   const openingAmount=party?Number(party.opening_balance||0)*(party.balance_side===normalSide?1:-1):0;
   const settlement=settlements.get(key)||0;
   let openingDue=0,available=0;
   if(openingAmount>0){openingDue=Math.max(0,openingAmount-settlement);available=Math.max(0,settlement-openingAmount);}
   else{available=-openingAmount+settlement;if(available<0){openingDue=-available;available=0;}}
   if(openingDue>0){
    result.push({id:'opening-'+(contactId||'none'),contactName:party?.name||'—',invoice_number:t('प्रारम्भिक बाँकी / समायोजन','Opening Balance / Adjustment'),invoice_date:null,amount:amount(openingDue+Math.max(0,openingAmount-openingDue)),paid:amount(Math.max(0,openingAmount-openingDue)),outstanding:amount(openingDue),ageDays:null,current:0,days31_60:0,days61_90:0,over90:0,isOpening:true});
   }
   for(const d of byContact.get(key)||[]){
    const paid=Math.min(d.amount,available);available-=paid;
    const outstanding=amount(d.amount-paid);if(outstanding<=0)continue;
    const days=Math.max(0,Math.floor((Date.parse(asOf+'T00:00:00')-Date.parse(d.invoice_date+'T00:00:00'))/86400000));
    result.push({...d,contactName:party?.name||'—',paid:amount(paid),outstanding,ageDays:days,isOpening:false,
     current:days<=30?outstanding:0,days31_60:days>30&&days<=60?outstanding:0,days61_90:days>60&&days<=90?outstanding:0,over90:days>90?outstanding:0});
   }
   if(available>0){
    totalAdvance+=available;
    result.push({id:'advance-'+(contactId||'none'),contactName:party?.name||'—',invoice_number:t('अग्रिम / बढी प्राप्त','Unallocated Advance'),invoice_date:null,amount:0,paid:0,outstanding:0,advance:amount(available),ageDays:null,current:0,days31_60:0,days61_90:0,over90:0,isAdvance:true});
   }
  }
  result.sort((a,b)=>a.contactName.localeCompare(b.contactName)||(a.isOpening?-1:b.isOpening?1:0)||String(a.invoice_date||'').localeCompare(String(b.invoice_date||'')));
  result.totalAdvance=amount(totalAdvance);
  result.openingOutstanding=amount(result.filter(x=>x.isOpening).reduce((s,x)=>s+x.outstanding,0));
  return result;
 },[to,ageingType,accounts,invoices,lines,contacts]);
 const ageingTotals=ageingRows.reduce((s,r)=>({current:s.current+r.current,days31_60:s.days31_60+r.days31_60,days61_90:s.days61_90+r.days61_90,over90:s.over90+r.over90,outstanding:s.outstanding+r.outstanding}),{current:0,days31_60:0,days61_90:0,over90:0,outstanding:0});
 ageingTotals.openingOutstanding=ageingRows.openingOutstanding||0;ageingTotals.advance=ageingRows.totalAdvance||0;ageingTotals.netAfterAdvance=amount(ageingTotals.outstanding-ageingTotals.advance);
 const partyLedger=useMemo(()=>{const party=contacts.find(x=>x.id===partyId);if(!party)return {party:null,account:null,opening:0,rows:[],closing:0};const account=accounts.find(x=>x.code===(partyType==='receivable'?'SYS-AR':'SYS-AP'));if(!account)return {party,account:null,opening:0,rows:[],closing:0};const base=Number(party.opening_balance||0)*(party.balance_side==='credit'?-1:1);const prior=lines.filter(x=>x.contact_id===partyId&&x.account_id===account.id&&(from&&x.voucher?.voucher_date<from)&&(!to||x.voucher?.voucher_date<=to)).reduce((s,x)=>s+Number(x.debit||0)-Number(x.credit||0),0);let running=amount(base+prior);const rows=lines.filter(x=>x.contact_id===partyId&&x.account_id===account.id&&(!from||x.voucher?.voucher_date>=from)&&(!to||x.voucher?.voucher_date<=to)).sort((a,b)=>(a.voucher?.voucher_date||'').localeCompare(b.voucher?.voucher_date||'')||(a.voucher?.voucher_number||'').localeCompare(b.voucher?.voucher_number||'')||Number(a.line_order||0)-Number(b.line_order||0)).map(x=>{running=amount(running+Number(x.debit||0)-Number(x.credit||0));return {...x,running};});return {party,account,opening:amount(base+prior),rows,closing:running};},[contacts,partyId,partyType,accounts,lines,from,to]);
 const dateRangeInvalid=Boolean(from&&to&&from>to);
 const displayDate=value=>{if(!value)return '—';try{const bs=adToBs(value);const bsText=[bs.year,String(bs.month).padStart(2,'0'),String(bs.day).padStart(2,'0')].join('-');return en?`${value} (BS ${bsText})`:`${value} (वि.सं. ${bsText})`;}catch{return value;}};
 const reportName={trial:t('ट्रायल ब्यालेन्स','Trial Balance'),ledger:t('खाता लेजर','Account Ledger'),pl:t('नाफा–नोक्सान','Profit & Loss'),bs:t('वासलात','Balance Sheet')}[mode];

 function exportCsv(){
  let rows=[],filename='lekhapal-report';
  if(mode==='trial'){
   rows=[[t('कोड','Code'),t('खाता','Account'),t('प्रकार','Type'),t('डेबिट मौज्दात','Debit Balance'),t('क्रेडिट मौज्दात','Credit Balance')],...balanceRows.map(a=>[a.code||'',a.name,types[a.account_type]?.[en?1:0]||a.account_type,money(a.debitBalance),money(a.creditBalance)])];
   filename='trial-balance';
  }else if(mode==='ledger'){
   rows=[[t('मिति','Date'),t('भौचर नं.','Voucher No.'),t('विवरण','Description'),t('डेबिट','Debit'),t('क्रेडिट','Credit'),t('चल मौज्दात','Running Balance')],[from||'',t('सुरुआती मौज्दात','Opening Balance'),'','', '',money(ledger.opening)],...ledger.rows.map(l=>[l.voucher?.voucher_date,l.voucher?.voucher_number,l.description,money(l.debit),money(l.credit),money(Math.abs(l.running))+' '+(l.running>=0?'Dr':'Cr')])];
   filename='account-ledger';
  }else if(mode==='ageing'){
   rows=[[t('सम्पर्क','Contact'),t('बिल नं.','Invoice No.'),t('मिति','Date'),t('बिल रकम','Invoice Amount'),t('तिरेको / समायोजन','Paid / Adjusted'),t('०–३० दिन','0–30 days'),t('३१–६० दिन','31–60 days'),t('६१–९० दिन','61–90 days'),t('९० दिनभन्दा बढी','Over 90 days'),t('बाँकी','Outstanding'),t('अग्रिम','Advance')],...ageingRows.map(x=>[x.contactName,x.invoice_number,x.invoice_date,money(x.amount),money(x.paid),money(x.current),money(x.days31_60),money(x.days61_90),money(x.over90),money(x.outstanding),money(x.advance||0)])];
   filename='bill-ageing';
  }else if(mode==='party'){
   rows=[[t('मिति','Date'),t('भौचर नं.','Voucher No.'),t('विवरण','Description'),t('डेबिट','Debit'),t('क्रेडिट','Credit'),t('चल मौज्दात','Running Balance')],[from||'',t('सुरुआती मौज्दात','Opening Balance'),'','','',money(partyLedger.opening)+' '+(partyLedger.opening>=0?'Dr':'Cr')],...partyLedger.rows.map(l=>[l.voucher?.voucher_date,l.voucher?.voucher_number,l.description,money(l.debit),money(l.credit),money(Math.abs(l.running))+' '+(l.running>=0?'Dr':'Cr')])];filename='party-ledger';
  }else if(mode==='pl'){
   rows=[[t('खाता','Account'),t('प्रकार','Type'),t('रकम','Amount')],...incomeRows.map(a=>[a.name,t('आम्दानी','Income'),money(-a.net)]),...expenseRows.map(a=>[a.name,t('खर्च','Expense'),money(a.net)]),[t('खुद नाफा / (घाटा)','Net Profit / (Loss)'),' ',money(profit)]];
   filename='profit-loss';
  }else{
   rows=[[t('खाता','Account'),t('प्रकार','Type'),t('डेबिट मौज्दात','Debit Balance'),t('क्रेडिट मौज्दात','Credit Balance')],...[...assets,...liabilities].map(a=>[a.name,types[a.account_type]?.[en?1:0]||a.account_type,money(a.debitBalance),money(a.creditBalance)]),[t('हालसम्मको सञ्चित नाफा / (घाटा)','Accumulated Profit / (Loss) to Date'),'','',money(Math.max(0,balanceSheetProfit))],[t('सम्पत्ति जम्मा','Total Assets'),' ',money(assetTotal),''],[t('दायित्व, पूँजी र सञ्चित नाफा जम्मा','Total Liabilities, Equity & Accumulated Profit'),' ','',money(liabilityEquityTotal)]];
   filename='balance-sheet';
  }
  const content='\uFEFF'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n');
  const url=URL.createObjectURL(new Blob([content],{type:'text/csv;charset=utf-8;'}));
  const link=document.createElement('a');link.href=url;link.download=filename+'.csv';document.body.appendChild(link);link.click();link.remove();URL.revokeObjectURL(url);
 }
 if(!businessId)return <div className="panel module"><h2>{t('पहिले व्यवसाय छान्नुहोस्','Select a business first')}</h2></div>;
 return <div className="panel module accounting-module">
  <span className="kicker">FINANCIAL REPORTS</span><h2>{t('वित्तीय रिपोर्ट','Financial Reports')}</h2>
  <p>{t('पोस्ट भएका भौचर, बिल र खाताको मौज्दातबाट रिपोर्ट तयार हुन्छ।','Reports use posted vouchers, invoices and account balances.')}</p>
  {error&&<div className="account-error">{error}</div>}
  <div className="report-controls">
   <label>{t('रिपोर्ट प्रकार','Report Type')}<select value={mode} onChange={e=>setMode(e.target.value)}>
    <option value="trial">{t('ट्रायल ब्यालेन्स','Trial Balance')}</option><option value="ledger">{t('खाता लेजर','Account Ledger')}</option><option value="pl">{t('नाफा–नोक्सान','Profit & Loss')}</option><option value="bs">{t('वासलात','Balance Sheet')}</option><option value="ageing">{t('बिल अनुसार बाँकी / Ageing','Receivable / Payable Ageing')}</option><option value="party">{t('पार्टी लेजर','Party Ledger')}</option>
   </select></label>
   {mode==='ageing'&&<label>{t('प्रकार','Type')}<select value={ageingType} onChange={e=>setAgeingType(e.target.value)}><option value="receivable">{t('ग्राहकबाट लिन बाँकी','Receivables')}</option><option value="payable">{t('सप्लायरलाई तिर्न बाँकी','Payables')}</option></select></label>}
   {['ledger','pl','party'].includes(mode)&&<DualDateField label={t('सुरु मिति','From Date')} value={from} onChange={setFrom} lang={lang}/>}
   <DualDateField label={t('अन्तिम मिति','As of / To Date')} value={to} onChange={setTo} lang={lang}/>
   {mode==='party'&&<><label>{t('पार्टी छान्नुहोस्','Select Party')}<select value={partyId} onChange={e=>setPartyId(e.target.value)}>{contacts.map(c=><option key={c.id} value={c.id}>{c.name} · {c.contact_type}</option>)}</select></label><label>{t('लेजर प्रकार','Ledger Type')}<select value={partyType} onChange={e=>setPartyType(e.target.value)}><option value="receivable">{t('ग्राहकबाट लिन बाँकी (AR)','Receivable (AR)')}</option><option value="payable">{t('सप्लायरलाई तिर्न बाँकी (AP)','Payable (AP)')}</option></select></label></>}
   {mode==='ledger'&&<label>{t('खाता छान्नुहोस्','Select Account')}<select value={accountId} onChange={e=>setAccountId(e.target.value)}>{accounts.map(a=><option key={a.id} value={a.id}>{(a.code?a.code+' · ':'')+a.name}</option>)}</select></label>}
  </div>
  <div className="report-actions"><button type="button" className="lightbtn" onClick={exportCsv} disabled={loading||dateRangeInvalid}>{t('Excel / CSV डाउनलोड','Download Excel / CSV')}</button><button type="button" className="lightbtn" onClick={()=>window.print()} disabled={loading||dateRangeInvalid}>{t('प्रिन्ट / PDF','Print / PDF')}</button><button type="button" className="lightbtn" onClick={load} disabled={loading}>{t('रिफ्रेस','Refresh')}</button></div>
  {loading?<p>{t('लोड हुँदैछ…','Loading…')}</p>:<>
   {mode==='trial'&&<><div className="report-summary"><b>{t('डेबिट मौज्दात जम्मा','Total Debit Balances')}: रु. {money(trialTotals.debit)}</b><b>{t('क्रेडिट मौज्दात जम्मा','Total Credit Balances')}: रु. {money(trialTotals.credit)}</b></div><div className="table-wrap"><table><thead><tr><th>{t('कोड','Code')}</th><th>{t('खाता','Account')}</th><th>{t('प्रकार','Type')}</th><th>{t('डेबिट','Debit')}</th><th>{t('क्रेडिट','Credit')}</th></tr></thead><tbody>{balanceRows.map(a=><tr key={a.id}><td>{a.code||'—'}</td><td>{a.name}</td><td>{types[a.account_type]?.[en?1:0]||a.account_type}</td><td>{money(a.debitBalance)}</td><td>{money(a.creditBalance)}</td></tr>)}<tr><th colSpan="3">{t('जम्मा','Total')}</th><th>{money(trialTotals.debit)}</th><th>{money(trialTotals.credit)}</th></tr></tbody></table></div></>}
   {mode==='ageing'&&<><div className="report-summary"><b>{t('०–३० दिन','0–30 days')}: रु. {money(ageingTotals.current)}</b><b>{t('३१–६० दिन','31–60 days')}: रु. {money(ageingTotals.days31_60)}</b><b>{t('६१–९० दिन','61–90 days')}: रु. {money(ageingTotals.days61_90)}</b><b>{t('९० दिनभन्दा बढी','Over 90 days')}: रु. {money(ageingTotals.over90)}</b><b>{t('प्रारम्भिक बाँकी','Opening Balance')}: रु. {money(ageingTotals.openingOutstanding)}</b><b>{t('अग्रिम / बढी प्राप्त','Unallocated Advance')}: रु. {money(ageingTotals.advance)}</b><b>{t('कुल बाँकी','Total Outstanding')}: रु. {money(ageingTotals.outstanding)}</b><b>{t('अग्रिम कटाएपछिको शुद्ध बाँकी','Net Balance After Advances')}: रु. {money(ageingTotals.netAfterAdvance)}</b></div><div className="table-wrap"><table><thead><tr><th>{t('सम्पर्क','Contact')}</th><th>{t('बिल नं.','Invoice No.')}</th><th>{t('मिति','Date')}</th><th>{t('बिल रकम','Invoice Amount')}</th><th>{t('तिरेको / समायोजन','Paid / Adjusted')}</th><th>{t('०–३०','0–30')}</th><th>{t('३१–६०','31–60')}</th><th>{t('६१–९०','61–90')}</th><th>{t('९०+','90+')}</th><th>{t('बाँकी','Outstanding')}</th><th>{t('अग्रिम','Advance')}</th></tr></thead><tbody>{ageingRows.map(x=><tr key={x.id}><td>{x.contactName}</td><td>{x.invoice_number}</td><td>{displayDate(x.invoice_date)}</td><td>{money(x.amount)}</td><td>{money(x.paid)}</td><td>{money(x.current)}</td><td>{money(x.days31_60)}</td><td>{money(x.days61_90)}</td><td>{money(x.over90)}</td><td>{money(x.outstanding)}</td><td>{money(x.advance||0)}</td></tr>)}{!ageingRows.length&&<tr><td colSpan="11">{t('यस मितिसम्म बाँकी बिल छैन।','No outstanding invoices as of this date.')}</td></tr>}</tbody></table></div><p className="module-note">{t('AR/AP नियन्त्रण खातामा पोस्ट भएका भौचर पहिले प्रारम्भिक बाँकीमा र त्यसपछि पुराना बिलमा FIFO क्रमले समायोजन हुन्छ। प्रारम्भिक बाँकीको उमेर अज्ञात भएकाले छुट्टै देखाइएको छ; बढी प्राप्त वा सम्पर्क नजोडिएको रकम अग्रिममा देखिन्छ.','Vouchers posted to AR/AP control accounts are applied first to opening balances and then to oldest invoices using FIFO. Opening balances are shown separately because their age is unknown; excess or unlinked balances appear as advances.')}</p></>}
  {mode==='party'&&<><div className="report-summary"><b>{t('पार्टी','Party')}: {partyLedger.party?.name||'—'}</b><b>{t('खाता','Account')}: {partyLedger.account?.name||'—'}</b><b>{t('सुरुआती मौज्दात','Opening Balance')}: रु. {money(Math.abs(partyLedger.opening))} {partyLedger.opening>=0?'Dr':'Cr'}</b><b>{t('अन्तिम मौज्दात','Closing Balance')}: रु. {money(Math.abs(partyLedger.closing))} {partyLedger.closing>=0?'Dr':'Cr'}</b></div><div className="table-wrap"><table><thead><tr><th>{t('मिति','Date')}</th><th>{t('भौचर नं.','Voucher No.')}</th><th>{t('विवरण','Description')}</th><th>{t('डेबिट','Debit')}</th><th>{t('क्रेडिट','Credit')}</th><th>{t('चल मौज्दात','Running Balance')}</th></tr></thead><tbody><tr><td>{displayDate(from)}</td><td>—</td><td>{t('सुरुआती मौज्दात','Opening Balance')}</td><td>—</td><td>—</td><td>{money(Math.abs(partyLedger.opening))} {partyLedger.opening>=0?'Dr':'Cr'}</td></tr>{partyLedger.rows.map((l,i)=><tr key={l.voucher_id+'-'+i}><td>{displayDate(l.voucher?.voucher_date)}</td><td>{l.voucher?.voucher_number}</td><td>{l.description||l.voucher?.reference_number||'—'}</td><td>{money(l.debit)}</td><td>{money(l.credit)}</td><td>{money(Math.abs(l.running))} {l.running>=0?'Dr':'Cr'}</td></tr>)}{!partyLedger.rows.length&&<tr><td colSpan="6">{partyLedger.account?t('यस अवधिमा कारोबार छैन।','No entries in this period.'):t('SYS-AR / SYS-AP नियन्त्रण खाता उपलब्ध छैन।','The SYS-AR / SYS-AP control account is unavailable.')}</td></tr>}</tbody></table></div><p className="module-note">{t('पार्टी लेजरले चयन गरिएको पार्टीको Accounts Receivable वा Accounts Payable नियन्त्रण खातामा पोस्ट भएका भौचर मात्र देखाउँछ।','Party ledger shows posted voucher lines on the selected party’s Accounts Receivable or Accounts Payable control account.')}</p></>}
  {mode==='ledger'&&<><div className="report-summary"><b>{t('सुरुआती मौज्दात','Opening Balance')}: रु. {money(Math.abs(ledger.opening))} {ledger.opening>=0?'Dr':'Cr'}</b><b>{t('अन्तिम मौज्दात','Closing Balance')}: रु. {money(Math.abs(ledger.closing))} {ledger.closing>=0?'Dr':'Cr'}</b></div><div className="table-wrap"><table><thead><tr><th>{t('मिति','Date')}</th><th>{t('भौचर नं.','Voucher No.')}</th><th>{t('विवरण','Description')}</th><th>{t('डेबिट','Debit')}</th><th>{t('क्रेडिट','Credit')}</th><th>{t('चल मौज्दात','Running Balance')}</th></tr></thead><tbody><tr><td>{displayDate(from)}</td><td>—</td><td>{t('सुरुआती मौज्दात','Opening Balance')}</td><td>—</td><td>—</td><td>{money(Math.abs(ledger.opening))} {ledger.opening>=0?'Dr':'Cr'}</td></tr>{ledger.rows.map((l,i)=><tr key={l.voucher_id+'-'+i}><td>{displayDate(l.voucher?.voucher_date)}</td><td>{l.voucher?.voucher_number}</td><td>{l.description||'—'}</td><td>{money(l.debit)}</td><td>{money(l.credit)}</td><td>{money(Math.abs(l.running))} {l.running>=0?'Dr':'Cr'}</td></tr>)}{!ledger.rows.length&&<tr><td colSpan="6">{t('यस अवधिमा कारोबार छैन।','No entries in this period.')}</td></tr>}</tbody></table></div></>}
   {mode==='pl'&&<><div className="report-summary"><b>{t('आम्दानी','Income')}: रु. {money(income)}</b><b>{t('खर्च','Expenses')}: रु. {money(expenses)}</b><b>{t('खुद नाफा / (घाटा)','Net Profit / (Loss)')}: रु. {money(profit)}</b></div><div className="table-wrap"><table><thead><tr><th>{t('खाता','Account')}</th><th>{t('प्रकार','Type')}</th><th>{t('रकम','Amount')}</th></tr></thead><tbody>{incomeRows.map(a=><tr key={a.id}><td>{a.name}</td><td>{types.income[en?1:0]}</td><td>{money(-a.net)}</td></tr>)}{expenseRows.map(a=><tr key={a.id}><td>{a.name}</td><td>{types.expense[en?1:0]}</td><td>{money(a.net)}</td></tr>)}<tr><th colSpan="2">{t('खुद नाफा / (घाटा)','Net Profit / (Loss)')}</th><th>{money(profit)}</th></tr></tbody></table></div></>}
   {mode==='bs'&&<><div className="report-summary"><b>{t('सम्पत्ति','Assets')}: रु. {money(assetTotal)}</b><b>{t('दायित्व + पूँजी + सञ्चित नाफा','Liabilities + Equity + Accumulated Profit')}: रु. {money(liabilityEquityTotal)}</b></div><div className="table-wrap"><table><thead><tr><th>{t('खाता','Account')}</th><th>{t('प्रकार','Type')}</th><th>{t('डेबिट मौज्दात','Debit Balance')}</th><th>{t('क्रेडिट मौज्दात','Credit Balance')}</th></tr></thead><tbody>{[...assets,...liabilities].map(a=><tr key={a.id}><td>{a.name}</td><td>{types[a.account_type]?.[en?1:0]}</td><td>{money(a.debitBalance)}</td><td>{money(a.creditBalance)}</td></tr>)}<tr><td>{t('हालसम्मको सञ्चित नाफा / (घाटा)','Accumulated Profit / (Loss) to Date')}</td><td>—</td><td>{money(Math.max(0,balanceSheetProfit))}</td><td>{money(Math.max(0,-balanceSheetProfit))}</td></tr></tbody></table></div></>}
  </>}
  <p className="module-note">{mode==='party'?t('पार्टी लेजरमा सम्पर्कको प्रारम्भिक बाँकी र चयनित अवधिभन्दा अघिका पोस्ट भएका AR/AP कारोबारबाट सुरु मौज्दात गणना हुन्छ।','Party ledger opening balance includes the contact opening balance and posted AR/AP transactions before the selected period.'):t('मिति अनुसार: ट्रायल ब्यालेन्स र वासलात अन्तिम मितिसम्मको मौज्दात हुन्; नाफा–नोक्सान र खाता लेजर चयन गरिएको अवधिका हुन्। ड्राफ्ट बिल र स्टक मूल्याङ्कन समावेश छैन।','Date logic: Trial Balance and Balance Sheet show balances up to the end date; Profit & Loss and Account Ledger use the selected period. Draft invoices and inventory valuation are excluded.')}</p>
 </div>;
}
