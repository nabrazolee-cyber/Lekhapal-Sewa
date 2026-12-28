import { useCallback,useEffect,useMemo,useState } from 'react';
import { nepalTodayIso } from './lib/nepalFiscalYear.js';
import { adToBs } from '@inicrea/bikram-sambat-core';
import DualDateField from './DualDateField.jsx';

const tx=(ne,en,lang)=>lang==='en'?en:ne;
const money=n=>new Intl.NumberFormat('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(n||0));
const dateLabel=d=>{if(!d)return '—';try{const b=adToBs(d);return d+' / '+b.year+'-'+String(b.month).padStart(2,'0')+'-'+String(b.day).padStart(2,'0');}catch{return d;}};
const types={
 quotation:{ne:'कोटेशन',en:'Quotation',code:'QTN'},
 sales_order:{ne:'बिक्री अर्डर',en:'Sales Order',code:'SO'},
 delivery_challan:{ne:'डेलिभरी चालान',en:'Delivery Challan',code:'DC'}
};
const statuses={
 draft:{ne:'ड्राफ्ट',en:'Draft'},approved:{ne:'स्वीकृत',en:'Approved'},
 converted:{ne:'रूपान्तरण भयो',en:'Converted'},delivered:{ne:'चालान जारी',en:'Challan Issued'},
 cancelled:{ne:'रद्द',en:'Cancelled'}
};

export default function SalesDocumentsModule({businessId,supabase,lang='ne'}){
 const [documents,setDocuments]=useState([]);
 const [contacts,setContacts]=useState([]);
 const [items,setItems]=useState([]);
 const [years,setYears]=useState([]);
 const [docType,setDocType]=useState('quotation');
 const [fiscalYearId,setFiscalYearId]=useState('');
 const [documentDate,setDocumentDate]=useState(nepalTodayIso());
 const [validUntil,setValidUntil]=useState('');
 const [contactId,setContactId]=useState('');
 const [narration,setNarration]=useState('');
 const [lines,setLines]=useState([{item_id:'',description:'',quantity:'1',unit:'pcs',rate:'0',discount_amount:'0',vat_rate:'13'}]);
 const [busy,setBusy]=useState(false);
 const [loading,setLoading]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [filter,setFilter]=useState('all');
 const [detail,setDetail]=useState(null);

 const load=useCallback(async()=>{
  if(!businessId||!supabase)return;
  setLoading(true);
  try{
   const [d,c,i,y]=await Promise.all([
    supabase.from('sales_documents').select('*,contacts(name)').eq('business_id',businessId).order('document_date',{ascending:false}).limit(300),
    supabase.from('contacts').select('id,name,contact_type').eq('business_id',businessId).order('name'),
    supabase.from('items').select('id,name,unit,sales_rate,vat_applicable,item_type').eq('business_id',businessId).eq('is_active',true).order('name'),
    supabase.from('fiscal_years').select('id,name,start_date,end_date,is_active').eq('business_id',businessId).order('start_date',{ascending:false})
   ]);
   for(const r of [d,c,i,y])if(r.error)throw r.error;
   setDocuments(d.data||[]);
   setContacts((c.data||[]).filter(x=>['customer','both'].includes(x.contact_type)));
   setItems(i.data||[]);
   setYears(y.data||[]);
   const active=(y.data||[]).find(x=>x.is_active)||y.data?.[0];
   if(active)setFiscalYearId(old=>old||active.id);
  }catch(e){setError(e.message||String(e));}
  finally{setLoading(false);}
 },[businessId,supabase]);
 useEffect(()=>{setDocuments([]);setFiscalYearId('');setDetail(null);load();},[load]);
 const selectedYear=years.find(y=>y.id===fiscalYearId);
 const totals=useMemo(()=>lines.reduce((a,l)=>{
  const gross=Math.max(0,Number(l.quantity||0)*Number(l.rate||0));
  const discount=Math.min(gross,Math.max(0,Number(l.discount_amount||0)));
  const taxable=gross-discount;const vat=taxable*Math.max(0,Number(l.vat_rate||0))/100;
  a.subtotal+=gross;a.discount+=discount;a.taxable+=taxable;a.vat+=vat;a.total+=taxable+vat;return a;
 },{subtotal:0,discount:0,taxable:0,vat:0,total:0}),[lines]);
 function changeLine(index,field,value){
  setLines(old=>old.map((line,i)=>{
   if(i!==index)return line;
   if(field==='item_id'){
    const item=items.find(x=>x.id===value);
    return {...line,item_id:value,description:item?.name||'',unit:item?.unit||'pcs',rate:item?.sales_rate??line.rate,vat_rate:item?.vat_applicable===false?'0':'13'};
   }
   return {...line,[field]:value};
  }));
 }
 async function save(e){
  e.preventDefault();if(busy)return;
  setError('');setNotice('');
  if(!selectedYear){setError(tx('आर्थिक वर्ष छान्नुहोस्।','Select a fiscal year.',lang));return;}
  if(selectedYear.start_date>documentDate||selectedYear.end_date<documentDate){setError(tx('कागजात मिति छानिएको आर्थिक वर्षभित्र हुनुपर्छ।','Document date must be inside the selected fiscal year.',lang));return;}
  const payload=lines.map(l=>({...l,quantity:Number(l.quantity),rate:Number(l.rate),discount_amount:Number(l.discount_amount||0),vat_rate:Number(l.vat_rate||0)}));
  if(payload.some(l=>!l.item_id&&!l.description.trim())){setError(tx('सामान छान्नुहोस् वा विवरण लेख्नुहोस्।','Select an item or enter a description.',lang));return;}
  setBusy(true);
  try{
   const {data,error}=await supabase.rpc('create_sales_document',{
    p_business_id:businessId,p_fiscal_year_id:fiscalYearId,p_document_type:docType,
    p_document_date:documentDate,p_valid_until:docType==='quotation'&&validUntil?validUntil:null,
    p_contact_id:contactId||null,p_narration:narration||null,p_lines:payload
   });
   if(error)throw error;
   setNotice(tx('कागजात सुरक्षित भयो।','Document saved successfully.',lang));
   setLines([{item_id:'',description:'',quantity:'1',unit:'pcs',rate:'0',discount_amount:'0',vat_rate:'13'}]);
   setNarration('');setValidUntil('');await load();
   const created=(await supabase.from('sales_documents').select('*,contacts(name)').eq('id',data).single());
   if(!created.error)setDetail(created.data);
  }catch(e){setError(e.message||String(e));}
  finally{setBusy(false);}
 }
 async function act(doc,action){
  if(busy)return;
  if(action==='cancel'&&!window.confirm(tx('यो कागजात रद्द गर्ने?','Cancel this document?',lang)))return;
  setBusy(true);setError('');setNotice('');
  try{
   const {data,error}=await supabase.rpc('advance_sales_document',{p_document_id:doc.id,p_action:action});
   if(error)throw error;
   if(action==='convert'&&doc.document_type==='delivery_challan'){
    setNotice(tx('बिक्री बिलको ड्राफ्ट तयार भयो। बिक्री बिलमा गएर जाँच गरी पोस्ट गर्नुहोस्।','Sales invoice draft created. Review and post it from Sales.',lang));
   }else setNotice(action==='approve'?tx('कागजात स्वीकृत भयो।','Document approved.',lang):action==='cancel'?tx('कागजात रद्द भयो।','Document cancelled.',lang):tx('अर्को कागजात तयार भयो।','Next document created.',lang));
   await load();
   if(action==='convert'&&doc.document_type==='delivery_challan')window.dispatchEvent(new Event('lekhapal:sales-doc-invoice-created'));
  }catch(e){setError(e.message||String(e));}
  finally{setBusy(false);}
 }
 async function showDetail(doc){
  const {data,error}=await supabase.from('sales_document_lines').select('*').eq('document_id',doc.id).order('line_order');
  if(error){setError(error.message);return;}
  setDetail({...doc,lines:data||[]});
 }
 function printDoc(doc){
  const rows=(doc.lines||[]).map((l,i)=>'<tr><td>'+(i+1)+'</td><td>'+escapeHtml(l.description)+'</td><td>'+Number(l.quantity)+'</td><td>'+escapeHtml(l.unit)+'</td><td>'+money(l.rate)+'</td><td>'+money(l.taxable_amount)+'</td><td>'+money(l.vat_amount)+'</td><td>'+money(l.line_total)+'</td></tr>').join('');
  const html='<!doctype html><html><head><meta charset="utf-8"><title>'+escapeHtml(doc.document_number)+'</title><style>body{font:13px Arial,sans-serif;color:#222;margin:28px}h1{text-align:center;font-size:22px;margin:0 0 4px}.sub{text-align:center;color:#555;margin-bottom:20px}.meta{display:flex;justify-content:space-between;margin:14px 0}table{width:100%;border-collapse:collapse}th,td{border:1px solid #aaa;padding:7px;text-align:right}th:nth-child(2),td:nth-child(2){text-align:left}.total{margin:16px 0 0 auto;width:260px}.total div{display:flex;justify-content:space-between;padding:4px;border-bottom:1px solid #ddd}.note{margin-top:24px;white-space:pre-wrap}@media print{button{display:none}}</style></head><body><h1>'+escapeHtml(types[doc.document_type]?.en||'Sales Document')+'</h1><div class="sub">'+escapeHtml(types[doc.document_type]?.ne||'')+'</div><div class="meta"><span><b>'+escapeHtml(doc.document_number)+'</b><br>Date: '+escapeHtml(dateLabel(doc.document_date))+'</span><span>Customer: '+escapeHtml(doc.contacts?.name||'—')+(doc.valid_until?'<br>Valid until: '+escapeHtml(doc.valid_until):'')+'</span></div><table><thead><tr><th>#</th><th>Description</th><th>Qty</th><th>Unit</th><th>Rate</th><th>Taxable</th><th>VAT</th><th>Total</th></tr></thead><tbody>'+rows+'</tbody></table><div class="total"><div><span>Subtotal</span><b>'+money(doc.subtotal)+'</b></div><div><span>Discount</span><b>'+money(doc.discount_total)+'</b></div><div><span>VAT</span><b>'+money(doc.vat_amount)+'</b></div><div><span>Grand Total</span><b>'+money(doc.grand_total)+'</b></div></div><div class="note">'+escapeHtml(doc.narration||'')+'</div><script>window.onload=()=>window.print()</script></body></html>';
  const w=window.open('','_blank','width=900,height=700');if(!w){setError(tx('प्रिन्ट गर्न Pop-up अनुमति दिनुहोस्।','Allow pop-ups to print.',lang));return;}
  w.document.open();w.document.write(html);w.document.close();
 }
 function escapeHtml(value){return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
 const filtered=filter==='all'?documents:documents.filter(d=>d.document_type===filter);
 return <div className="module">
  <div className="module-head"><div><h2>{tx('कोटेशन, अर्डर तथा चालान','Quotation, Order & Challan',lang)}</h2><p>{tx('कोटेशनबाट अर्डर, अर्डरबाट डेलिभरी चालान र चालानबाट बिक्री बिल तयार गर्नुहोस्।','Create a quotation, convert it to an order, issue a delivery challan, then create a sales invoice.',lang)}</p></div></div>
  {error&&<div className="alert error">{error}</div>}{notice&&<div className="alert success">{notice}</div>}
  <div className="panel">
   <h3>{tx('नयाँ बिक्री कागजात','New Sales Document',lang)}</h3>
   <form onSubmit={save}>
    <div className="form-grid">
     <label>{tx('कागजात प्रकार','Document Type',lang)}<select value={docType} onChange={e=>setDocType(e.target.value)}><option value="quotation">कोटेशन / Quotation</option><option value="sales_order">बिक्री अर्डर / Sales Order</option><option value="delivery_challan">डेलिभरी चालान / Delivery Challan</option></select></label>
     <label>{tx('आर्थिक वर्ष','Fiscal Year',lang)}<select value={fiscalYearId} onChange={e=>setFiscalYearId(e.target.value)} required>{years.map(y=><option key={y.id} value={y.id}>{y.name}</option>)}</select></label>
     <DualDateField label={tx('मिति','Date',lang)} value={documentDate} min={selectedYear?.start_date} max={selectedYear?.end_date} onChange={setDocumentDate} lang={lang} required/>
     {docType==='quotation'&&<DualDateField label={tx('मान्य रहने मिति','Valid Until',lang)} min={documentDate} max={selectedYear?.end_date} value={validUntil} onChange={setValidUntil} lang={lang}/>}
     <label>{tx('ग्राहक','Customer',lang)}<select value={contactId} onChange={e=>setContactId(e.target.value)}><option value="">{tx('ग्राहक छान्नुहोस्','Select customer',lang)}</option>{contacts.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
     <label>{tx('कैफियत','Notes',lang)}<input value={narration} onChange={e=>setNarration(e.target.value)} placeholder={tx('थप विवरण','Additional details',lang)}/></label>
    </div>
    <div className="table-wrap"><table><thead><tr><th>{tx('सामान / विवरण','Item / Description',lang)}</th><th>{tx('परिमाण','Qty',lang)}</th><th>{tx('एकाइ','Unit',lang)}</th><th>{tx('दर','Rate',lang)}</th><th>{tx('छुट','Discount',lang)}</th><th>VAT %</th><th></th></tr></thead><tbody>
     {lines.map((l,i)=><tr key={i}><td><select value={l.item_id} onChange={e=>changeLine(i,'item_id',e.target.value)}><option value="">{tx('सामान छान्नुहोस्','Select item',lang)}</option>{items.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select>{!l.item_id&&<input value={l.description} onChange={e=>changeLine(i,'description',e.target.value)} placeholder={tx('विवरण','Description',lang)}/>}</td><td><input type="number" min="0.0001" step="0.0001" value={l.quantity} onChange={e=>changeLine(i,'quantity',e.target.value)} required/></td><td><input value={l.unit} onChange={e=>changeLine(i,'unit',e.target.value)} required/></td><td><input type="number" min="0" step="0.01" value={l.rate} onChange={e=>changeLine(i,'rate',e.target.value)} required/></td><td><input type="number" min="0" step="0.01" value={l.discount_amount} onChange={e=>changeLine(i,'discount_amount',e.target.value)}/></td><td><input type="number" min="0" max="100" step="0.01" value={l.vat_rate} onChange={e=>changeLine(i,'vat_rate',e.target.value)}/></td><td><button type="button" className="lightbtn" disabled={lines.length===1} onClick={()=>setLines(old=>old.filter((_,j)=>j!==i))}>×</button></td></tr>)}
    </tbody></table></div>
    <button type="button" className="lightbtn" onClick={()=>setLines(old=>[...old,{item_id:'',description:'',quantity:'1',unit:'pcs',rate:'0',discount_amount:'0',vat_rate:'13'}])}>+ {tx('लाइन थप्नुहोस्','Add Line',lang)}</button>
    <div className="summary-row"><span>{tx('जम्मा','Total',lang)}: <b>Rs. {money(totals.total)}</b></span><button className="primary" disabled={busy||!fiscalYearId}>{busy?tx('सुरक्षित हुँदैछ…','Saving…',lang):tx('ड्राफ्ट सुरक्षित गर्नुहोस्','Save Draft',lang)}</button></div>
   </form>
  </div>
  <div className="panel">
   <div className="module-head"><h3>{tx('बिक्री कागजात सूची','Sales Documents',lang)}</h3><div className="filters"><select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">{tx('सबै','All',lang)}</option>{Object.entries(types).map(([k,v])=><option key={k} value={k}>{v[lang]}</option>)}</select><button type="button" className="lightbtn" onClick={load}>{tx('रिफ्रेस','Refresh',lang)}</button></div></div>
   {loading?<p>{tx('लोड हुँदैछ…','Loading…',lang)}</p>:<div className="table-wrap"><table><thead><tr><th>{tx('नम्बर','Number',lang)}</th><th>{tx('प्रकार','Type',lang)}</th><th>{tx('मिति','Date',lang)}</th><th>{tx('ग्राहक','Customer',lang)}</th><th>{tx('जम्मा','Total',lang)}</th><th>{tx('स्थिति','Status',lang)}</th><th>{tx('कार्य','Actions',lang)}</th></tr></thead><tbody>
    {filtered.map(d=><tr key={d.id}><td>{d.document_number}</td><td>{types[d.document_type]?.[lang]}</td><td>{dateLabel(d.document_date)}</td><td>{d.contacts?.name||'—'}</td><td>{money(d.grand_total)}</td><td>{statuses[d.status]?.[lang]||d.status}</td><td><div className="action-row"><button type="button" className="lightbtn" onClick={()=>showDetail(d)}>{tx('हेर्नुहोस्','View',lang)}</button><button type="button" className="lightbtn" onClick={async()=>{const {data}=await supabase.from('sales_document_lines').select('*').eq('document_id',d.id).order('line_order');printDoc({...d,lines:data||[]});}}>{tx('प्रिन्ट','Print',lang)}</button>{['draft','approved'].includes(d.status)&&<>{d.status==='draft'&&<button type="button" className="lightbtn" disabled={busy} onClick={()=>act(d,'approve')}>{tx('स्वीकृत','Approve',lang)}</button>}<button type="button" className="primary" disabled={busy} onClick={()=>act(d,'convert')}>{d.document_type==='delivery_challan'?tx('बिक्री बिल बनाउनुहोस्','Create Sales Invoice',lang):tx('अर्को चरण','Next Step',lang)}</button><button type="button" className="lightbtn" disabled={busy} onClick={()=>act(d,'cancel')}>{tx('रद्द','Cancel',lang)}</button></>}</div></td></tr>)}
    {!filtered.length&&<tr><td colSpan="7">{tx('कागजात भेटिएन।','No documents found.',lang)}</td></tr>}
   </tbody></table></div>}
  </div>
  {detail&&<div className="panel"><div className="module-head"><h3>{detail.document_number} · {tx('विवरण','Details',lang)}</h3><button className="lightbtn" onClick={()=>setDetail(null)}>{tx('बन्द','Close',lang)}</button></div><p>{detail.contacts?.name||'—'} · {dateLabel(detail.document_date)}</p><div className="table-wrap"><table><thead><tr><th>#</th><th>{tx('विवरण','Description',lang)}</th><th>{tx('परिमाण','Qty',lang)}</th><th>{tx('दर','Rate',lang)}</th><th>{tx('VAT','VAT',lang)}</th><th>{tx('जम्मा','Total',lang)}</th></tr></thead><tbody>{(detail.lines||[]).map((l,i)=><tr key={l.id}><td>{i+1}</td><td>{l.description}</td><td>{l.quantity} {l.unit}</td><td>{money(l.rate)}</td><td>{money(l.vat_amount)}</td><td>{money(l.line_total)}</td></tr>)}</tbody></table></div></div>}
  <div className="notice">{tx('नोट: डेलिभरी चालान बनाउँदा स्टक स्वतः घट्दैन। बिक्री बिल पोस्ट गर्दा मात्र स्टक तथा VAT लेखाङ्कन हुन्छ, जसले दोहोरो स्टक घट्नबाट जोगाउँछ।','Note: A delivery challan does not reduce stock by itself. Stock and VAT are posted only when the sales invoice is posted, preventing duplicate stock reduction.',lang)}</div>
 </div>;
}
