import { BikramDatePicker } from '@inicrea/bikram-sambat-react';
import '@inicrea/bikram-sambat-react/styles.css';

export default function DualDateField({label,value,onChange,lang='ne',required=false}){
  return <div className="dual-date-field">
    {label&&<label className="dual-date-label">{label}{required&&<span> *</span>}</label>}
    <BikramDatePicker
      value={value||''}
      onChange={nextValue=>onChange(nextValue)}
      locale={lang==='en'?'en':'ne'}
      valueFormat="AD"
      min="1918-04-13"
      max="2044-04-12"
      required={required}
      placeholder={lang==='en'?'Select date (BS / AD)':'मिति छान्नुहोस् (वि.सं. / ई.सं.)'}
      className="lekhapal-bikram-picker"
      aria-label={label||'Date'}
    />
    <small className="dual-date-equivalent">BS १९७५ देखि २१०० सम्म · AD 1918-04-13 देखि 2044-04-12 सम्म</small>
  </div>;
}
