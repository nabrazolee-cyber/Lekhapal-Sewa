import { useEffect, useState } from 'react';
import { supabase, supabaseReady } from './lib/supabase.js';
import Accounting from './Accounting.jsx';
import ReportsModule from './ReportsModule.jsx';
import InvoiceModule from './InvoiceModule.jsx';
import OperationsModule from './OperationsModule.jsx';
import SettingsModule from './SettingsModule.jsx';
import UsersModule from './UsersModule.jsx';
import { syncQueuedMasterDrafts, syncQueuedInvoiceDrafts, syncQueuedVoucherDrafts } from './lib/offlineQueue.js';
import { currentNepalFiscalYear } from './lib/nepalFiscalYear.js';

const nav = [
  ['dashboard','ड्यासबोर्ड','Dashboard'],
  ['businesses','व्यवसाय','Businesses'],
  ['accounts','खाताहरू','Chart of Accounts'],
  ['contacts','ग्राहक / सप्लायर','Contacts'],
  ['items','सामान तथा सेवा','Items & Services'],
  ['vouchers','भौचर','Vouchers'],
  ['sales','बिक्री','Sales'],
  ['purchase','खरिद','Purchase'],
  ['inventory','स्टक','Inventory'],
  ['cashbank','नगद तथा बैंक','Cash & Bank'],
  ['vat','VAT विवरण','VAT Register'],
  ['reports','वित्तीय रिपोर्ट','Financial Reports'],
  ['users','प्रयोगकर्ता','Users'],
  ['settings','सेटिङ','Settings']
];
const moduleInfo = {
  accounts:'खाता समूह र व्यक्तिगत खाताहरू बनाउने, opening balance राख्ने तथा खाताको प्रकार छान्ने।',
  contacts:'ग्राहक, सप्लायर र दुवै प्रकारका सम्पर्कहरूको विवरण तथा बाँकी रकम राख्ने।',
  items:'सामान वा सेवा, कोड, एकाइ, खरिद/बिक्री दर र प्रारम्भिक स्टक व्यवस्थापन।',
  vouchers:'जर्नल, भुक्तानी, प्राप्ति र कन्ट्रा भौचर तयार गर्ने। पोस्ट गर्नुअघि डेबिट र क्रेडिट बराबर हुनुपर्छ।',
  sales:'बिक्री बिल, बिक्री फिर्ता, ग्राहकको बाँकी र कर विवरण।',
  purchase:'खरिद बिल, खरिद फिर्ता, सप्लायरको बाँकी र कर विवरण।',
  inventory:'स्टक मौज्दात, गोदाम, सामान आवागमन र स्टक मूल्याङ्कन।',
  cashbank:'नगद किताब, बैंक किताब, बैंक कारोबार र मिलान।',
  vat:'खरिद तथा बिक्री VAT र मासिक VAT विवरण।',
  reports:'लेजर, ट्रायल ब्यालेन्स, नाफा-नोक्सान, वासलात र कारोबार रिपोर्ट।',
  users:'व्यवसायअनुसार प्रयोगकर्ता र पहुँच भूमिका व्यवस्थापन।',
  settings:'आर्थिक वर्ष, व्यवसाय सेटिङ, ब्याकअप र Online Sync।'
};


const appTranslations = {"कार्यरत व्यवसाय":"Active Business","सबै प्रकारका व्यवसायका लागि लेखा प्रणाली":"Accounting for every type of business","लगआउट":"Log out","व्यवसाय व्यवस्थापन":"Business Management","एउटै लगइनबाट धेरै व्यवसायका छुट्टाछुट्टै हिसाब राख्न सकिन्छ।":"Manage separate accounts for multiple businesses with one login.","नयाँ व्यवसाय थप्नुहोस्":"Add New Business","व्यवसायको नाम":"Business Name","व्यवसायको प्रकार":"Business Type","सामान्य व्यवसाय":"General Business","खुद्रा व्यापार":"Retail","थोक व्यापार":"Wholesale","सेवा व्यवसाय":"Services","होटल / रेस्टुरेन्ट":"Hotel / Restaurant","निर्माण व्यवसाय":"Construction","अन्य":"Other","PAN नम्बर":"PAN Number","VAT नम्बर":"VAT Number","ठेगाना":"Address","फोन":"Phone","व्यवसाय सुरक्षित गर्नुहोस्":"Save Business","व्यवसाय थप्न पहिले लगइन गर्नुहोस्।":"Please log in to add a business.","व्यवसायको सम्पूर्ण हिसाब, एउटै ठाउँमा":"All your business accounts, in one place","बिक्री, खरिद, नगद, बैंक, स्टक, VAT र वित्तीय रिपोर्ट व्यवस्थित रूपमा राख्नुहोस्।":"Manage sales, purchases, cash, bank, inventory, VAT and financial reports.","सुरु गर्न लगइन गर्नुहोस्":"Log in to get started","आफ्नो प्रयोगकर्ता खाताबाट लगइन गरेपछि व्यवसाय थप्न र हिसाब राख्न सक्नुहुन्छ।":"Log in to add businesses and manage accounts.","मुख्य सुविधाहरू":"Main Features","आवश्यक लेखा मोड्युल छान्नुहोस्।":"Choose an accounting module.","प्रयोगकर्ता लगइन":"User Login","आफ्नो खाताबाट लगइन गर्नुहोस्।":"Log in with your account.","खाता खोल्नुहोस्":"Create Account","नयाँ प्रयोगकर्ता? खाता खोल्नुहोस्":"New user? Create an account","पहिले नै खाता छ? लगइन":"Already have an account? Log in","लगइन":"Log in","व्यवसाय":"Businesses","प्रयोगकर्ता":"Users","हालको व्यवसाय":"Current Business","छानिएको छैन":"Not selected","लगइन भएको":"Logged in","लगइन छैन":"Not logged in","प्रणाली":"System","व्यवसाय सफलतापूर्वक थपियो।":"Business added successfully.","दर्ता अनुरोध सफल भयो। इमेल पुष्टि आवश्यक हुन सक्छ।":"Sign-up submitted. Email confirmation may be required.","लगइन सफल भयो।":"Login successful.","Password (कम्तीमा ६ अक्षर)":"Password (at least 6 characters)"};
const appText = (value,lang) => lang==='en' ? (appTranslations[value] || value) : value;

export default function App(){
  const [lang,setLang]=useState(()=>localStorage.getItem('lekhapal-language')||'ne');
  const [active,setActive]=useState('dashboard');
  const [session,setSession]=useState(null);
  const [email,setEmail]=useState('');
  const [password,setPassword]=useState('');
  const [businesses,setBusinesses]=useState([]);
  const [current,setCurrent]=useState('');
  const [businessName,setBusinessName]=useState('');
  const [businessType,setBusinessType]=useState('general');
  const [pan,setPan]=useState('');
  const [vat,setVat]=useState('');
  const [address,setAddress]=useState('');
  const [phone,setPhone]=useState('');
  const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);
  const [online,setOnline]=useState(()=>navigator.onLine);
  const [authMode,setAuthMode]=useState('login');

  async function loadBusinesses(){
    if(!supabase || !session?.user) return;
    const {data,error}=await supabase.from('businesses').select('id,name,business_type,pan_number,vat_number').order('created_at');
    if(error){setNotice(error.message);return;}
    setBusinesses(data||[]);
    if(data?.length && !data.some(b=>b.id===current)) setCurrent(data[0].id);
  }
  useEffect(()=>{
    const update=()=>setOnline(navigator.onLine);
    window.addEventListener('online',update);window.addEventListener('offline',update);
    return()=>{window.removeEventListener('online',update);window.removeEventListener('offline',update);};
  },[]);
  useEffect(()=>{
    if(!supabase) return;
    supabase.auth.getSession().then(({data})=>setSession(data.session));
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,next)=>setSession(next));
    return ()=>subscription.unsubscribe();
  },[]);
  useEffect(()=>{ if(session) loadBusinesses(); else {setBusinesses([]);setCurrent('');} },[session]);
  useEffect(()=>{
    if(!session?.user?.id||!supabase)return;
    let active=true;
    supabase.rpc('claim_legacy_business').then(({data,error})=>{
      if(active&&!error&&data?.claimed) loadBusinesses();
    });
    return()=>{active=false;};
  },[session]);
  useEffect(()=>{
    if(!session?.user?.id||!supabase)return;
    let active=true;
    const sync=async()=>{
      if(!navigator.onLine)return;
      try{
        const masters=await syncQueuedMasterDrafts(supabase,session.user.id);
        const invoices=await syncQueuedInvoiceDrafts(supabase,session.user.id);
        const vouchers=await syncQueuedVoucherDrafts(supabase,session.user.id);
        const total=masters.synced+invoices.synced+vouchers.synced;
        if(active&&total>0){
          setNotice(lang==='en'?total+' offline transaction(s) synced.':total+' अफलाइन कारोबार Sync भए।');
          window.dispatchEvent(new Event('lekhapal:offline-synced'));
        }
      }catch(error){if(active)setNotice(error.message||'Offline sync failed');}
    };
    window.addEventListener('online',sync);
    if(navigator.onLine)sync();
    return()=>{active=false;window.removeEventListener('online',sync);};
  },[session,supabase,lang]);
  async function login(e){
    e.preventDefault(); setBusy(true); setNotice('');
    const result = authMode==='signup'
      ? await supabase.auth.signUp({email,password})
      : await supabase.auth.signInWithPassword({email,password});
    setNotice(result.error ? result.error.message : (authMode==='signup' ? 'दर्ता अनुरोध सफल भयो। इमेल पुष्टि आवश्यक हुन सक्छ।' : 'लगइन सफल भयो।'));
    setBusy(false);
  }
  async function createBusiness(e){
    e.preventDefault();
    if(!supabase || !session) return;
    setBusy(true);setNotice('');
    const {data,error}=await supabase.from('businesses').insert({
      name:businessName.trim(),business_type:businessType,pan_number:pan||null,
      vat_number:vat||null,address:address||null,phone:phone||null,owner_id:session.user.id
    }).select('id,name,business_type,pan_number,vat_number').single();
    if(error) setNotice(error.message);
    else {
      setBusinesses(old=>[...old,data]);setCurrent(data.id);setBusinessName('');setPan('');setVat('');setAddress('');setPhone('');
      try{
        const fy=currentNepalFiscalYear();
        const {error:fyError}=await supabase.from('fiscal_years').insert({business_id:data.id,name:fy.name,start_date:fy.start_date,end_date:fy.end_date,is_active:true});
        if(fyError) setNotice('व्यवसाय थपियो, तर चालु आर्थिक वर्ष सुरक्षित भएन: '+fyError.message);
        else setNotice('व्यवसाय र चालु नेपाली आर्थिक वर्ष सफलतापूर्वक थपियो।');
      }catch(fyError){setNotice('व्यवसाय थपियो, तर आर्थिक वर्ष स्वतः बनाउन सकिएन: '+(fyError.message||String(fyError)));}
    }
    setBusy(false);
  }
  async function logout(){await supabase?.auth.signOut();setNotice('');}
  const selected=nav.find(x=>x[0]===active);
  const business=businesses.find(x=>x.id===current);

  return <div className="layout">
    <aside className="sidebar">
      <div className="brand"><div className="logo">LS</div><div><b>Lekhapal Sewa</b><small>ACCOUNTING SOFTWARE</small></div></div>
      <div className="workspace"><small>{appText('कार्यरत व्यवसाय',lang)}</small>
        <select value={current} onChange={e=>setCurrent(e.target.value)} disabled={!businesses.length}>
          {!businesses.length&&<option value="">व्यवसाय थप्नुहोस्</option>}
          {businesses.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <span>{business?.business_type||'Business workspace'}</span>
      </div>
      <nav className="erp-nav">
        {[['OVERVIEW',['dashboard','businesses']],['MASTERS',['accounts','contacts','items']],['TRANSACTIONS',['vouchers','sales','purchase']],['INVENTORY & TAX',['inventory','cashbank','vat']],['REPORTS & ADMIN',['reports','users','settings']]].map(([group,ids])=><div className="nav-group" key={group}><div className="nav-group-title">{group}</div>{ids.map(id=>{const item=nav.find(x=>x[0]===id);return <button key={id} className={active===id?'nav active':'nav'} onClick={()=>setActive(id)}><span className="nav-icon">{({dashboard:'⌂',businesses:'▦',accounts:'≡',contacts:'♙',items:'▤',vouchers:'▧',sales:'↗',purchase:'↙',inventory:'▥',cashbank:'▣',vat:'%',reports:'▥',users:'♧',settings:'⚙'})[id]}</span><span className="nav-label"><b>{lang==='en'?item[2]:item[1]}</b><small>{lang==='en'?item[1]:item[2]}</small></span><span className="nav-arrow">›</span></button>})}</div>)}
      </nav>
      <div className="sidefoot">{appText('सबै प्रकारका व्यवसायका लागि लेखा प्रणाली',lang)}</div>
    </aside>
    <main className="main">
      <header className="top"><div><small>LEKHAPAL SEWA / {business?.name||'BUSINESS WORKSPACE'}</small><h1>{lang==='en'?selected?.[2]:selected?.[1]}</h1></div>
        <div className="topright"><button className="lightbtn" onClick={()=>{const next=lang==='ne'?'en':'ne';setLang(next);localStorage.setItem('lekhapal-language',next);}}>{lang==='ne'?'English':'नेपाली'}</button><span className={supabaseReady?'status good':'status'}>{supabaseReady?'Cloud configured':'Setup required'}</span><span className={online?'status good':'status'}>{online?'Online':'Offline · Local mode'}</span>{session?<button className="lightbtn" onClick={logout}>{appText('लगआउट',lang)}</button>:<span className="avatar">LS</span>}</div>
      </header>
      <section className="content">
        {active==='dashboard'&&<><div className="welcome"><div><span className="kicker">ACCOUNTING FOR EVERY BUSINESS</span><h2>{appText('व्यवसायको सम्पूर्ण हिसाब, एउटै ठाउँमा',lang)}</h2><p>{appText('बिक्री, खरिद, नगद, बैंक, स्टक, VAT र वित्तीय रिपोर्ट व्यवस्थित रूपमा राख्नुहोस्।',lang)}</p></div><div className="welcome-mark"><span>LS</span><small>ACCOUNTING<br/>ERP</small></div></div>
          {!session&&<div className="notice"><b>{appText('सुरु गर्न लगइन गर्नुहोस्',lang)}</b><span>{appText('आफ्नो प्रयोगकर्ता खाताबाट लगइन गरेपछि व्यवसाय थप्न र हिसाब राख्न सक्नुहुन्छ।',lang)}</span></div>}
          <div className="stats">{[['व्यवसाय',String(businesses.length),'Business workspaces'],['हालको व्यवसाय',business?.name||'छानिएको छैन','Selected business'],['प्रयोगकर्ता',session?'लगइन भएको':'लगइन छैन','Account status'],['प्रणाली','Online','Connection']].map(x=><article className="stat" key={x[0]}><small>{appText(x[0],lang)}</small><strong>{appText(x[1],lang)}</strong><span>{x[2]}</span></article>)}</div>
          <div className="panel dashboard-workspace"><div className="section-heading"><div><span className="kicker">WORKSPACE SHORTCUTS</span><h3>{appText('मुख्य सुविधाहरू',lang)}</h3><p>{appText('आवश्यक लेखा मोड्युल छान्नुहोस्।',lang)}</p></div><span className="section-hint">SELECT A MODULE</span></div><div className="quick">{nav.slice(2).map(([id,ne,en])=><button key={id} onClick={()=>setActive(id)}><span className="quick-symbol">{({accounts:'≡',contacts:'♙',items:'▤',vouchers:'▧',sales:'↗',purchase:'↙',inventory:'▥',cashbank:'▣',vat:'%',reports:'▥',users:'♧',settings:'⚙'})[id]}</span><b>{lang==='en'?en:ne}</b><small>{lang==='en'?ne:en}</small><span className="quick-arrow">→</span></button>)}</div></div>
        </>}
        {active==='businesses'&&<div className="panel module"><span className="kicker">BUSINESS SETUP</span><h2>{appText('व्यवसाय व्यवस्थापन',lang)}</h2><p>{appText('एउटै लगइनबाट धेरै व्यवसायका छुट्टाछुट्टै हिसाब राख्न सकिन्छ।',lang)}</p>
          <div className="business-list">{businesses.map(b=><button key={b.id} className={current===b.id?'business-row chosen':'business-row'} onClick={()=>setCurrent(b.id)}><b>{b.name}</b><span>{b.business_type} · PAN {b.pan_number||'—'} · VAT {b.vat_number||'—'}</span></button>)}</div>
          {session?<form className="business-form" onSubmit={createBusiness}><h3>{appText('नयाँ व्यवसाय थप्नुहोस्',lang)}</h3>
            <label>{appText('व्यवसायको नाम',lang)}<input value={businessName} onChange={e=>setBusinessName(e.target.value)} required placeholder="जस्तै: ABC Traders"/></label>
            <label>{appText('व्यवसायको प्रकार',lang)}<select value={businessType} onChange={e=>setBusinessType(e.target.value)}><option value="general">{appText('सामान्य व्यवसाय',lang)}</option><option value="retail">{appText('खुद्रा व्यापार',lang)}</option><option value="wholesale">{appText('थोक व्यापार',lang)}</option><option value="service">{appText('सेवा व्यवसाय',lang)}</option><option value="hotel">{appText('होटल / रेस्टुरेन्ट',lang)}</option><option value="manufacturing">Manufacturing / उद्योग</option><option value="construction">{appText('निर्माण व्यवसाय',lang)}</option><option value="other">{appText('अन्य',lang)}</option></select></label>
            <label>{appText('PAN नम्बर',lang)}<input value={pan} onChange={e=>setPan(e.target.value)} placeholder="PAN नम्बर"/></label><label>{appText('VAT नम्बर',lang)}<input value={vat} onChange={e=>setVat(e.target.value)} placeholder="VAT नम्बर (भएमा)"/></label>
            <label>{appText('ठेगाना',lang)}<input value={address} onChange={e=>setAddress(e.target.value)} placeholder="ठेगाना"/></label><label>{appText('फोन',lang)}<input value={phone} onChange={e=>setPhone(e.target.value)} placeholder="फोन नम्बर"/></label>
            <button className="primary" disabled={busy}>{appText('व्यवसाय सुरक्षित गर्नुहोस्',lang)}</button>
          </form>:<p className="coming">{appText('व्यवसाय थप्न पहिले लगइन गर्नुहोस्।',lang)}</p>}
        </div>}
        {['accounts','contacts','items','vouchers'].includes(active)&&<Accounting active={active} businessId={current} supabase={supabase} lang={lang}/>}
        {['inventory','cashbank','vat'].includes(active)&&<OperationsModule active={active} businessId={current} supabase={supabase} lang={lang}/>}
        {active==='reports'&&<ReportsModule businessId={current} supabase={supabase} lang={lang}/>}
        {active==='settings'&&<SettingsModule businessId={current} supabase={supabase} lang={lang}/>}
        {['sales','purchase'].includes(active)&&<InvoiceModule active={active} businessId={current} supabase={supabase} lang={lang}/>} 
        {active==='users'&&<UsersModule businessId={current} supabase={supabase} lang={lang}/>}
        <div className="panel auth"><div><h3>{appText('प्रयोगकर्ता लगइन',lang)}</h3><p>{session?.user?.email??(lang==='en'?'Log in with your account.':'आफ्नो खाताबाट लगइन गर्नुहोस्।')}</p></div>{!session&&<div className="auth-actions"><form onSubmit={login}><input type="email" placeholder="Email" value={email} onChange={e=>setEmail(e.target.value)} required/><input type="password" minLength={6} placeholder={appText('Password (कम्तीमा ६ अक्षर)',lang)} value={password} onChange={e=>setPassword(e.target.value)} required/><button className="primary" disabled={busy}>{authMode==='signup'?appText('खाता खोल्नुहोस्',lang):appText('लगइन',lang)}</button></form><button className="textbtn" onClick={()=>{setAuthMode(authMode==='signup'?'login':'signup');setNotice('');}}>{authMode==='signup'?appText('पहिले नै खाता छ? लगइन',lang):appText('नयाँ प्रयोगकर्ता? खाता खोल्नुहोस्',lang)}</button></div>}{notice&&<small className="noticeText">{appText(notice,lang)}</small>}</div>
      </section>
      <footer>© {new Date().getFullYear()} Lekhapal Sewa · {lang==='en'?'General Accounting Software · Early Development Version':'सबै व्यवसायका लागि लेखा प्रणाली · प्रारम्भिक निर्माण संस्करण'}</footer>
    </main>
  </div>;
}
