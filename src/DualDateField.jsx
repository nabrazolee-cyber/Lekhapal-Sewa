import { adToBs, formatBs } from '@inicrea/bikram-sambat-core';

const MIN_DATE = '1918-04-13';
const MAX_DATE = '2044-04-12';

export default function DualDateField({label,value,onChange,lang='ne',required=false,disabled=false}){
  let bsLabel = '';
  if(value){try{bsLabel=formatBs(adToBs(value),'YYYY-MM-DD',{locale:lang==='en'?'en':'ne'});}catch{bsLabel='';}}
  return <div className="dual-date-field">
    {label&&<label className="dual-date-label">{label}{required&&<span> *</span>}</label>}
    <div className="dual-date-input-wrap">
      <input type="date" value={value||''} onChange={event=>onChange(event.target.value)} min={MIN_DATE} max={MAX_DATE} required={required} disabled={disabled} className="dual-date-input" aria-label={label||'Date'}/>
      <span className="dual-date-calendar-mark" aria-hidden="true">▦</span>
    </div>
    <div className="dual-date-meta" aria-live="polite">
      <span className="dual-date-bs"><b>{lang==='en'?'B.S.':'वि.सं.'}</b> {bsLabel||(lang==='en'?'Select a date to see Bikram Sambat':'मिति छान्दा वि.सं. मिति देखिन्छ')}</span>
      <span className="dual-date-ad"><b>{lang==='en'?'A.D.':'ई.सं.'}</b> {value||'—'}</span>
    </div>
    <small className="dual-date-hint">{lang==='en'?'Choose a date using the calendar. Both calendars are shown automatically.':'क्यालेन्डरबाट मिति छान्नुहोस्। वि.सं. र ई.सं. दुवै मिति स्वतः देखिन्छन्।'}</small>
  </div>;
}
