export async function fetchAllRows(query,pageSize=1000){
  const rows=[];
  for(let offset=0;;offset+=pageSize){
    const {data,error}=await query.range(offset,offset+pageSize-1);
    if(error)return {data:null,error};
    const page=data||[];
    rows.push(...page);
    if(page.length<pageSize)return {data:rows,error:null};
  }
}
