import assert from 'node:assert/strict';
import {
  adToBs,
  bsToAdIso,
  daysInBsMonth,
  getNepaliFiscalYear,
  isValidBsDate
} from '@inicrea/bikram-sambat-core';
import { currentNepalFiscalYear, nepalTodayIso } from '../src/lib/nepalFiscalYear.js';

let checkedDays=0;
for(let year=1975;year<=2100;year++){
  for(let month=1;month<=12;month++){
    const days=daysInBsMonth(year,month);
    assert.ok(days>=29&&days<=32,`Invalid month length: ${year}-${month} = ${days}`);
    for(let day=1;day<=days;day++){
      const bs={year,month,day};
      assert.ok(isValidBsDate(bs),`Invalid BS date: ${year}-${month}-${day}`);
      const ad=bsToAdIso(bs);
      assert.deepEqual(adToBs(ad),bs,`BS/AD round trip failed: ${year}-${month}-${day}`);
      checkedDays++;
    }
  }
}

assert.equal(checkedDays,46022);
assert.equal(bsToAdIso({year:2083,month:4,day:1}),'2026-07-17');
assert.deepEqual(adToBs('2026-07-17'),{year:2083,month:4,day:1});
assert.equal(bsToAdIso({year:2100,month:12,day:30}),'2044-04-12');
assert.deepEqual(adToBs('2044-04-12'),{year:2100,month:12,day:30});

const fiscal=getNepaliFiscalYear({year:2083,month:9,day:13});
assert.deepEqual(
  {label:fiscal.label,start:fiscal.startAd,end:fiscal.endAd},
  {label:'2083/84',start:'2026-07-17',end:'2027-07-16'}
);
assert.deepEqual(
  currentNepalFiscalYear(new Date('2026-12-28T12:00:00+05:45')),
  {year:2083,name:'2083/84',start_date:'2026-07-17',end_date:'2027-07-16'}
);
assert.equal(nepalTodayIso(new Date('2026-07-16T18:30:00Z')),'2026-07-17');

console.log(`Calendar verification passed: ${checkedDays.toLocaleString()} BS dates, BS 1975–2100, AD 1918–2044, Nepal FY boundaries and Nepal timezone.`);
