-- Fiscal-year scoped invoice numbering. Existing invoices are preserved.
-- New numbers contain an FY segment so serials can restart every Shrawan 1.
alter table private.invoice_number_counters add column if not exists fiscal_year_id uuid;
update private.invoice_number_counters c
set fiscal_year_id=(select f.id from public.fiscal_years f where f.business_id=c.business_id
 order by (current_date between f.start_date and f.end_date) desc,f.start_date desc limit 1)
where c.fiscal_year_id is null;
delete from private.invoice_number_counters where fiscal_year_id is null;
alter table private.invoice_number_counters alter column fiscal_year_id set not null;
alter table private.invoice_number_counters drop constraint if exists invoice_number_counters_pkey;
alter table private.invoice_number_counters add constraint invoice_number_counters_pkey primary key(business_id,fiscal_year_id,invoice_type);
alter table private.invoice_number_counters add constraint invoice_number_counters_fiscal_year_fk foreign key(fiscal_year_id) references public.fiscal_years(id) on delete cascade;

create or replace function private.format_invoice_number(p_business_id uuid,p_fiscal_year_id uuid,p_invoice_type text,p_number bigint)
returns text language plpgsql stable set search_path='' as $function$
declare v_name text; v_office_type text; v_branch_code text; v_fy_name text; v_fy_code text; v_initials text; v_office_code text; v_doc_code text; v_serial text;
begin
 select b.name,b.office_type,b.branch_code into v_name,v_office_type,v_branch_code from public.businesses b where b.id=p_business_id;
 if not found then raise exception 'Business not found'; end if;
 select f.name into v_fy_name from public.fiscal_years f where f.id=p_fiscal_year_id and f.business_id=p_business_id;
 if not found then raise exception 'Fiscal year does not belong to this business'; end if;
 select string_agg(left(token,1),'') into v_initials from regexp_split_to_table(upper(coalesce(v_name,'')),'[^[:alnum:]]+') as tokens(token) where token<>'';
 v_initials:=coalesce(nullif(v_initials,''),'BIZ');
 if v_office_type='branch' then v_branch_code:=coalesce(nullif(regexp_replace(upper(coalesce(v_branch_code,'')),'[^A-Z0-9]','','g'),''),'01'); v_office_code:='BR'||v_branch_code;
 else v_office_code:='HO'; end if;
 v_doc_code:=case p_invoice_type when 'sales' then 'SI' when 'purchase' then 'PI' when 'sales_return' then 'SR' when 'purchase_return' then 'PR' end;
 if v_doc_code is null then raise exception 'Invalid invoice type'; end if;
 v_fy_code:=trim(both '-' from regexp_replace(upper(v_fy_name),'[^A-Z0-9]+','-','g'));
 v_serial:=case when length(p_number::text)<6 then lpad(p_number::text,6,'0') else p_number::text end;
 return v_initials||'-'||v_office_code||'-'||v_doc_code||'-FY'||v_fy_code||'-'||v_serial;
end;
$function$;
revoke all on function private.format_invoice_number(uuid,uuid,text,bigint) from public,anon,authenticated;
grant execute on function private.format_invoice_number(uuid,uuid,text,bigint) to authenticated;

create or replace function public.reserve_invoice_number(p_business_id uuid,p_fiscal_year_id uuid,p_invoice_type text)
returns text language plpgsql security invoker set search_path='' as $function$
declare v_next bigint;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 if not public.is_business_member(p_business_id) then raise exception 'You are not a member of this business'; end if;
 if not exists(select 1 from public.fiscal_years f where f.id=p_fiscal_year_id and f.business_id=p_business_id) then raise exception 'Fiscal year does not belong to this business'; end if;
 if p_invoice_type not in ('sales','purchase','sales_return','purchase_return') then raise exception 'Invalid invoice type'; end if;
 insert into private.invoice_number_counters(business_id,fiscal_year_id,invoice_type,last_number) values(p_business_id,p_fiscal_year_id,p_invoice_type,1)
 on conflict(business_id,fiscal_year_id,invoice_type) do update set last_number=private.invoice_number_counters.last_number+1,updated_at=now()
 returning last_number into v_next;
 return private.format_invoice_number(p_business_id,p_fiscal_year_id,p_invoice_type,v_next);
end;
$function$;
revoke all on function public.reserve_invoice_number(uuid,uuid,text) from public,anon;
grant execute on function public.reserve_invoice_number(uuid,uuid,text) to authenticated;

create or replace function public.preview_invoice_number(p_business_id uuid,p_fiscal_year_id uuid,p_invoice_type text)
returns text language plpgsql security invoker set search_path='' as $function$
declare v_next bigint;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 if not public.is_business_member(p_business_id) then raise exception 'You are not a member of this business'; end if;
 if not exists(select 1 from public.fiscal_years f where f.id=p_fiscal_year_id and f.business_id=p_business_id) then raise exception 'Fiscal year does not belong to this business'; end if;
 if p_invoice_type not in ('sales','purchase','sales_return','purchase_return') then raise exception 'Invalid invoice type'; end if;
 select coalesce(c.last_number,0)+1 into v_next from (select 1) seed left join private.invoice_number_counters c
 on c.business_id=p_business_id and c.fiscal_year_id=p_fiscal_year_id and c.invoice_type=p_invoice_type;
 return private.format_invoice_number(p_business_id,p_fiscal_year_id,p_invoice_type,v_next);
end;
$function$;
revoke all on function public.preview_invoice_number(uuid,uuid,text) from public,anon;
grant execute on function public.preview_invoice_number(uuid,uuid,text) to authenticated;

do $migration$
declare v_def text;
begin
 v_def:=pg_get_functiondef('public.create_invoice_draft(uuid,uuid,text,text,date,uuid,text,jsonb)'::regprocedure);
 v_def:=replace(v_def,'public.reserve_invoice_number(p_business_id,p_invoice_type)','public.reserve_invoice_number(p_business_id,p_fiscal_year_id,p_invoice_type)');
 if position('public.reserve_invoice_number(p_business_id,p_fiscal_year_id,p_invoice_type)' in v_def)=0 then raise exception 'Could not safely patch create_invoice_draft allocator'; end if;
 execute v_def;
 v_def:=pg_get_functiondef('public.create_invoice_return_draft(uuid,uuid,text,text,date,uuid,text,jsonb,uuid)'::regprocedure);
 v_def:=replace(v_def,'public.reserve_invoice_number(p_business_id,p_invoice_type)','public.reserve_invoice_number(p_business_id,p_fiscal_year_id,p_invoice_type)');
 if position('public.reserve_invoice_number(p_business_id,p_fiscal_year_id,p_invoice_type)' in v_def)=0 then raise exception 'Could not safely patch create_invoice_return_draft allocator'; end if;
 execute v_def;
end;
$migration$;

-- Compatibility wrappers for clients still calling the two-argument RPCs.
create or replace function public.reserve_invoice_number(p_business_id uuid,p_invoice_type text)
returns text language plpgsql security invoker set search_path='' as $function$
declare v_fy uuid;
begin
 select f.id into v_fy from public.fiscal_years f where f.business_id=p_business_id
 order by (current_date between f.start_date and f.end_date) desc,f.start_date desc limit 1;
 if v_fy is null then raise exception 'No fiscal year is configured for this business'; end if;
 return public.reserve_invoice_number(p_business_id,v_fy,p_invoice_type);
end;
$function$;
revoke all on function public.reserve_invoice_number(uuid,text) from public,anon;
grant execute on function public.reserve_invoice_number(uuid,text) to authenticated;

create or replace function public.preview_invoice_number(p_business_id uuid,p_invoice_type text)
returns text language plpgsql security invoker set search_path='' as $function$
declare v_fy uuid;
begin
 select f.id into v_fy from public.fiscal_years f where f.business_id=p_business_id
 order by (current_date between f.start_date and f.end_date) desc,f.start_date desc limit 1;
 if v_fy is null then raise exception 'No fiscal year is configured for this business'; end if;
 return public.preview_invoice_number(p_business_id,v_fy,p_invoice_type);
end;
$function$;
revoke all on function public.preview_invoice_number(uuid,text) from public,anon;
grant execute on function public.preview_invoice_number(uuid,text) to authenticated;
