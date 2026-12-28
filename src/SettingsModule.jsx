import { useCallback, useEffect, useState } from 'react';
import DualDateField from './DualDateField.jsx';
import { currentNepalFiscalYear, validateNepalFiscalYear } from './lib/nepalFiscalYear.js';
import { adToBs, formatBs } from '@inicrea/bikram-sambat-core';
import { fetchAllRows } from './lib/fetchAllRows.js';
const displayDualDate=(value,lang)=>{try{return <span className="settings-dual-date"><b>{formatBs(adToBs(value),'YYYY-MM-DD',{locale:lang==='en'?'en':'ne'})}</b><small>{value}</small></span>;}catch{return value||'—';}};

const t=(ne,en,lang)=>lang==='en'?en:ne;
export default function SettingsModule({businessId,supabase,lang='ne'}){
  const [business,setBusiness]=useState({name:'',business_type:'general',pan_number:'',vat_number:'',address:'',phone:'',email:'',stock_cost_method:'weighted_average',office_type:'head_office',branch_code:'01'});
  const [years,setYears]=useState([]);
  const [yearForm,setYearForm]=useState({name:'',start_date:'',end_date:'',is_active:true});
  const [loading,setLoading]=useState(false),[saving,setSaving]=useState(false);
  const [error,setError]=useState(''),[message,setMessage]=useState('');

  const load=useCallback(async()=>{
    if(!businessId||!supabase)return;
    setLoading(true);setError('');
    const [b,y]=await Promise.all([
      supabase.from('businesses').select('name,business_type,pan_number,vat_number,address,phone,email,stock_cost_method,office_type,branch_code').eq('id',businessId).single(),
      supabase.from('fiscal_years').select('id,name,start_date,end_date,is_active').eq('business_id',businessId).order('start_date',{ascending:false})
    ]);
    if(b.error||y.error)setError((b.error||y.error).message);
    else{setBusiness({...b.data});setYears(y.data||[]);}
    setLoading(false);
  },[businessId,supabase]);
  useEffect(()=>{load();},[load]);

  async function saveBusiness(e){
    e.preventDefault();setSaving(true);setError('');setMessage('');
    const {error}=await supabase.from('businesses').update({
      name:business.name.trim(),business_type:business.business_type,
      pan_number:business.pan_number||null,vat_number:business.vat_number||null,
      address:business.address||null,phone:business.phone||null,email:business.email||null,stock_cost_method:business.stock_cost_method||'weighted_average',office_type:business.office_type||'head_office',branch_code:business.office_type==='branch'?(business.branch_code||'01'):null
    }).eq('id',businessId);
    if(error)setError(error.message);
    else setMessage(t('व्यवसाय विवरण सुरक्षित भयो।','Business details saved.',lang));
    setSaving(false);
  }
  async function addYear(e){
    e.preventDefault();setSaving(true);setError('');setMessage('');
    if(yearForm.start_date>yearForm.end_date){setError(t('सुरु मिति अन्तिम मितिभन्दा पछाडि हुन मिल्दैन।','Start date must not be after end date.',lang));setSaving(false);return;}
    const fiscalError=validateNepalFiscalYear(yearForm.name,yearForm.start_date,yearForm.end_date);
    if(fiscalError){
      const messages={
        start:t('नेपाली आर्थिक वर्ष श्रावण १ गतेबाट सुरु हुनुपर्छ।','A Nepal fiscal year must start on 1 Shrawan. ',lang),
        range:t('अन्तिम मिति अर्को वर्षको आषाढ मसान्त हुनुपर्छ र सुरु/अन्तिम मिति पूरा आर्थिक वर्षसँग मिल्नुपर्छ।','The end date must be the last day of Ashadh in the following year.',lang),
        name:t('आर्थिक वर्षको नाम मितिअनुसार हुनुपर्छ (जस्तै २०८३/८४)।','Fiscal year name must match its dates (for example 2083/84).',lang)
      };
      setError(messages[fiscalError]);setSaving(false);return;
    }
    const overlap=years.some(y=>yearForm.start_date<=y.end_date&&yearForm.end_date>=y.start_date);
    if(overlap){setError(t('यो मिति दायरा अर्को आर्थिक वर्षसँग जुध्छ।','This date range overlaps another fiscal year.',lang));setSaving(false);return;}
    const {data,error}=await supabase.from('fiscal_years').insert({
      business_id:businessId,name:yearForm.name.trim(),start_date:yearForm.start_date,
      end_date:yearForm.end_date,is_active:true
    }).select('id').single();
    if(error)setError(error.message);
    else{
      const oldIds=years.filter(y=>y.is_active).map(y=>y.id);
      if(oldIds.length){
        const {error:updateError}=await supabase.from('fiscal_years').update({is_active:false}).in('id',oldIds);
        if(updateError)setError(t('नयाँ आर्थिक वर्ष थपियो, तर पुरानो सक्रिय वर्ष बन्द गर्न सकिएन: ','New fiscal year was added, but previous active years could not be deactivated: ',lang)+updateError.message);
      }
      setYearForm({name:'',start_date:'',end_date:'',is_active:true});
      if(!error) setMessage(t('आर्थिक वर्ष थपियो।','Fiscal year added.',lang));
      await load();
    }
    setSaving(false);
  }
  async function setActive(id){
    setSaving(true);setError('');setMessage('');
    const {error:offError}=await supabase.from('fiscal_years').update({is_active:false}).eq('business_id',businessId);
    if(offError){setError(offError.message);setSaving(false);return;}
    const {error:onError}=await supabase.from('fiscal_years').update({is_active:true}).eq('id',id).eq('business_id',businessId);
    if(onError)setError(onError.message);
    else setMessage(t('सक्रिय आर्थिक वर्ष परिवर्तन भयो।','Active fiscal year changed.',lang));
    await load();setSaving(false);
  }

  if(!businessId)return <div className="panel module"><h2>{t('पहिले व्यवसाय छान्नुहोस्','Select a business first',lang)}</h2></div>;
  return <div className="panel module accounting-module">
    <span className="kicker">BUSINESS SETTINGS</span>
    <h2>{t('व्यवसाय सेटिङ','Business Settings',lang)}</h2>
    <p>{t('व्यवसायको दर्ता विवरण र आर्थिक वर्ष व्यवस्थापन गर्नुहोस्।','Manage business registration details and fiscal years.',lang)}</p>
    {error&&<div className="account-error">{error}</div>}
    {message&&<div className="account-success">{message}</div>}
    {loading?<p>{t('लोड हुँदैछ…','Loading…',lang)}</p>:<>
      <form className="account-form" onSubmit={saveBusiness}>
        <h3>{t('व्यवसाय विवरण','Business Profile',lang)}</h3>
        <label>{t('व्यवसायको नाम','Business Name',lang)}<input required value={business.name} onChange={e=>setBusiness({...business,name:e.target.value})}/></label>
        <label>{t('व्यवसायको प्रकार','Business Type',lang)}<select value={business.business_type||'general'} onChange={e=>setBusiness({...business,business_type:e.target.value})}>
          {['general','retail','wholesale','service','hotel','manufacturing','construction','other'].map(v=><option key={v} value={v}>{v}</option>)}
        </select></label>
        <label>{t('कार्यालयको प्रकार','Office Type',lang)}<select value={business.office_type||'head_office'} onChange={e=>setBusiness({...business,office_type:e.target.value})}><option value="head_office">{t('मुख्य कार्यालय (HO)','Head Office (HO)',lang)}</option><option value="branch">{t('शाखा कार्यालय (BR)','Branch Office (BR)',lang)}</option></select></label>
        {business.office_type==='branch'&&<label>{t('शाखा कोड','Branch Code',lang)}<input value={business.branch_code||'01'} maxLength={10} onChange={e=>setBusiness({...business,branch_code:e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,'')})} placeholder="01"/><small>{t('जस्तै 01, 02 वा KTM। बिल नम्बरमा BR01 जस्तो कोड देखिन्छ।','For example 01, 02 or KTM. Invoice numbers will show a code such as BR01.',lang)}</small></label>}
        <label>{t('स्टक मूल्याङ्कन विधि','Stock Costing Method',lang)}<select value={business.stock_cost_method||'weighted_average'} onChange={e=>setBusiness({...business,stock_cost_method:e.target.value})}><option value="weighted_average">Weighted Average</option><option value="fifo">FIFO</option></select><small>{t('यो विधि नयाँ पोस्ट हुने कारोबारमा लागू हुन्छ। पुराना पोस्ट भएका कारोबार पुनः गणना हुँदैनन्।','Applies to newly posted transactions. Existing posted transactions are not recalculated.',lang)}</small></label>
        <label>PAN Number<input value={business.pan_number||''} onChange={e=>setBusiness({...business,pan_number:e.target.value})}/></label>
        <label>VAT Number<input value={business.vat_number||''} onChange={e=>setBusiness({...business,vat_number:e.target.value})}/></label>
        <label>{t('ठेगाना','Address',lang)}<input value={business.address||''} onChange={e=>setBusiness({...business,address:e.target.value})}/></label>
        <label>{t('फोन','Phone',lang)}<input value={business.phone||''} onChange={e=>setBusiness({...business,phone:e.target.value})}/></label>
        <label>Email<input type="email" value={business.email||''} onChange={e=>setBusiness({...business,email:e.target.value})}/></label>
        <button className="primary" disabled={saving}>{t('विवरण सुरक्षित गर्नुहोस्','Save Details',lang)}</button>
      </form>
      <div className="invoice-list">
        <h3>{t('आर्थिक वर्षहरू','Fiscal Years',lang)}</h3>
        <div className="table-wrap"><table><thead><tr><th>{t('आर्थिक वर्ष','Fiscal Year',lang)}</th><th>{t('सुरु मिति','Start Date',lang)}</th><th>{t('अन्तिम मिति','End Date',lang)}</th><th>{t('स्थिति','Status',lang)}</th><th>{t('कार्य','Action',lang)}</th></tr></thead><tbody>
          {years.map(y=><tr key={y.id}><td>{y.name}</td><td>{displayDualDate(y.start_date,lang)}</td><td>{displayDualDate(y.end_date,lang)}</td><td>{y.is_active?t('सक्रिय','Active',lang):t('निष्क्रिय','Inactive',lang)}</td><td>{!y.is_active&&<button type="button" className="lightbtn" disabled={saving} onClick={()=>setActive(y.id)}>{t('सक्रिय बनाउनुहोस्','Set Active',lang)}</button>}</td></tr>)}
          {!years.length&&<tr><td colSpan="5">{t('आर्थिक वर्ष थपिएको छैन।','No fiscal year added yet.',lang)}</td></tr>}
        </tbody></table></div>
      </div>
      <div className="invoice-list backup-panel">
        <h3>{t('ब्याकअप तथा रिस्टोर','Backup & Restore',lang)}</h3>
        <p>{t('यो व्यवसायको लेखा, मासिक VAT र बैंक स्टेटमेन्ट विवरण JSON फाइलका रूपमा डाउनलोड गर्नुहोस्। Restore गर्दा बैंक मिलान पुनः जाँच गर्नुपर्छ।','Download accounting, monthly VAT and bank statement data as JSON. Restored bank reconciliations must be re-matched and finalized again.',lang)}</p>
        <button type="button" className="primary" disabled={saving} onClick={async()=>{
          setSaving(true);setError('');setMessage('');
          try{
            const {data:sessionData}=await supabase.auth.getSession();
            const userId=sessionData.session?.user?.id;
            const {data:owner,error:ownerError}=await supabase.from('businesses').select('owner_id').eq('id',businessId).single();
            if(ownerError)throw ownerError;
            if(owner?.owner_id!==userId)throw new Error(t('ब्याकअप लिन व्यवसाय मालिक आवश्यक छ।','Only the business owner can create a backup.',lang));
            const tables=['fiscal_years','accounts','contacts','items','vouchers','voucher_lines','invoices','invoice_lines','stock_movements','vat_monthly_summaries','bank_reconciliations','bank_statement_lines'];
            const records={};
            for(const table of tables){
              const {data,error}=await fetchAllRows(supabase.from(table).select('*').eq('business_id',businessId).order('id'));
              if(error)throw error;
              records[table]=data||[];
            }
            const backup={format_version:1,created_at:new Date().toISOString(),business_id:businessId,business, ...records};
            const blob=new Blob([JSON.stringify(backup,null,2)],{type:'application/json'});
            const url=URL.createObjectURL(blob);const a=document.createElement('a');
            a.href=url;a.download='lekhapal-backup-'+businessId+'-'+new Date().toISOString().slice(0,10)+'.json';
            document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);
            setMessage(t('ब्याकअप फाइल डाउनलोड भयो।','Backup file downloaded.',lang));
          }catch(err){setError(err.message||String(err));}
          setSaving(false);
        }}>{t('ब्याकअप डाउनलोड गर्नुहोस्','Download Backup',lang)}</button>
        <label>{t('ब्याकअप फाइल Restore गर्नुहोस्','Restore Backup File',lang)}<input type="file" accept="application/json,.json" disabled={saving} onChange={async e=>{
          const file=e.target.files?.[0];if(!file)return;
          setError('');setMessage('');
          try{
            const backup=JSON.parse(await file.text());
            if(!window.confirm(t('यो Restore खाली व्यवसायमा मात्र हुन्छ। चयन गरिएको व्यवसाय खाली छ भने मात्र अगाडि बढ्नुहोस्।','Restore runs only into an empty business. Continue only if the selected workspace is empty.',lang)))return;
            setSaving(true);
            const {data,error}=await supabase.rpc('restore_business_backup',{p_target_business_id:businessId,p_backup:backup});
            if(error)throw error;
            if(data?.success)setMessage(t('Backup Restore सफल भयो।','Backup restored successfully.',lang));
            else throw new Error(data?.message||'Restore did not complete');
            await load();
          }catch(err){setError(err.message||String(err));}
          finally{setSaving(false);e.target.value='';}
        }}/></label>
        <small>{t('Restore ले चयन गरिएको व्यवसाय खाली नभए अस्वीकार गर्छ। यसले पुरानो कारोबार मेटाउँदैन।','Restore refuses non-empty workspaces and does not delete existing transactions.',lang)}</small>
      </div>
      <form className="account-form fiscal-form" onSubmit={addYear}>
        <h3>{t('नयाँ आर्थिक वर्ष थप्नुहोस्','Add Fiscal Year',lang)}</h3>
        <button type="button" className="lightbtn" onClick={()=>{const fy=currentNepalFiscalYear();setYearForm({...yearForm,...fy});}}>{t('चालु नेपाली आर्थिक वर्ष भर्नुहोस्','Fill Current Nepal Fiscal Year',lang)}</button>
        {!yearForm.end_date&&<small>{t('चालु वर्षको अन्तिम मिति आधिकारिक पात्रोबाट जाँच गरी AD वा BS क्यालेन्डरमा छान्नुहोस्।','Please verify the current year end date against the official calendar and select it using the AD or BS calendar.',lang)}</small>}
        <label>{t('आर्थिक वर्षको नाम','Fiscal Year Name',lang)}<input required value={yearForm.name} onChange={e=>setYearForm({...yearForm,name:e.target.value})} placeholder="2083/84"/></label>
        <DualDateField label={t('सुरु मिति','Start Date',lang)} required value={yearForm.start_date} onChange={value=>setYearForm({...yearForm,start_date:value})} lang={lang}/>
        <DualDateField label={t('अन्तिम मिति','End Date',lang)} required value={yearForm.end_date} onChange={value=>setYearForm({...yearForm,end_date:value})} lang={lang}/>
        <button className="primary" disabled={saving}>{t('आर्थिक वर्ष सुरक्षित गर्नुहोस्','Save Fiscal Year',lang)}</button>
      </form>
    </>}
  </div>;
}
