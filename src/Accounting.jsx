import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { queueMasterDraft, queueVoucherDraft, getPendingVoucherDrafts, saveBusinessSnapshot, getBusinessSnapshot } from './lib/offlineQueue.js';
import DualDateField from './DualDateField.jsx';
import { currentNepalFiscalYear, validateNepalFiscalYear } from './lib/nepalFiscalYear.js';
import { fetchAllRows } from './lib/fetchAllRows.js';
import { nepalTodayIso } from './lib/nepalFiscalYear.js';

const configs = {
  accounts: { table: 'accounts', title: 'खाताहरू', description: 'व्यवसायका सम्पत्ति, दायित्व, पूँजी, आम्दानी र खर्चका खाता व्यवस्थापन गर्नुहोस्।', fields: [
    ['code','खाता कोड','text'],['name','खाताको नाम','text'],['account_type','खाताको प्रकार','select',['asset','liability','equity','income','expense']],['opening_balance','प्रारम्भिक मौज्दात','number'],['opening_balance_side','डेबिट / क्रेडिट','select',['debit','credit']]
  ], columns:['code','name','account_type','opening_balance','opening_balance_side'] },
  contacts: { table: 'contacts', title: 'ग्राहक / सप्लायर', description: 'ग्राहक, सप्लायर तथा अन्य सम्पर्कको विवरण र प्रारम्भिक बाँकी राख्नुहोस्।', fields: [
    ['name','नाम','text'],['contact_type','प्रकार','select',['customer','supplier','both','other']],['pan_number','PAN नम्बर','text'],['phone','फोन','text'],['email','इमेल','email'],['address','ठेगाना','text'],['opening_balance','प्रारम्भिक बाँकी','number'],['balance_side','डेबिट / क्रेडिट','select',['debit','credit']]
  ], columns:['name','contact_type','pan_number','phone','opening_balance','balance_side'] },
  items: { table: 'items', title: 'सामान तथा सेवा', description: 'सामान वा सेवा, एकाइ, खरिद/बिक्री दर र प्रारम्भिक स्टक राख्नुहोस्।', fields: [
    ['name','नाम','text'],['item_code','कोड','text'],['item_type','सामान / सेवा','select',['goods','service']],['unit','एकाइ','text'],['sales_rate','बिक्री दर','number'],['purchase_rate','खरिद दर','number'],['opening_stock','प्रारम्भिक स्टक','number'],['vat_applicable','VAT लाग्ने?','select',['true','false']]
  ], columns:['name','item_code','item_type','unit','sales_rate','purchase_rate','opening_stock','vat_applicable'] }
};
const labels = {asset:'सम्पत्ति',liability:'दायित्व',equity:'पूँजी',income:'आम्दानी',expense:'खर्च',customer:'ग्राहक',supplier:'सप्लायर',both:'दुवै',other:'अन्य',goods:'सामान',service:'सेवा',debit:'डेबिट',credit:'क्रेडिट',true:'हो',false:'होइन',journal:'जर्नल',payment:'भुक्तानी',receipt:'प्राप्ति',contra:'कन्ट्रा',draft:'ड्राफ्ट',posted:'पोस्ट भएको'};
const accountingText = (value,lang) => lang==='en' ? ({"खाताहरू":"Chart of Accounts","व्यवसायका सम्पत्ति, दायित्व, पूँजी, आम्दानी र खर्चका खाता व्यवस्थापन गर्नुहोस्।":"Manage asset, liability, equity, income and expense accounts.","खाता कोड":"Account Code","खाताको नाम":"Account Name","खाताको प्रकार":"Account Type","प्रारम्भिक मौज्दात":"Opening Balance","डेबिट / क्रेडिट":"Debit / Credit","ग्राहक / सप्लायर":"Customers / Suppliers","ग्राहक, सप्लायर तथा अन्य सम्पर्कको विवरण र प्रारम्भिक बाँकी राख्नुहोस्।":"Manage customers, suppliers, contacts and opening balances.","नाम":"Name","प्रकार":"Type","ग्राहक":"Customer","सप्लायर":"Supplier","दुवै":"Both","अन्य":"Other","PAN नम्बर":"PAN Number","फोन":"Phone","इमेल":"Email","ठेगाना":"Address","प्रारम्भिक बाँकी":"Opening Balance","पक्ष":"Side","सामान तथा सेवा":"Items & Services","सामान वा सेवा, एकाइ, खरिद/बिक्री दर र प्रारम्भिक स्टक राख्नुहोस्।":"Manage goods or services, units, purchase/sales rates and opening stock.","कोड":"Code","सामान":"Goods","सेवा":"Service","एकाइ":"Unit","बिक्री दर":"Sales Rate","खरिद दर":"Purchase Rate","प्रारम्भिक स्टक":"Opening Stock","VAT लाग्ने?":"VAT Applicable?","हो":"Yes","होइन":"No","नयाँ रेकर्ड थप्नुहोस्":"Add New Record","रेकर्ड सुरक्षित गर्नुहोस्":"Save Record","रेकर्ड सुरक्षित भयो।":"Record saved successfully.","पहिले व्यवसाय छान्नुहोस्":"Select a business first","कारोबार रेकर्ड राख्न व्यवसाय workspace आवश्यक छ।":"A business workspace is required to record transactions.","भौचर प्रविष्टि":"Voucher Entry","भौचर":"Vouchers","डेबिट र क्रेडिट बराबर भएको भौचर तयार गरी पोस्ट गर्नुहोस्।":"Create and post vouchers with equal debit and credit totals.","नयाँ दोहोरो लेखा भौचर":"New Double-Entry Voucher","भौचर प्रकार":"Voucher Type","जर्नल":"Journal","ड्राफ्ट":"Draft","पोस्ट भएको":"Posted","भुक्तानी":"Payment","प्राप्ति":"Receipt","कन्ट्रा":"Contra","आर्थिक वर्ष":"Fiscal Year","आर्थिक वर्ष छान्नुहोस्":"Select fiscal year","भौचर नम्बर":"Voucher Number","खाली छोडे स्वतः":"Leave blank for automatic number","मिति":"Date","डेबिट खाता":"Debit Account","प्राप्त रकम जम्मा हुने खाता (डेबिट)":"Cash / Bank Account (Debit)","भुक्तानी / खर्च खाता (डेबिट)":"Payment / Expense Account (Debit)","बाट खाता (डेबिट)":"From Account (Debit)","भुक्तानी हुने Cash / Bank (क्रेडिट)":"Payment from Cash / Bank (Credit)","ग्राहक / आम्दानी खाता (क्रेडिट)":"Customer / Income Account (Credit)","मा खाता (क्रेडिट)":"To Account (Credit)","खाता छान्नुहोस्":"Select account","क्रेडिट खाता":"Credit Account","रकम (रु.)":"Amount (NPR)","विवरण":"Narration","भौचर पोस्ट गर्नुहोस्":"Post Voucher","भौचर बनाउन कम्तीमा दुई खाता चाहिन्छ।":"At least two accounts are required to create a voucher.","सप्लायर भुक्तानीमा सप्लायर छानेर डेबिटमा Trade Payables र क्रेडिटमा Cash/Bank खाता छान्नुहोस्।":"For supplier payments, select a supplier, debit Trade Payables and credit Cash/Bank.","ग्राहकबाट प्राप्तिमा ग्राहक छानेर डेबिटमा Cash/Bank र क्रेडिटमा Trade Receivables खाता छान्नुहोस्।":"For customer receipts, select a customer, debit Cash/Bank and credit Trade Receivables.","भुक्तानी भौचरको क्रेडिट खाता Cash वा Bank हुनुपर्छ।":"A payment voucher must credit Cash or Bank.","प्राप्ति भौचरको डेबिट खाता Cash वा Bank हुनुपर्छ।":"A receipt voucher must debit Cash or Bank.","कन्ट्रा भौचरमा डेबिट र क्रेडिट दुवै Cash/Bank खाता हुनुपर्छ।":"A contra voucher must use Cash or Bank on both sides.","Trade Receivables वा Trade Payables प्रयोग गर्दा सम्बन्धित ग्राहक / सप्लायर छान्नुहोस्।":"Select the related customer or supplier when using Trade Receivables or Trade Payables.","पहिले व्यवसायको आर्थिक वर्ष थप्नुहोस्।":"Add a fiscal year for this business first.","फरक दुई खाता र शून्यभन्दा बढी रकम छान्नुहोस्।":"Select two different accounts and an amount greater than zero.","भौचर मिति छानिएको आर्थिक वर्षभित्र हुनुपर्छ।":"Voucher date must fall within the selected fiscal year.","सम्बन्धित ग्राहक / सप्लायर":"Related Customer / Supplier","भौचर ड्राफ्ट बन्यो तर लाइन सुरक्षित भएन: ":"Voucher draft created, but lines could not be saved: ","भौचर लाइन सुरक्षित भयो तर पोस्ट हुन सकेन: ":"Voucher lines saved, but posting failed: ","सन्तुलित भौचर पोस्ट भयो।":"Balanced voucher posted successfully.","आर्थिक वर्षको नाम":"Fiscal Year Name","सुरु मिति":"Start Date","अन्तिम मिति":"End Date","आर्थिक वर्षको सुरु मिति अन्तिम मितिभन्दा अगाडि हुनुपर्छ।":"Fiscal year start date must be before its end date.","आर्थिक वर्ष थपियो।":"Fiscal year added.","आर्थिक वर्ष सुरक्षित गर्नुहोस्":"Save Fiscal Year","VAT कारोबार सूची":"VAT Transaction List","वित्तीय रिपोर्ट":"Financial Reports","हाल पोस्ट भएका भौचरको सारांश।":"Summary of posted vouchers.","बिक्री/खरिद प्रकारका पोस्ट भएका तथा ड्राफ्ट भौचरहरूको सूची।":"List of sales/purchase type posted and draft vouchers.","पोस्ट भएका भौचर: ":"Posted vouchers: ","डेबिट कुल: रु. ":"Total Debit: NPR ","क्रेडिट कुल: रु. ":"Total Credit: NPR ","{accountingText('अहिलेसम्म कुनै रेकर्ड छैन।',lang)}":"No records yet.","सम्पत्ति":"Asset","दायित्व":"Liability","पूँजी":"Equity","आम्दानी":"Income","खर्च":"Expense","सम्पर्क प्रकार":"Contact Type","सामान कोड":"Item Code","VAT":"VAT","भौचर नं.":"Voucher No.","स्थिति":"Status","डेबिट":"Debit","क्रेडिट":"Credit","यो कारोबार सूची मात्र हो; करयोग्य बिक्री/खरिद, VAT समायोजन र आधिकारिक VAT return गणना अझै जोडिएको छैन।":"This is only a transaction list; taxable sales/purchases, VAT adjustments and official VAT return calculations are not yet implemented.","यो भौचर कुलको प्रारम्भिक सारांश हो; पूर्ण लेजर, ट्रायल ब्यालेन्स, नाफा–नोक्सान र वासलातको प्रमाणीकरण बाँकी छ।":"This is an initial voucher summary; full ledger, trial balance, profit & loss and balance sheet validation are still pending."}[value] || value) : value;
const money = n => new Intl.NumberFormat('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(n||0));

export default function Accounting({ active, businessId, supabase, lang='ne' }) {
  const [rows,setRows] = useState([]);
  const [accounts,setAccounts] = useState([]);
  const [contacts,setContacts] = useState([]);
  const [years,setYears] = useState([]);
  const [pendingVouchers,setPendingVouchers] = useState([]);
  const [loading,setLoading] = useState(false);
  const [saving,setSaving] = useState(false);
  const voucherSubmitGuard=useRef(false);
  const [error,setError] = useState('');
  const [message,setMessage] = useState('');
  const [form,setForm] = useState({});
  const [fiscalForm,setFiscalForm] = useState({name:'',start_date:'',end_date:''});
  const [voucher,setVoucher] = useState({ voucher_type:'journal', voucher_date:nepalTodayIso(), voucher_number:'', narration:'', debit_account:'', credit_account:'', amount:'', fiscal_year_id:'',contact_id:'' });
  const config = configs[active];

  const load = useCallback(async () => {
    if (!businessId || !supabase) { setRows([]); return; }
    setLoading(true); setError(''); setMessage('');
    const {data:sessionData}=await supabase.auth.getSession();
    const userId=sessionData.session?.user?.id;
    if(!navigator.onLine){
      const snapshot=await getBusinessSnapshot(businessId);
      if(config)setRows(snapshot?.[config.table]||[]);
      else if(active==='vouchers'){
        setRows([]);setAccounts(snapshot?.accounts||[]);setContacts(snapshot?.contacts||[]);setYears(snapshot?.years||[]);
        setPendingVouchers(userId?await getPendingVoucherDrafts(businessId,userId):[]);
        const cachedYears=snapshot?.years||[],cachedAccounts=snapshot?.accounts||[];
        setVoucher(old=>({...old,debit_account:old.debit_account||cachedAccounts[0]?.id||'',credit_account:old.credit_account||cachedAccounts[1]?.id||cachedAccounts[0]?.id||'',fiscal_year_id:old.fiscal_year_id||cachedYears.find(x=>x.is_active)?.id||cachedYears[0]?.id||''}));
      }
      setLoading(false);return;
    }
    if (config) {
      const {data,error} = await fetchAllRows(supabase.from(config.table).select('*').eq('business_id',businessId).order('created_at',{ascending:false}).order('id',{ascending:false}));
      if(error) setError(accountingText(error.message,lang)); else {
        setRows(data||[]);
        const snapshot=await getBusinessSnapshot(businessId);
        try{await saveBusinessSnapshot({...snapshot,business_id:businessId,[config.table]:data||[],saved_at:new Date().toISOString()});}catch{}
      }
    } else if (active === 'vouchers') {
      const [{data:v,error:ve},{data:a,error:ae},{data:y,error:ye},{data:c,error:ce}] = await Promise.all([
        fetchAllRows(supabase.from('vouchers').select('id,voucher_number,voucher_type,voucher_date,narration,status,total_debit,total_credit').eq('business_id',businessId).order('voucher_date',{ascending:false}).order('id',{ascending:false})),
        supabase.from('accounts').select('id,code,name,account_type').eq('business_id',businessId).eq('is_active',true).order('code'),
        supabase.from('fiscal_years').select('id,name,start_date,end_date,is_active').eq('business_id',businessId).order('start_date',{ascending:false}),
        supabase.from('contacts').select('id,name,contact_type').eq('business_id',businessId).order('name')
      ]);
      if(ve||ae||ye||ce) setError(ve?.message||ae?.message||ye?.message||ce?.message);
      else {
        setRows(v||[]);setAccounts(a||[]);setContacts(c||[]);setYears(y||[]);
        setPendingVouchers(userId?await getPendingVoucherDrafts(businessId,userId):[]);
        setVoucher(old=>({...old,debit_account:old.debit_account||a?.[0]?.id||'',credit_account:old.credit_account||a?.[1]?.id||a?.[0]?.id||'',fiscal_year_id:old.fiscal_year_id||y?.find(x=>x.is_active)?.id||y?.[0]?.id||''}));
        const snapshot=await getBusinessSnapshot(businessId);
        try{await saveBusinessSnapshot({...snapshot,business_id:businessId,accounts:a||[],contacts:c||[],years:y||[],saved_at:new Date().toISOString()});}catch{}
      }
    } else if (active === 'reports') {
      const {data:v,error:e}=await fetchAllRows(supabase.from('vouchers').select('id,voucher_number,voucher_type,voucher_date,status,total_debit,total_credit').eq('business_id',businessId).eq('status','posted').order('voucher_date',{ascending:false}).order('id',{ascending:false}));
      if(e) setError(e.message); else setRows(v||[]);
    } else if (active === 'vat') {
      const {data:v,error:e}=await fetchAllRows(supabase.from('vouchers').select('id,voucher_number,voucher_type,voucher_date,status,total_debit,total_credit').eq('business_id',businessId).in('voucher_type',['sales','purchase','sales_return','purchase_return']).order('voucher_date',{ascending:false}).order('id',{ascending:false}));
      if(e) setError(e.message); else setRows(v||[]);
    }
    setLoading(false);
  },[active,businessId,supabase,config]);
  useEffect(()=>{setForm({});setPendingVouchers([]);setVoucher(old=>({...old,debit_account:'',credit_account:'',fiscal_year_id:''}));},[businessId]);
  useEffect(()=>{load();},[load]);
  useEffect(()=>{const refresh=()=>load();window.addEventListener('lekhapal:offline-synced',refresh);return()=>window.removeEventListener('lekhapal:offline-synced',refresh);},[load]);

  async function saveMaster(e) {
    e.preventDefault(); setSaving(true); setError(''); setMessage('');
    const payload={business_id:businessId};
    for(const f of config.fields){let val=form[f[0]]; if(val===''||val===undefined) continue; if(f[2]==='number') val=Number(val); if(f[0]==='vat_applicable') val=val==='true'; payload[f[0]]=val;}
    if(!navigator.onLine){
      try{
        const {data:sessionData}=await supabase.auth.getSession();const userId=sessionData.session?.user?.id;
        if(!userId)throw new Error('Login session is unavailable');
        payload.id=crypto.randomUUID();
        const draft={local_id:crypto.randomUUID(),business_id:businessId,user_id:userId,table:config.table,payload,queued_at:new Date().toISOString()};
        await queueMasterDraft(draft);
        setRows(old=>[payload,...old]);
        const snapshot=await getBusinessSnapshot(businessId);
        await saveBusinessSnapshot({...snapshot,business_id:businessId,[config.table]:[payload,...(snapshot?.[config.table]||[])],saved_at:new Date().toISOString()});
        setForm({});setMessage(lang==='en'?'Saved on this device. It will sync when online.':'यस उपकरणमा सुरक्षित भयो। इन्टरनेट आएपछि Sync हुनेछ।');
      }catch(err){setError(err.message||String(err));}
      setSaving(false);return;
    }
    const {error}=await supabase.from(config.table).insert(payload);
    if(error) setError(error.message); else {setForm({});setMessage('रेकर्ड सुरक्षित भयो।');await load();}
    setSaving(false);
  }
  function suggestedAccounts(type,contactId){
    const contact=contacts.find(x=>x.id===contactId);
    const byCode=code=>accounts.find(x=>x.code===code)?.id||'';
    const cash=byCode('SYS-CASH')||byCode('SYS-BANK');
    const bank=byCode('SYS-BANK')||byCode('SYS-CASH');
    const expense=accounts.find(x=>x.account_type==='expense')?.id||byCode('SYS-AP');
    const income=accounts.find(x=>x.account_type==='income')?.id||byCode('SYS-AR');
    if(type==='payment')return {debit_account:contact&&['supplier','both'].includes(contact.contact_type)?byCode('SYS-AP'):expense,credit_account:bank};
    if(type==='receipt')return {debit_account:cash,credit_account:contact&&['customer','both'].includes(contact.contact_type)?byCode('SYS-AR'):income};
    if(type==='contra')return {debit_account:cash,credit_account:bank};
    return {};
  }
  async function createVoucher(e) {
    e.preventDefault();
    if(voucherSubmitGuard.current)return;
    voucherSubmitGuard.current=true;
    setSaving(true); setError('');setMessage('');
    const amount=Number(voucher.amount);
    if(!voucher.fiscal_year_id){setError('पहिले व्यवसायको आर्थिक वर्ष थप्नुहोस्।');setSaving(false);voucherSubmitGuard.current=false;return;}
    if(!voucher.debit_account||!voucher.credit_account||voucher.debit_account===voucher.credit_account||!Number.isFinite(amount)||amount<=0){setError('फरक दुई खाता र शून्यभन्दा बढी रकम छान्नुहोस्।');setSaving(false);voucherSubmitGuard.current=false;return;}
    const debit=accounts.find(a=>a.id===voucher.debit_account),credit=accounts.find(a=>a.id===voucher.credit_account),party=contacts.find(c=>c.id===voucher.contact_id);
    const cashBank=a=>['SYS-CASH','SYS-BANK'].includes(a?.code);
    if([debit?.code,credit?.code].some(code=>['SYS-AR','SYS-AP'].includes(code))&&!party){setError('Trade Receivables वा Trade Payables प्रयोग गर्दा सम्बन्धित ग्राहक / सप्लायर छान्नुहोस्।');setSaving(false);voucherSubmitGuard.current=false;return;}
    if(voucher.voucher_type==='payment'){
      if(party&&(!['supplier','both'].includes(party.contact_type)||debit?.code!=='SYS-AP'||!cashBank(credit))){setError('सप्लायर भुक्तानीमा सप्लायर छानेर डेबिटमा Trade Payables र क्रेडिटमा Cash/Bank खाता छान्नुहोस्।');setSaving(false);voucherSubmitGuard.current=false;return;}
      if(!party&&!cashBank(credit)){setError('भुक्तानी भौचरको क्रेडिट खाता Cash वा Bank हुनुपर्छ।');setSaving(false);voucherSubmitGuard.current=false;return;}
    }
    if(voucher.voucher_type==='receipt'){
      if(party&&(!['customer','both'].includes(party.contact_type)||credit?.code!=='SYS-AR'||!cashBank(debit))){setError('ग्राहकबाट प्राप्तिमा ग्राहक छानेर डेबिटमा Cash/Bank र क्रेडिटमा Trade Receivables खाता छान्नुहोस्।');setSaving(false);voucherSubmitGuard.current=false;return;}
      if(!party&&!cashBank(debit)){setError('प्राप्ति भौचरको डेबिट खाता Cash वा Bank हुनुपर्छ।');setSaving(false);voucherSubmitGuard.current=false;return;}
    }
    if(voucher.voucher_type==='contra'&&(!cashBank(debit)||!cashBank(credit))){setError('कन्ट्रा भौचरमा डेबिट र क्रेडिट दुवै Cash/Bank खाता हुनुपर्छ।');setSaving(false);voucherSubmitGuard.current=false;return;}
    const year=years.find(y=>y.id===voucher.fiscal_year_id);
    if(year&&(voucher.voucher_date<year.start_date||voucher.voucher_date>year.end_date)){setError('भौचर मिति छानिएको आर्थिक वर्षभित्र हुनुपर्छ।');setSaving(false);voucherSubmitGuard.current=false;return;}
    const prefix=({journal:'JV',payment:'PV',receipt:'RV',contra:'CV'})[voucher.voucher_type]||'JV';
    const number=voucher.voucher_number.trim()||(prefix+'-'+voucher.voucher_date.replaceAll('-','')+'-'+Date.now().toString());
    if(!navigator.onLine){
      try{
        const {data:sessionData}=await supabase.auth.getSession();const userId=sessionData.session?.user?.id;
        if(!userId)throw new Error('Login session is unavailable');
        const draft={local_id:crypto.randomUUID(),business_id:businessId,user_id:userId,fiscal_year_id:voucher.fiscal_year_id,voucher_number:number,voucher_type:voucher.voucher_type,voucher_date:voucher.voucher_date,narration:voucher.narration, debit_account:voucher.debit_account,credit_account:voucher.credit_account,contact_id:voucher.contact_id||null,amount,queued_at:new Date().toISOString()};
        await queueVoucherDraft(draft);setPendingVouchers(old=>[...old,draft]);
        setVoucher(old=>({...old,voucher_number:'',narration:'',amount:''}));
        setMessage(lang==='en'?'Voucher saved on this device. It will sync when online.':'भौचर यस उपकरणमा सुरक्षित भयो। इन्टरनेट आएपछि Sync हुनेछ।');
      }catch(err){setError(err.message||String(err));}
      setSaving(false);voucherSubmitGuard.current=false;return;
    }
    try{
      const {data:head,error:he}=await supabase.from('vouchers').insert({business_id:businessId,fiscal_year_id:voucher.fiscal_year_id,voucher_number:number,voucher_type:voucher.voucher_type,voucher_date:voucher.voucher_date,narration:voucher.narration||null,status:'draft',total_debit:amount,total_credit:amount}).select('id').single();
      if(he){setError(he.message);return;}
      const lines=[
        {voucher_id:head.id,business_id:businessId,account_id:voucher.debit_account,contact_id:voucher.contact_id||null,debit:amount,credit:0,line_order:1,description:voucher.narration||null},
        {voucher_id:head.id,business_id:businessId,account_id:voucher.credit_account,contact_id:voucher.contact_id||null,debit:0,credit:amount,line_order:2,description:voucher.narration||null}
      ];
      const {error:le}=await supabase.from('voucher_lines').insert(lines);
      if(le){setError('भौचर ड्राफ्ट बन्यो तर लाइन सुरक्षित भएन: '+le.message+' । ड्राफ्ट हटाइएको छैन; भौचर सूचीमा जाँच गर्नुहोस्।');await load();return;}
      const {data:posted,error:pe}=await supabase.from('vouchers').update({status:'posted'}).eq('id',head.id).eq('business_id',businessId).eq('status','draft').select('id').maybeSingle();
      if(pe||!posted){setError('भौचर लाइन सुरक्षित भयो तर पोस्ट हुन सकेन: '+(pe?.message||'भौचरको स्थिति परिवर्तन भएको हुन सक्छ। सूचीमा जाँच गर्नुहोस्।'));await load();return;}
      setVoucher(old=>({...old,voucher_number:'',narration:'',amount:''}));setMessage('सन्तुलित भौचर पोस्ट भयो।');await load();
    }catch(err){
      setError((lang==='en'?'Could not save voucher: ':'भौचर सुरक्षित गर्न सकिएन: ')+(err.message||String(err)));
      try{await load();}catch{}
    }finally{setSaving(false);voucherSubmitGuard.current=false;}
  }
  async function addFiscalYear(e) {
    e.preventDefault();
    setSaving(true);setError('');setMessage('');
    const {name,start_date,end_date}=fiscalForm;
    if(!name.trim()||!start_date||!end_date){setError('आर्थिक वर्षको नाम र सुरु/अन्तिम मिति भर्नुहोस्।');setSaving(false);return;}
    if(start_date>end_date){setError('आर्थिक वर्षको सुरु मिति अन्तिम मितिभन्दा अगाडि हुनुपर्छ।');setSaving(false);return;}
    const fiscalError=validateNepalFiscalYear(name,start_date,end_date);
    if(fiscalError){
      const messages={
        start:'नेपाली आर्थिक वर्ष श्रावण १ गतेबाट सुरु हुनुपर्छ।',
        range:'अन्तिम मिति अर्को वर्षको आषाढ मसान्त हुनुपर्छ र पूरा आर्थिक वर्ष मिल्नुपर्छ।',
        name:'आर्थिक वर्षको नाम मितिअनुसार हुनुपर्छ (जस्तै २०८३/८४)।'
      };
      setError(messages[fiscalError]);setSaving(false);return;
    }
    const overlap=years.some(y=>start_date<=y.end_date&&end_date>=y.start_date);
    if(overlap){setError('यो मिति दायरा अर्को आर्थिक वर्षसँग जुध्छ।');setSaving(false);return;}
    const {error}=await supabase.from('fiscal_years').insert({business_id:businessId,name:name.trim(),start_date,end_date,is_active:true});
    if(error)setError(error.message);
    else{setFiscalForm({name:'',start_date:'',end_date:''});setMessage('आर्थिक वर्ष थपियो।');await load();}
    setSaving(false);
  }

  if(!businessId) return <div className="panel module"><h2>{accountingText('पहिले व्यवसाय छान्नुहोस्',lang)}</h2><p>{accountingText('कारोबार रेकर्ड राख्न व्यवसाय workspace आवश्यक छ।',lang)}</p></div>;
  return <div className="panel module accounting-module">
    <span className="kicker">{config?.table?.toUpperCase()||active.toUpperCase()}</span>
    <h2>{accountingText(config?.title|| (active==='vouchers'?'भौचर प्रविष्टि':active==='vat'?'VAT कारोबार सूची':'वित्तीय रिपोर्ट'),lang)}</h2>
    <p>{accountingText(config?.description|| (active==='vouchers'?'डेबिट र क्रेडिट बराबर भएको भौचर तयार गरी पोस्ट गर्नुहोस्।':active==='vat'?'बिक्री/खरिद प्रकारका पोस्ट भएका तथा ड्राफ्ट भौचरहरूको सूची।':'हाल पोस्ट भएका भौचरको सारांश।'),lang)}</p>
    {error&&<div className="account-error">{accountingText(error,lang)}</div>}{message&&<div className="account-success">{accountingText(message,lang)}</div>}
    {config&&<form className="account-form" onSubmit={saveMaster}>
      <h3>{accountingText('नयाँ रेकर्ड थप्नुहोस्',lang)}</h3>
      {config.fields.map(f=><label key={f[0]}>{accountingText(f[1],lang)}{f[2]==='select'?<select required={['account_type','contact_type','item_type'].includes(f[0])} value={form[f[0]]??(f[0]==='balance_side'&&form.contact_type==='supplier'?'credit':f[0]==='opening_balance_side'||f[0]==='balance_side'?'debit':f[0]==='vat_applicable'?'true':'')} onChange={e=>{const value=e.target.value;setForm(old=>({...old,[f[0]]:value,...(f[0]==='contact_type'&&!old.balance_side?{balance_side:value==='supplier'?'credit':'debit'}:{})}));}}><option value="">छान्नुहोस्</option>{f[3].map(v=><option key={v} value={v}>{accountingText(labels[v]||v,lang)}</option>)}</select>:<input type={f[2]} min={f[2]==='number'?0:undefined} step={f[2]==='number'?'0.01':undefined} required={f[0]==='name'} value={form[f[0]]??''} onChange={e=>setForm({...form,[f[0]]:e.target.value})}/>}</label>)}
      <button className="primary" disabled={saving}>{accountingText('रेकर्ड सुरक्षित गर्नुहोस्',lang)}</button>
    </form>}
    {active==='vouchers'&&<><form className="account-form voucher-form" onSubmit={createVoucher}>
      <h3>{accountingText('नयाँ दोहोरो लेखा भौचर',lang)}</h3>
      <label>{accountingText('भौचर प्रकार',lang)}<select value={voucher.voucher_type} onChange={e=>{const type=e.target.value;setVoucher(old=>{const p=contacts.find(x=>x.id===old.contact_id);const valid=type==='payment'?p&&['supplier','both'].includes(p.contact_type):type==='receipt'?p&&['customer','both'].includes(p.contact_type):true;const contactId=valid?old.contact_id:'';return {...old,voucher_type:type,contact_id:contactId,...suggestedAccounts(type,contactId)};});}}>{['journal','payment','receipt','contra'].map(v=><option key={v} value={v}>{accountingText(({journal:'जर्नल',payment:'भुक्तानी',receipt:'प्राप्ति',contra:'कन्ट्रा'})[v],lang)}</option>)}</select></label>
      <label>{accountingText('सम्बन्धित ग्राहक / सप्लायर',lang)}<select value={voucher.contact_id||''} onChange={e=>{const contactId=e.target.value;setVoucher(old=>({...old,contact_id:contactId,...suggestedAccounts(old.voucher_type,contactId)}));}}><option value="">—</option>{contacts.filter(c=>voucher.voucher_type==='payment'?['supplier','both'].includes(c.contact_type):voucher.voucher_type==='receipt'?['customer','both'].includes(c.contact_type):true).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label>{accountingText('आर्थिक वर्ष',lang)}<select required value={voucher.fiscal_year_id} onChange={e=>setVoucher({...voucher,fiscal_year_id:e.target.value})}><option value="">{accountingText('आर्थिक वर्ष छान्नुहोस्',lang)}</option>{years.map(y=><option key={y.id} value={y.id}>{y.name} ({y.start_date} – {y.end_date})</option>)}</select></label>
      <label>{accountingText('भौचर नम्बर',lang)}<input value={voucher.voucher_number} onChange={e=>setVoucher({...voucher,voucher_number:e.target.value})} placeholder={accountingText('खाली छोडे स्वतः',lang)}/></label>
      <DualDateField label={accountingText('मिति',lang)} required value={voucher.voucher_date} onChange={value=>setVoucher({...voucher,voucher_date:value})} lang={lang}/>
      <label>{accountingText(voucher.voucher_type==='receipt'?'प्राप्त रकम जम्मा हुने खाता (डेबिट)':voucher.voucher_type==='payment'?'भुक्तानी / खर्च खाता (डेबिट)':voucher.voucher_type==='contra'?'बाट खाता (डेबिट)':'डेबिट खाता',lang)}<select required value={voucher.debit_account} onChange={e=>setVoucher({...voucher,debit_account:e.target.value})}><option value="">{accountingText('खाता छान्नुहोस्',lang)}</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.code? a.code+' - ':''}{a.name}</option>)}</select></label>
      <label>{accountingText(voucher.voucher_type==='payment'?'भुक्तानी हुने Cash / Bank (क्रेडिट)':voucher.voucher_type==='receipt'?'ग्राहक / आम्दानी खाता (क्रेडिट)':voucher.voucher_type==='contra'?'मा खाता (क्रेडिट)':'क्रेडिट खाता',lang)}<select required value={voucher.credit_account} onChange={e=>setVoucher({...voucher,credit_account:e.target.value})}><option value="">खाता छान्नुहोस्</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.code? a.code+' - ':''}{a.name}</option>)}</select></label>
      <label>{accountingText('रकम (रु.)',lang)}<input type="number" min="0.01" step="0.01" required value={voucher.amount} onChange={e=>setVoucher({...voucher,amount:e.target.value})}/></label>
      <label>{accountingText('विवरण',lang)}<input value={voucher.narration} onChange={e=>setVoucher({...voucher,narration:e.target.value})}/></label>
      <small>{voucher.voucher_type==='payment'?(lang==='en'?'Supplier payment: debit Trade Payables and credit Cash/Bank.':'सप्लायर भुक्तानी: Trade Payables डेबिट र Cash/Bank क्रेडिट हुन्छ।'):voucher.voucher_type==='receipt'?(lang==='en'?'Customer receipt: debit Cash/Bank and credit Trade Receivables.':'ग्राहक प्राप्ति: Cash/Bank डेबिट र Trade Receivables क्रेडिट हुन्छ।'):voucher.voucher_type==='contra'?(lang==='en'?'Contra transfers between Cash and Bank.':'कन्ट्रा: Cash र Bank बीच रकम सारिन्छ।'):(lang==='en'?'Journal posts the selected debit and credit accounts.':'जर्नल: छानिएका दुई खातामा डेबिट/क्रेडिट पोस्ट हुन्छ।')}</small>
      <button className="primary" disabled={saving||accounts.length<2||!years.length}>{accountingText('भौचर पोस्ट गर्नुहोस्',lang)}</button>
      {accounts.length<2&&<small>{accountingText('भौचर बनाउन कम्तीमा दुई खाता चाहिन्छ।',lang)}</small>}
    </form>
    {!years.length&&<form className="account-form fiscal-form" onSubmit={addFiscalYear}>
      <h3>{accountingText('पहिलो आर्थिक वर्ष थप्नुहोस्',lang)}</h3>
      <button type="button" className="lightbtn" onClick={()=>setFiscalForm(currentNepalFiscalYear())}>{lang==='en'?'Fill Current Nepal Fiscal Year':'चालु नेपाली आर्थिक वर्ष भर्नुहोस्'}</button>
      <label>{accountingText('आर्थिक वर्षको नाम',lang)}<input required value={fiscalForm.name} onChange={e=>setFiscalForm({...fiscalForm,name:e.target.value})} placeholder="2083/84"/></label>
      <DualDateField label={accountingText('सुरु मिति',lang)} required value={fiscalForm.start_date} onChange={value=>setFiscalForm({...fiscalForm,start_date:value})} lang={lang}/>
      <DualDateField label={accountingText('अन्तिम मिति',lang)} required value={fiscalForm.end_date} onChange={value=>setFiscalForm({...fiscalForm,end_date:value})} lang={lang}/>
      <button className="primary" disabled={saving}>{accountingText('आर्थिक वर्ष सुरक्षित गर्नुहोस्',lang)}</button></form>}</>}
    {active==='reports'&&<div className="report-summary"><b>{accountingText('पोस्ट भएका भौचर: ',lang)}{rows.length}</b><b>{accountingText('डेबिट कुल: रु. ',lang)}{money(rows.reduce((s,r)=>s+Number(r.total_debit||0),0))}</b><b>{accountingText('क्रेडिट कुल: रु. ',lang)}{money(rows.reduce((s,r)=>s+Number(r.total_credit||0),0))}</b></div>}
    {loading?<p>लोड हुँदैछ…</p>:<div className="table-wrap"><table><thead><tr>{(config?.columns|| (active==='vouchers'||active==='vat'?['voucher_number','voucher_type','voucher_date','status','total_debit','total_credit']:['voucher_number','voucher_type','voucher_date','status','total_debit','total_credit'])).map(c=><th key={c}>{accountingText(({code:'कोड',name:'नाम',account_type:'खाताको प्रकार',opening_balance:'प्रारम्भिक मौज्दात',opening_balance_side:'पक्ष',contact_type:'सम्पर्क प्रकार',pan_number:'PAN',phone:'फोन',item_code:'सामान कोड',item_type:'प्रकार',unit:'एकाइ',sales_rate:'बिक्री दर',purchase_rate:'खरिद दर',opening_stock:'प्रारम्भिक स्टक',vat_applicable:'VAT',voucher_number:'भौचर नं.',voucher_type:'प्रकार',voucher_date:'मिति',status:'स्थिति',total_debit:'डेबिट',total_credit:'क्रेडिट'})[c]||c,lang)}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.id}>{(config?.columns||['voucher_number','voucher_type','voucher_date','status','total_debit','total_credit']).map(c=><td key={c}>{c==='total_debit'||c==='total_credit'||c==='opening_balance'||c==='sales_rate'||c==='purchase_rate'||c==='opening_stock'?money(r[c]):labels[r[c]]||r[c]||'—'}</td>)}</tr>)}{active==='vouchers'&&pendingVouchers.map(r=><tr key={r.local_id}><td>{r.voucher_number}</td><td>{labels[r.voucher_type]||r.voucher_type}</td><td>{r.voucher_date}</td><td>{lang==='en'?'Pending Sync':'सिंक हुन बाँकी'}</td><td>{money(r.amount)}</td><td>{money(r.amount)}</td></tr>)}{!rows.length&&!pendingVouchers.length&&<tr><td colSpan={(config?.columns||['a','b','c','d','e','f']).length}>{accountingText('अहिलेसम्म कुनै रेकर्ड छैन।',lang)}</td></tr>}</tbody></table></div>}
    {active==='vat'&&<p className="module-note">{accountingText('यो कारोबार सूची मात्र हो; करयोग्य बिक्री/खरिद, VAT समायोजन र आधिकारिक VAT return गणना अझै जोडिएको छैन।',lang)}</p>}
    {active==='reports'&&<p className="module-note">{accountingText('यो भौचर कुलको प्रारम्भिक सारांश हो; पूर्ण लेजर, ट्रायल ब्यालेन्स, नाफा–नोक्सान र वासलातको प्रमाणीकरण बाँकी छ।',lang)}</p>}
  </div>;
}
