-- Sequential, business-prefixed invoice numbering.
-- Existing invoice numbers are intentionally preserved.

alter table public.businesses
  add column if not exists office_type text not null default 'head_office',
  add column if not exists branch_code text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.businesses'::regclass
      and conname='businesses_office_type_check'
  ) then
    alter table public.businesses
      add constraint businesses_office_type_check
      check (office_type in ('head_office','branch'));
  end if;
end $$;

create schema if not exists private;
create table if not exists private.invoice_number_counters (
  business_id uuid not null references public.businesses(id) on delete cascade,
  invoice_type text not null check (invoice_type in ('sales','purchase','sales_return','purchase_return')),
  last_number bigint not null default 0 check (last_number >= 0),
  updated_at timestamptz not null default now(),
  primary key (business_id, invoice_type)
);
alter table private.invoice_number_counters enable row level security;
revoke all on private.invoice_number_counters from public, anon, authenticated;
grant usage on schema private to authenticated;
grant select,insert,update on private.invoice_number_counters to authenticated;
drop policy if exists invoice_number_counters_member_select on private.invoice_number_counters;
drop policy if exists invoice_number_counters_member_insert on private.invoice_number_counters;
drop policy if exists invoice_number_counters_member_update on private.invoice_number_counters;
create policy invoice_number_counters_member_select on private.invoice_number_counters
  for select to authenticated using (public.is_business_member(business_id));
create policy invoice_number_counters_member_insert on private.invoice_number_counters
  for insert to authenticated with check (public.is_business_member(business_id));
create policy invoice_number_counters_member_update on private.invoice_number_counters
  for update to authenticated using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));

create or replace function private.format_invoice_number(p_business_id uuid,p_invoice_type text,p_number bigint)
returns text
language plpgsql
stable
set search_path=''
as $function$
declare
  v_name text;
  v_office_type text;
  v_branch_code text;
  v_initials text;
  v_office_code text;
  v_doc_code text;
  v_serial text;
begin
  select b.name,b.office_type,b.branch_code
    into v_name,v_office_type,v_branch_code
  from public.businesses b where b.id=p_business_id;
  if not found then raise exception 'Business not found'; end if;

  select string_agg(left(token,1),'')
    into v_initials
  from regexp_split_to_table(upper(coalesce(v_name,'')),'[^[:alnum:]]+') as tokens(token)
  where token<>'';
  v_initials:=coalesce(nullif(v_initials,''),'BIZ');

  if v_office_type='branch' then
    v_branch_code:=coalesce(nullif(regexp_replace(upper(coalesce(v_branch_code,'')),'[^A-Z0-9]','','g'),''),'01');
    v_office_code:='BR'||v_branch_code;
  else
    v_office_code:='HO';
  end if;

  v_doc_code:=case p_invoice_type
    when 'sales' then 'SI'
    when 'purchase' then 'PI'
    when 'sales_return' then 'SR'
    when 'purchase_return' then 'PR'
  end;
  if v_doc_code is null then raise exception 'Invalid invoice type'; end if;
  v_serial:=case when length(p_number::text)<6 then lpad(p_number::text,6,'0') else p_number::text end;
  return v_initials||'-'||v_office_code||'-'||v_doc_code||'-'||v_serial;
end;
$function$;
revoke all on function private.format_invoice_number(uuid,text,bigint) from public,anon,authenticated;
grant execute on function private.format_invoice_number(uuid,text,bigint) to authenticated;

create or replace function public.reserve_invoice_number(p_business_id uuid,p_invoice_type text)
returns text
language plpgsql
security invoker
set search_path=''
as $function$
declare v_next bigint;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not public.is_business_member(p_business_id) then raise exception 'You are not a member of this business'; end if;
  if p_invoice_type not in ('sales','purchase','sales_return','purchase_return') then raise exception 'Invalid invoice type'; end if;
  insert into private.invoice_number_counters(business_id,invoice_type,last_number)
  values(p_business_id,p_invoice_type,1)
  on conflict(business_id,invoice_type)
  do update set last_number=private.invoice_number_counters.last_number+1,updated_at=now()
  returning last_number into v_next;
  return private.format_invoice_number(p_business_id,p_invoice_type,v_next);
end;
$function$;
revoke all on function public.reserve_invoice_number(uuid,text) from public,anon;
grant execute on function public.reserve_invoice_number(uuid,text) to authenticated;

create or replace function public.preview_invoice_number(p_business_id uuid,p_invoice_type text)
returns text
language plpgsql
security invoker
set search_path=''
as $function$
declare v_next bigint;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not public.is_business_member(p_business_id) then raise exception 'You are not a member of this business'; end if;
  if p_invoice_type not in ('sales','purchase','sales_return','purchase_return') then raise exception 'Invalid invoice type'; end if;
  select coalesce(c.last_number,0)+1 into v_next
  from (select 1) seed
  left join private.invoice_number_counters c
    on c.business_id=p_business_id and c.invoice_type=p_invoice_type;
  return private.format_invoice_number(p_business_id,p_invoice_type,v_next);
end;
$function$;
revoke all on function public.preview_invoice_number(uuid,text) from public,anon;
grant execute on function public.preview_invoice_number(uuid,text) to authenticated;

create or replace function public.create_invoice_draft(
  p_business_id uuid,p_fiscal_year_id uuid,p_invoice_type text,p_invoice_number text,
  p_invoice_date date,p_contact_id uuid,p_narration text,p_lines jsonb
)
returns uuid
language plpgsql
set search_path=''
as $function$
declare
  v_invoice_id uuid;
  v_invoice_number text;
  v_line jsonb;
  v_item_id uuid;
  v_description text;
  v_unit text;
  v_quantity numeric(20,4);
  v_rate numeric(20,4);
  v_discount numeric(20,2);
  v_vat_rate numeric(7,4);
  v_gross numeric(20,2);
  v_taxable numeric(20,2);
  v_vat numeric(20,2);
  v_total numeric(20,2);
  v_subtotal numeric(20,2):=0;
  v_discount_total numeric(20,2):=0;
  v_taxable_total numeric(20,2):=0;
  v_vat_total numeric(20,2):=0;
  v_grand_total numeric(20,2):=0;
  v_order integer:=0;
  v_start date;
  v_end date;
begin
  if not public.is_business_member(p_business_id) then raise exception 'You are not a member of this business'; end if;
  if p_invoice_type not in ('sales','purchase','sales_return','purchase_return') then raise exception 'Invalid invoice type'; end if;
  if coalesce(trim(p_invoice_number),'')='' then
    v_invoice_number:=public.reserve_invoice_number(p_business_id,p_invoice_type);
  else
    v_invoice_number:=trim(p_invoice_number);
  end if;
  if jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)=0 then raise exception 'At least one invoice line is required'; end if;
  select start_date,end_date into v_start,v_end
  from public.fiscal_years where id=p_fiscal_year_id and business_id=p_business_id;
  if not found then raise exception 'Fiscal year does not belong to this business'; end if;
  if p_invoice_date<v_start or p_invoice_date>v_end then raise exception 'Invoice date must be inside the selected fiscal year'; end if;
  if p_contact_id is not null and not exists(
    select 1 from public.contacts where id=p_contact_id and business_id=p_business_id
  ) then raise exception 'Contact does not belong to this business'; end if;

  insert into public.invoices(
    business_id,fiscal_year_id,invoice_type,invoice_number,invoice_date,contact_id,narration,created_by
  ) values(
    p_business_id,p_fiscal_year_id,p_invoice_type,v_invoice_number,p_invoice_date,p_contact_id,
    nullif(trim(p_narration),''),(select auth.uid())
  ) returning id into v_invoice_id;

  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_order:=v_order+1;
    v_item_id:=nullif(v_line->>'item_id','')::uuid;
    v_quantity:=coalesce(nullif(v_line->>'quantity','')::numeric,0);
    v_rate:=coalesce(nullif(v_line->>'rate','')::numeric,0);
    v_discount:=coalesce(nullif(v_line->>'discount_amount','')::numeric,0);
    v_vat_rate:=coalesce(nullif(v_line->>'vat_rate','')::numeric,0);
    if v_quantity<=0 or v_rate<0 or v_discount<0 or v_vat_rate<0 or v_vat_rate>100 then
      raise exception 'Invalid quantity, rate, discount or VAT rate';
    end if;
    if v_item_id is not null then
      select name,unit into v_description,v_unit
      from public.items where id=v_item_id and business_id=p_business_id;
      if not found then raise exception 'Item does not belong to this business'; end if;
      v_description:=coalesce(nullif(v_line->>'description',''),v_description);
    else
      v_description:=nullif(trim(v_line->>'description'),'');
      v_unit:=coalesce(nullif(trim(v_line->>'unit'),''),'pcs');
      if v_description is null then raise exception 'Description is required for a manual invoice line'; end if;
    end if;
    v_gross:=round(v_quantity*v_rate,2);
    if v_discount>v_gross then raise exception 'Line discount cannot exceed line amount'; end if;
    v_taxable:=round(v_gross-v_discount,2);
    v_vat:=round(v_taxable*v_vat_rate/100,2);
    v_total:=v_taxable+v_vat;
    insert into public.invoice_lines(
      invoice_id,business_id,item_id,description,quantity,unit,rate,discount_amount,
      vat_rate,taxable_amount,vat_amount,line_total,line_order
    ) values(
      v_invoice_id,p_business_id,v_item_id,v_description,v_quantity,v_unit,v_rate,v_discount,
      v_vat_rate,v_taxable,v_vat,v_total,v_order
    );
    v_subtotal:=v_subtotal+v_gross;
    v_discount_total:=v_discount_total+v_discount;
    v_taxable_total:=v_taxable_total+v_taxable;
    v_vat_total:=v_vat_total+v_vat;
    v_grand_total:=v_grand_total+v_total;
  end loop;

  update public.invoices set
    subtotal=v_subtotal,discount_total=v_discount_total,taxable_amount=v_taxable_total,
    vat_amount=v_vat_total,grand_total=v_grand_total
  where id=v_invoice_id and business_id=p_business_id;
  return v_invoice_id;
end;
$function$;
