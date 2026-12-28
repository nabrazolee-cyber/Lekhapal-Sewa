import { adToBs, getNepaliFiscalYear } from '@inicrea/bikram-sambat-core';

export function currentNepalFiscalYear(referenceDate=new Date()){
  const bsDate=adToBs(referenceDate);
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
