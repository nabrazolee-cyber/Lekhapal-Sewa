-- Keep invoice numbering focused on the business and document type.
-- Legacy office_type / branch_code columns remain for data safety, but no longer
-- affect new invoice numbers.
create or replace function private.format_invoice_number(p_business_id uuid,p_fiscal_year_id uuid,p_invoice_type text,p_number bigint)
returns text language plpgsql stable set search_path='' as $function$
declare
 v_name text;
 v_fy_name text;
 v_fy_code text;
 v_initials text;
 v_doc_code text;
 v_serial text;
begin
 select b.name into v_name from public.businesses b where b.id=p_business_id;
 if not found then raise exception 'Business not found'; end if;
 select f.name into v_fy_name from public.fiscal_years f where f.id=p_fiscal_year_id and f.business_id=p_business_id;
 if not found then raise exception 'Fiscal year does not belong to this business'; end if;
 select string_agg(left(token,1),'') into v_initials
 from regexp_split_to_table(upper(coalesce(v_name,'')),'[^[:alnum:]]+') as tokens(token)
 where token<>'';
 v_initials:=coalesce(nullif(v_initials,''),'BIZ');
 v_doc_code:=case p_invoice_type
   when 'sales' then 'SI'
   when 'purchase' then 'PI'
   when 'sales_return' then 'SR'
   when 'purchase_return' then 'PR'
 end;
 if v_doc_code is null then raise exception 'Invalid invoice type'; end if;
 v_fy_code:=trim(both '-' from regexp_replace(upper(v_fy_name),'[^A-Z0-9]+','-','g'));
 v_serial:=case when length(p_number::text)<6 then lpad(p_number::text,6,'0') else p_number::text end;
 return v_initials||'-'||v_doc_code||'-FY'||v_fy_code||'-'||v_serial;
end;
$function$;
revoke all on function private.format_invoice_number(uuid,uuid,text,bigint) from public,anon,authenticated;
grant execute on function private.format_invoice_number(uuid,uuid,text,bigint) to authenticated;
