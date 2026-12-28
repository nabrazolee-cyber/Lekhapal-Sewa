import { adToBs, getNepaliFiscalYear } from '@inicrea/bikram-sambat-core';

export function nepalTodayIso(referenceDate=new Date()){
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kathmandu',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(referenceDate);
  const values=Object.fromEntries(parts.map(part=>[part.type,part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function currentNepalFiscalYear(referenceDate=new Date()){
  const bsDate=adToBs(nepalTodayIso(referenceDate));
  const fiscal=getNepaliFiscalYear(bsDate);
  return {
    year:fiscal.bsYear,
    name:fiscal.label,
    start_date:fiscal.startAd,
    end_date:fiscal.endAd
  };
}

export function validateNepalFiscalYear(name,startDate,endDate){
  try{
    const startBs=adToBs(startDate);
    const fiscal=getNepaliFiscalYear(startBs);
    if(startBs.month!==4||startBs.day!==1){
      return 'start';
    }
    if(startDate!==fiscal.startAd||endDate!==fiscal.endAd){
      return 'range';
    }
    if(String(name||'').trim()!==fiscal.label){
      return 'name';
    }
    return null;
  }catch{
    return 'range';
  }
}
