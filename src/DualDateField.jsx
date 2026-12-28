import { adToBs, formatBs } from '@inicrea/bikram-sambat-core';

const MIN_DATE = '1918-04-13';
const MAX_DATE = '2044-04-12';

export default function DualDateField({label,value,onChange,lang='ne',required=false,disabled=false,min=MIN_DATE,max=MAX_DATE}){
  let bsLabel = '';
  if(value){try{bsLabel=formatBs(adToBs(value),'YYYY-MM-DD',{locale:lang==='en'?'en':'ne'});}catch{bsLabel='';}}
  return <div className="dual-date-field compact">
    {label&&<label className="dual-date-label">{label}{required&&<span> *</span>}</label>}
    <input type="date" value={value||''} onChange={event=>onChange(event.target.value)} min={min} max={max} required={required} disabled={disabled} className="dual-date-input" aria-label={label||'Date'}/>
    {value&&<small className="dual-date-bs-line">{lang==='en'?'B.S.':'वि.सं.'} {bsLabel}</small>}
  </div>;
}
