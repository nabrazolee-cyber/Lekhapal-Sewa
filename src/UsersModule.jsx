import {useCallback,useEffect,useState} from 'react';
const tx=(ne,en,lang)=>lang==='en'?en:ne;
const roles=[
 {value:'admin',ne:'Admin',en:'Admin',descNe:'प्रयोगकर्ता तथा व्यवसाय व्यवस्थापनसहित पूर्ण पहुँच',descEn:'Full access including member and business administration'},
 {value:'accountant',ne:'Accountant',en:'Accountant',descNe:'खाता, बिल, भौचर र वित्तीय कारोबार व्यवस्थापन',descEn:'Manage accounts, invoices, vouchers and financial transactions'},
 {value:'staff',ne:'Staff',en:'Staff',descNe:'ग्राहक, सामान र बिल ड्राफ्ट प्रविष्टि',descEn:'Enter contacts, items and invoice drafts'},
 {value:'viewer',ne:'Viewer',en:'Viewer',descNe:'रेकर्ड हेर्न मात्र पाउने',descEn:'Read-only access'}
];
export default function UsersModule({businessId,supabase,lang='ne'}){
 const [members,setMembers]=useState([]),[ownerId,setOwnerId]=useState('');
 const [email,setEmail]=useState(''),[role,setRole]=useState('staff');
 const [loading,setLoading]=useState(false),[saving,setSaving]=useState(false);
 const [error,setError]=useState(''),[message,setMessage]=useState('');
 const load=useCallback(async()=>{
  if(!businessId||!supabase){setMembers([]);return;}
  setLoading(true);setError('');
  const {data,error}=await supabase.functions.invoke('business-members',{body:{action:'list',business_id:businessId}});
  if(error)setError(error.message);
  else if(data?.error)setError(data.error);
  else{setMembers(data.members||[]);setOwnerId(data.owner_id||'');}
  setLoading(false);
 },[businessId,supabase]);
 useEffect(()=>{load();},[load]);
 async function invite(e){
  e.preventDefault();setSaving(true);setError('');setMessage('');
  const {data,error}=await supabase.functions.invoke('invite-business-member',{body:{business_id:businessId,email:email.trim(),role}});
  if(error)setError(error.message);
  else if(data?.error)setError(data.error);
  else{setEmail('');setMessage(data.invited?tx('निमन्त्रणा इमेल पठाइयो। सदस्यले इमेलबाट खाता सक्रिय गरेपछि लगइन गर्न सक्छ।','Invitation email sent. The member can sign in after accepting it.',lang):tx('पहिलेको प्रयोगकर्ता व्यवसायमा थपियो।','Existing user added to the business.',lang));await load();}
  setSaving(false);
 }
 async function update(memberId,nextRole){
  setSaving(true);setError('');setMessage('');
  const {data,error}=await supabase.functions.invoke('business-members',{body:{action:'update',business_id:businessId,member_id:memberId,role:nextRole}});
  if(error)setError(error.message);else if(data?.error)setError(data.error);else{setMessage(tx('भूमिका परिवर्तन भयो।','Role updated.',lang));await load();}
  setSaving(false);
 }
 async function remove(member){
  if(!window.confirm(tx('यस सदस्यको पहुँच हटाउने हो?','Remove this member\'s access?',lang)))return;
  setSaving(true);setError('');setMessage('');
  const {data,error}=await supabase.functions.invoke('business-members',{body:{action:'remove',business_id:businessId,member_id:member.id}});
  if(error)setError(error.message);else if(data?.error)setError(data.error);else{setMessage(tx('सदस्यको पहुँच हटाइयो।','Member access removed.',lang));await load();}
  setSaving(false);
 }
 if(!businessId)return <div className="panel module"><h2>{tx('पहिले व्यवसाय छान्नुहोस्','Select a business first',lang)}</h2></div>;
 return <div className="panel module accounting-module">
  <span className="kicker">TEAM & ACCESS</span><h2>{tx('प्रयोगकर्ता तथा भूमिका','Users & Roles',lang)}</h2>
  <p>{tx('प्रत्येक व्यवसायको प्रयोगकर्ता पहुँच छुट्टाछुट्टै व्यवस्थापन गर्नुहोस्।','Manage access separately for each business.',lang)}</p>
  {error&&<div className="account-error">{error}</div>}{message&&<div className="account-success">{message}</div>}
  <div className="coming"><b>{tx('भूमिका विवरण','Role permissions',lang)}</b>{roles.map(r=><p key={r.value}><b>{r.ne}</b> — {tx(r.descNe,r.descEn,lang)}</p>)}</div>
  <form className="account-form" onSubmit={invite}>
   <h3>{tx('नयाँ सदस्य निमन्त्रणा','Invite a Member',lang)}</h3>
   <label>Email<input type="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="name@example.com"/></label>
   <label>{tx('भूमिका','Role',lang)}<select value={role} onChange={e=>setRole(e.target.value)}>{roles.map(r=><option key={r.value} value={r.value}>{r.ne}</option>)}</select></label>
   <button className="primary" disabled={saving||!email.trim()}>{tx('निमन्त्रणा पठाउनुहोस्','Send Invitation',lang)}</button>
  </form>
  <div className="invoice-list"><h3>{tx('व्यवसायका सदस्यहरू','Business Members',lang)}</h3>
   {loading?<p>{tx('लोड हुँदैछ…','Loading…',lang)}</p>:<div className="table-wrap"><table><thead><tr><th>Email / User ID</th><th>{tx('भूमिका','Role',lang)}</th><th>{tx('थपिएको मिति','Added',lang)}</th><th>{tx('कार्य','Actions',lang)}</th></tr></thead><tbody>
    <tr><td>{tx('व्यवसाय मालिक','Business Owner',lang)}<small>{ownerId}</small></td><td><b>Owner</b></td><td>—</td><td>—</td></tr>
    {members.map(m=><tr key={m.id}><td>{m.email||m.user_id}<small>{m.user_id}</small></td><td><select disabled={saving} value={m.role} onChange={e=>update(m.id,e.target.value)}>{roles.map(r=><option key={r.value} value={r.value}>{r.ne}</option>)}</select></td><td>{new Date(m.created_at).toLocaleDateString(lang==='en'?'en-US':'ne-NP')}</td><td><button type="button" className="textbtn" disabled={saving} onClick={()=>remove(m)}>{tx('पहुँच हटाउनुहोस्','Remove Access',lang)}</button></td></tr>)}
    {!members.length&&<tr><td colSpan="4">{tx('अहिलेसम्म सदस्य थपिएको छैन।','No members have been added yet.',lang)}</td></tr>}
   </tbody></table></div>}
  </div>
  <p className="module-note">{tx('निमन्त्रणा पठाउन इमेल सेवा र Supabase Auth प्रयोग हुन्छ। हालको मालिकको पहुँच हटाउन वा भूमिका परिवर्तन गर्न मिल्दैन।','Invitations use Supabase Auth email. The business owner cannot be removed or downgraded.',lang)}</p>
 </div>;
}