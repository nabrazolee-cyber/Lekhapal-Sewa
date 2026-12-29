import { useEffect, useMemo, useState } from 'react';
import { fetchAllRows } from './lib/fetchAllRows.js';
import { nepalTodayIso } from './lib/nepalFiscalYear.js';

const tr=(ne,en,lang)=>lang==='en'?en:ne;
const money=n=>'रु '+new Intl.NumberFormat('en-IN',{maximumFractionDigits:2}).format(Number(n||0));
const monthStart=(date,offset=0)=>{const d=new Date(date+'T12:00:00+05:45');d.setDate(1);d.setMonth(d.getMonth()+offset);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),'01'].join('-');};
const monthKey=date=>String(date||'').slice(0,7);
const fmtDate=date=>{if(!date)return '—';try{return new Intl.DateTimeFormat('en-GB',{day:'2-digit',month:'short',year:'numeric',timeZone:'Asia/Kathmandu'}).format(new Date(date+'T12:00:00+05:45'));}catch{return date;}};

export default function DashboardModule({businessId,supabase,lang='ne',onNavigate=()=>{}}){
 const [invoices,setInvoices]=useState([]);
 const [contacts,setContacts]=useState([]);
 const [ledgerLines,setLedgerLines]=useState([]);
 const [items,setItems]=useState([]);
 const [loading,setLoading]=useState(false);
 const [error,setError]=useState('');
 const today=nepalTodayIso();
 useEffect(()=>{
  let live=true;
  async function load(){
   if(!businessId||!supabase){setInvoices([]);setContacts([]);setLedgerLines([]);setItems([]);return;}
   setLoading(true);setError('');
   try{
    const from=monthStart(today,-5);
    const [inv,party,ledger,stock]=await Promise.all([
     fetchAllRows(supabase.from('invoices').select('id,invoice_number,invoice_type,invoice_date,grand_total,vat_amount,status,contact_id,contacts(name)').eq('business_id',businessId).eq('status','posted').gte('invoice_date',from).lte('invoice_date',today).order('invoice_date',{ascending:false}).order('created_at',{ascending:false})),
     fetchAllRows(supabase.from('contacts').select('id,name,contact_type,opening_balance,balance_side').eq('business_id',businessId).order('name')),
     fetchAllRows(supabase.from('voucher_lines').select('contact_id,debit,credit,vouchers!inner(status,business_id)').eq('business_id',businessId).eq('vouchers.status','posted').eq('vouchers.business_id',businessId).not('contact_id','is',null)),
     fetchAllRows(supabase.from('items').select('id,name,item_type,opening_stock,purchase_rate,is_active').eq('business_id',businessId).eq('is_active',true))
    ]);
    if(inv.error||party.error||ledger.error||stock.error)throw inv.error||party.error||ledger.error||stock.error;
    if(live){setInvoices(inv.data||[]);setContacts(party.data||[]);setLedgerLines(ledger.data||[]);setItems(stock.data||[]);}
   }catch(e){if(live)setError(e.message||String(e));}
   if(live)setLoading(false);
  }
  load();
  const refresh=()=>load();
  window.addEventListener('lekhapal:offline-synced',refresh);
  window.addEventListener('online',refresh);
  return()=>{live=false;window.removeEventListener('lekhapal:offline-synced',refresh);window.removeEventListener('online',refresh);};
 },[businessId,supabase,today]);
 const data=useMemo(()=>{
  const monthKeys=Array.from({length:6},(_,i)=>monthKey(monthStart(today,i-5)));
  const monthly=monthKeys.map(key=>{
   const rows=invoices.filter(x=>monthKey(x.invoice_date)===key);
   const sales=rows.filter(x=>x.invoice_type==='sales').reduce((s,x)=>s+Number(x.grand_total||0),0)-rows.filter(x=>x.invoice_type==='sales_return').reduce((s,x)=>s+Number(x.grand_total||0),0);
   const purchase=rows.filter(x=>x.invoice_type==='purchase').reduce((s,x)=>s+Number(x.grand_total||0),0)-rows.filter(x=>x.invoice_type==='purchase_return').reduce((s,x)=>s+Number(x.grand_total||0),0);
   const d=new Date(key+'-15T12:00:00');return {key,label:new Intl.DateTimeFormat(lang==='en'?'en':'ne',{month:'short'}).format(d),sales,purchase};
  });
  const current=monthKey(today),nowRows=invoices.filter(x=>monthKey(x.invoice_date)===current);
  const sales=nowRows.filter(x=>x.invoice_type==='sales').reduce((s,x)=>s+Number(x.grand_total||0),0)-nowRows.filter(x=>x.invoice_type==='sales_return').reduce((s,x)=>s+Number(x.grand_total||0),0);
  const purchase=nowRows.filter(x=>x.invoice_type==='purchase').reduce((s,x)=>s+Number(x.grand_total||0),0)-nowRows.filter(x=>x.invoice_type==='purchase_return').reduce((s,x)=>s+Number(x.grand_total||0),0);
  const vat=nowRows.filter(x=>['sales','purchase'].includes(x.invoice_type)).reduce((s,x)=>s+Number(x.vat_amount||0),0)-nowRows.filter(x=>['sales_return','purchase_return'].includes(x.invoice_type)).reduce((s,x)=>s+Number(x.vat_amount||0),0);
  const byParty=new Map();
  for(const p of contacts){const opening=Number(p.opening_balance||0)*(p.balance_side==='credit'?-1:1);byParty.set(p.id,{party:p,balance:opening});}
  for(const line of ledgerLines){if(!line.contact_id||!byParty.has(line.contact_id))continue;const row=byParty.get(line.contact_id);row.balance+=Number(line.debit||0)-Number(line.credit||0);}
  const receivable=[...byParty.values()].filter(x=>['customer','both'].includes(x.party.contact_type)&&x.balance>0.005).reduce((s,x)=>s+x.balance,0);
  const payable=[...byParty.values()].filter(x=>['supplier','both'].includes(x.party.contact_type)&&x.balance<-.005).reduce((s,x)=>s+Math.abs(x.balance),0);
  const max=Math.max(1,...monthly.map(x=>Math.max(x.sales,x.purchase)));
  const maxSales=monthly.reduce((s,x)=>s+x.sales,0);
  const count=items.filter(x=>x.item_type==='goods').length;
  return {monthly,sales,purchase,vat,receivable,payable,max,maxSales,count,customers:contacts.filter(x=>['customer','both'].includes(x.contact_type)).length,suppliers:contacts.filter(x=>['supplier','both'].includes(x.contact_type)).length,recent:invoices.slice(0,7)};
 },[invoices,contacts,ledgerLines,items,today,lang]);
 const stats=[
  {label:tr('यस महिनाको बिक्री','Sales this month',lang),value:money(data.sales),hint:tr('बिक्री फिर्ता घटाएर','Net of sales returns',lang),tone:'blue',icon:'↗'},
  {label:tr('यस महिनाको खरिद','Purchases this month',lang),value:money(data.purchase),hint:tr('खरिद फिर्ता घटाएर','Net of purchase returns',lang),tone:'gold',icon:'↙'},
  {label:tr('लिन बाँकी रकम','Receivables',lang),value:money(data.receivable),hint:tr('ग्राहकबाट उठाउन बाँकी','Due from customers',lang),tone:'green',icon:'↓'},
  {label:tr('तिर्न बाँकी रकम','Payables',lang),value:money(data.payable),hint:tr('सप्लायरलाई तिर्न बाँकी','Due to suppliers',lang),tone:'violet',icon:'↑'}
 ];
 return <div className="dash-module">
  {error&&<div className="dash-error">{tr('ड्यासबोर्ड लोड गर्न समस्या: ','Dashboard could not load: ',lang)}{error}</div>}
  <div className="dash-section-head"><div><span className="kicker">BUSINESS OVERVIEW</span><h2>{tr('व्यवसायको अवस्था','Business overview',lang)}</h2><p>{tr('यस महिनाको कारोबार र व्यवसायको मुख्य अवस्था','Current month activity and business position',lang)}</p></div><button className="lightbtn" onClick={()=>onNavigate('reports')}>{tr('सबै रिपोर्ट हेर्नुहोस्','View all reports',lang)} →</button></div>
  <div className="dash-stats">{stats.map(s=><div className={'dash-stat '+s.tone} key={s.label}><div className="dash-stat-top"><span>{s.label}</span><i>{s.icon}</i></div><strong>{loading?'…':s.value}</strong><small>{s.hint}</small></div>)}</div>
  <div className="dash-grid">
   <section className="panel dash-chart"><div className="dash-panel-head"><div><h3>{tr('कारोबारको तुलना','Transaction comparison',lang)}</h3><p>{tr('पछिल्ला ६ महिनाको बिक्री र खरिद','Sales and purchases over the last 6 months',lang)}</p></div><span className="dash-legend"><i className="sales-dot"/> {tr('बिक्री','Sales',lang)} <i className="purchase-dot"/> {tr('खरिद','Purchase',lang)}</span></div>
    <div className="dash-bars">{data.monthly.map(m=><div className="dash-month" key={m.key}><div className="dash-bar-pair"><div className="dash-bar sales-bar" title={money(m.sales)} style={{height:Math.max(3,m.sales/data.max*100)+'%'}}/><div className="dash-bar purchase-bar" title={money(m.purchase)} style={{height:Math.max(3,m.purchase/data.max*100)+'%'}}/></div><small>{m.label}</small></div>)}</div>
   </section>
   <section className="panel dash-quick"><div className="dash-panel-head"><div><h3>{tr('छिटो कारोबार','Quick transactions',lang)}</h3><p>{tr('दैनिक काम तुरुन्त सुरु गर्नुहोस्','Start common tasks quickly',lang)}</p></div></div>
    <div className="dash-actions">
     {[['sales','↗','बिक्री बिल','Sales invoice'],['purchase','↙','खरिद बिल','Purchase bill'],['vouchers','▤','भौचर','Voucher'],['salesdocs','▧','कोटेशन / अर्डर','Quotation / Order'],['items','▦','सामान थप्नुहोस्','Add item'],['contacts','♙','पार्टी थप्नुहोस्','Add party']].map(([id,icon,ne,en])=><button key={id} onClick={()=>onNavigate(id)}><i>{icon}</i><span>{tr(ne,en,lang)}</span><b>›</b></button>)}
    </div>
   </section>
  </div>
  <div className="dash-bottom-grid">
   <section className="panel dash-recent"><div className="dash-panel-head"><div><h3>{tr('हालैका बिलहरू','Recent invoices',lang)}</h3><p>{tr('पछिल्लो कारोबारको सूची','Latest posted transactions',lang)}</p></div><button className="dash-link" onClick={()=>onNavigate('sales')}>{tr('सबै हेर्नुहोस्','View all',lang)} →</button></div>
    <div className="dash-table-wrap"><table><thead><tr><th>{tr('बिल नम्बर','Invoice',lang)}</th><th>{tr('पार्टी','Party',lang)}</th><th>{tr('मिति','Date',lang)}</th><th>{tr('प्रकार','Type',lang)}</th><th>{tr('रकम','Amount',lang)}</th></tr></thead><tbody>{data.recent.length?data.recent.map(x=><tr key={x.id}><td><b>{x.invoice_number}</b></td><td>{x.contacts?.name||'—'}</td><td>{fmtDate(x.invoice_date)}</td><td><span className={'dash-type '+(x.invoice_type.includes('return')?'return':'')}>{({sales:tr('बिक्री','Sales',lang),purchase:tr('खरिद','Purchase',lang),sales_return:tr('बिक्री फिर्ता','Sales return',lang),purchase_return:tr('खरिद फिर्ता','Purchase return',lang)})[x.invoice_type]||x.invoice_type}</span></td><td className="dash-amount">{money(x.grand_total)}</td></tr>):<tr><td colSpan="5" className="dash-empty">{loading?tr('लोड हुँदैछ…','Loading…',lang):tr('अहिलेसम्म पोस्ट भएको बिल छैन।','No posted invoices yet.',lang)}</td></tr>}</tbody></table></div>
   </section>
   <section className="panel dash-business"><div className="dash-panel-head"><div><h3>{tr('व्यवसाय सारांश','Business summary',lang)}</h3><p>{tr('हालको आधारभूत विवरण','Current business snapshot',lang)}</p></div></div>
    <div className="dash-summary-row"><span>{tr('ग्राहक','Customers',lang)}</span><b>{data.customers}</b></div><div className="dash-summary-row"><span>{tr('सप्लायर','Suppliers',lang)}</span><b>{data.suppliers}</b></div><div className="dash-summary-row"><span>{tr('सामानका प्रकार','Stock items',lang)}</span><b>{data.count}</b></div><div className="dash-summary-row"><span>{tr('यस महिनाको VAT','VAT this month',lang)}</span><b>{money(data.vat)}</b></div>
    <button className="dash-report-btn" onClick={()=>onNavigate('reports')}>{tr('विस्तृत वित्तीय रिपोर्ट','Detailed financial reports',lang)} →</button>
   </section>
  </div>
 </div>;
}
