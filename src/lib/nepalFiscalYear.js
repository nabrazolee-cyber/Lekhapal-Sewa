import { bsToAd, getFiscalYear, getFiscalPeriodRange } from 'nepali-day-picker';

const iso = date => [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');

export function currentNepalFiscalYear(referenceDate=new Date()){
  const year=getFiscalYear(referenceDate);
  const start=bsToAd(year,4,1);
  let endDate=null;
  try{endDate=getFiscalPeriodRange(year).end;}catch{/* Future BS year data may not yet be officially published. */}
  return {
    year,
    name:year+'/'+String((year+1)%100).padStart(2,'0'),
    start_date:iso(start),
    end_date:endDate?iso(endDate):''
  };
}
