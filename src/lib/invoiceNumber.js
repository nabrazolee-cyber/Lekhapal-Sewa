export function businessInitials(name){
  const words=String(name??'').normalize('NFKC').match(/[\\p{L}\\p{N}]+/gu)||[];
  return words.map(word=>Array.from(word)[0]).join('').toLocaleUpperCase('en-US')||'BIZ';
}

export function incrementInvoiceNumber(value){
  const match=String(value??'').match(/^(.*-)(\\d+)$/);
  if(!match)return String(value??'');
  const next=(BigInt(match[2])+1n).toString().padStart(match[2].length,'0');
  return match[1]+next;
}
