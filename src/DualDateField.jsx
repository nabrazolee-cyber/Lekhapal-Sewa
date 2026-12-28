import { useState } from 'react';
import { DayPicker } from 'nepali-day-picker/react';
import { adToBs } from 'nepali-day-picker';
import 'react-day-picker/style.css';

const toDate = value => value ? new Date(value+'T12:00:00') : undefined;
const toIso = date => [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');

export default function DualDateField({label,value,onChange,lang='ne',required=false}){
  const [open,setOpen]=useState(false);
  const [variant,setVariant]=useState('bs-ad');
  const selected=toDate(value);
  const text=lang==='en'?'Open calendar':'क्यालेन्डर खोल्नुहोस्';
  return <div className="dual-date-field">
    {label&&<label className="dual-date-label">{label}{required&&<span> *</span>}</label>}
    <div className="dual-date-controls">
      <input type="date" value={value||''} required={required} onChange={e=>onChange(e.target.value)}/>
      <button type="button" className="lightbtn" onClick={()=>setOpen(v=>!v)} aria-expanded={open}>{text}</button>
    </div>
    {selected&&<small className="dual-date-equivalent"><span>AD: {value}</span><span>BS: {(()=>{try{const bs=adToBs(selected);return [bs.year,String(bs.month).padStart(2,'0'),String(bs.day).padStart(2,'0')].join('-')}catch{return '—'}})()}</span></small>}
    {open&&<div className="dual-date-popover">
      <div className="dual-date-toolbar">
        <b>{lang==='en'?'Calendar':'पात्रो'}</b>
        <select aria-label="Calendar system" value={variant} onChange={e=>setVariant(e.target.value)}>
          <option value="bs-ad">BS + AD</option><option value="bs">BS</option><option value="ad-bs">AD + BS</option><option value="ad">AD</option>
        </select>
        <button type="button" className="textbtn" onClick={()=>setOpen(false)}>{lang==='en'?'Close':'बन्द'}</button>
      </div>
      <DayPicker mode="single" selected={selected} onSelect={date=>{if(date){onChange(toIso(date));setOpen(false);}}} variant={variant} lang={lang}/>
    </div>}
  </div>;
}
