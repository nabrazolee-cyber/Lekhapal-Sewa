create table if not exists public.sales_documents (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  fiscal_year_id uuid not null references public.fiscal_years(id),
  document_type text not null check (document_type in ('quotation','sales_order','delivery_challan')),
  document_number text not null,
  document_date date not null,
  valid_until date,
  contact_id uuid references public.contacts(id),
  status text not null default 'draft' check (status in ('draft','approved','converted','delivered','cancelled')),
  narration text,
  source_document_id uuid references public.sales_documents(id),
  invoice_id uuid references public.invoices(id),
  subtotal numeric(20,2) not null default 0,
  discount_total numeric(20,2) not null default 0,
  taxable_amount numeric(20,2) not null default 0,
  vat_amount numeric(20,2) not null default 0,
  grand_total numeric(20,2) not null default 0,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(business_id,fiscal_year_id,document_type,document_number)
);
create table if not exists public.sales_document_lines (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.sales_documents(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  item_id uuid references public.items(id),
  description text not null,
  quantity numeric(20,4) not null check(quantity>0),
  unit text not null default 'pcs',
  rate numeric(20,4) not null check(rate>=0),
  discount_amount numeric(20,2) not null default 0 check(discount_amount>=0),
  vat_rate numeric(7,4) not null default 0 check(vat_rate between 0 and 100),
  taxable_amount numeric(20,2) not null,
  vat_amount numeric(20,2) not null,
  line_total numeric(20,2) not null,
  line_order integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists sales_documents_business_date_idx on public.sales_documents(business_id,document_date desc);
create index if not exists sales_documents_source_idx on public.sales_documents(source_document_id);
create index if not exists sales_document_lines_document_idx on public.sales_document_lines(document_id,line_order);
alter table public.sales_documents enable row level security;
alter table public.sales_document_lines enable row level security;
drop policy if exists sales_documents_select on public.sales_documents;
create policy sales_documents_select on public.sales_documents for select to authenticated
 using (private.has_business_role(business_id,array['owner','admin','accountant','staff','viewer']));
drop policy if exists sales_documents_insert on public.sales_documents;
create policy sales_documents_insert on public.sales_documents for insert to authenticated
 with check (private.has_business_role(business_id,array['owner','admin','accountant','staff']) and created_by=auth.uid());
drop policy if exists sales_documents_update on public.sales_documents;
create policy sales_documents_update on public.sales_documents for update to authenticated
 using (private.has_business_role(business_id,array['owner','admin','accountant']))
 with check (private.has_business_role(business_id,array['owner','admin','accountant']));
drop policy if exists sales_document_lines_select on public.sales_document_lines;
create policy sales_document_lines_select on public.sales_document_lines for select to authenticated
 using (private.has_business_role(business_id,array['owner','admin','accountant','staff','viewer']));
drop policy if exists sales_document_lines_insert on public.sales_document_lines;
create policy sales_document_lines_insert on public.sales_document_lines for insert to authenticated
 with check (private.has_business_role(business_id,array['owner','admin','accountant','staff']));
drop policy if exists sales_document_lines_update on public.sales_document_lines;
create policy sales_document_lines_update on public.sales_document_lines for update to authenticated
 using (private.has_business_role(business_id,array['owner','admin','accountant']))
 with check (private.has_business_role(business_id,array['owner','admin','accountant']));

create or replace function public.create_sales_document(
 p_business_id uuid,p_fiscal_year_id uuid,p_document_type text,p_document_date date,
 p_valid_until date,p_contact_id uuid,p_narration text,p_lines jsonb
) returns uuid language plpgsql security invoker set search_path=''
as $function$
declare
 v_id uuid; v_no bigint; v_number text; v_start date; v_end date;
 v_line jsonb; v_item uuid; v_desc text; v_unit text; v_qty numeric(20,4);
 v_rate numeric(20,4); v_disc numeric(20,2); v_vat_rate numeric(7,4);
 v_gross numeric(20,2); v_taxable numeric(20,2); v_vat numeric(20,2); v_total numeric(20,2);
 v_sub numeric(20,2):=0; v_discount numeric(20,2):=0; v_tax numeric(20,2):=0; v_vat_total numeric(20,2):=0; v_grand numeric(20,2):=0; v_order int:=0;
begin
 if auth.uid() is null or not public.is_business_member(p_business_id) then raise exception 'Business access denied'; end if;
 if p_document_type not in ('quotation','sales_order','delivery_challan') then raise exception 'Invalid sales document type'; end if;
 select start_date,end_date into v_start,v_end from public.fiscal_years where id=p_fiscal_year_id and business_id=p_business_id;
 if not found or p_document_date<v_start or p_document_date>v_end then raise exception 'Document date must be inside the selected fiscal year'; end if;
 if p_valid_until is not null and p_valid_until<p_document_date then raise exception 'Valid until date cannot be before document date'; end if;
 if p_contact_id is not null and not exists(select 1 from public.contacts where id=p_contact_id and business_id=p_business_id and contact_type in ('customer','both')) then raise exception 'Invalid customer'; end if;
 if jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)=0 then raise exception 'At least one line is required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_business_id::text||p_fiscal_year_id::text||p_document_type,0));
 select coalesce(max((regexp_match(document_number,'([0-9]+)$'))[1]::bigint),0)+1 into v_no from public.sales_documents
 where business_id=p_business_id and fiscal_year_id=p_fiscal_year_id and document_type=p_document_type;
 v_number:=case p_document_type when 'quotation' then 'QTN' when 'sales_order' then 'SO' else 'DC' end
 ||'-FY'||regexp_replace((select name from public.fiscal_years where id=p_fiscal_year_id),'[^A-Za-z0-9]+','-','g')
 ||'-'||lpad(v_no::text,6,'0');
 insert into public.sales_documents(business_id,fiscal_year_id,document_type,document_number,document_date,valid_until,contact_id,narration,created_by)
 values(p_business_id,p_fiscal_year_id,p_document_type,p_document_date,p_valid_until,p_contact_id,nullif(btrim(p_narration),''),auth.uid())
 returning id into v_id;
 for v_line in select value from jsonb_array_elements(p_lines) loop
   v_order:=v_order+1; v_item:=nullif(v_line->>'item_id','')::uuid;
   v_qty:=coalesce(nullif(v_line->>'quantity','')::numeric,0);
   v_rate:=coalesce(nullif(v_line->>'rate','')::numeric,0);
   v_disc:=coalesce(nullif(v_line->>'discount_amount','')::numeric,0);
   v_vat_rate:=coalesce(nullif(v_line->>'vat_rate','')::numeric,0);
   if v_qty<=0 or v_rate<0 or v_disc<0 or v_vat_rate<0 or v_vat_rate>100 then raise exception 'Invalid line quantity, rate, discount or VAT'; end if;
   if v_item is not null then
     select name,unit into v_desc,v_unit from public.items where id=v_item and business_id=p_business_id;
     if not found then raise exception 'Item does not belong to this business'; end if;
     v_desc:=coalesce(nullif(v_line->>'description',''),v_desc);
   else
     v_desc:=nullif(btrim(v_line->>'description'),''); v_unit:=coalesce(nullif(v_line->>'unit',''),'pcs');
     if v_desc is null then raise exception 'Line description is required'; end if;
   end if;
   v_gross:=round(v_qty*v_rate,2);
   if v_disc>v_gross then raise exception 'Discount exceeds line amount'; end if;
   v_taxable:=v_gross-v_disc; v_vat:=round(v_taxable*v_vat_rate/100,2); v_total:=v_taxable+v_vat;
   insert into public.sales_document_lines(document_id,business_id,item_id,description,quantity,unit,rate,discount_amount,vat_rate,taxable_amount,vat_amount,line_total,line_order)
   values(v_id,p_business_id,v_item,v_desc,v_qty,v_unit,v_rate,v_disc,v_vat_rate,v_taxable,v_vat,v_total,v_order);
   v_sub:=v_sub+v_gross; v_discount:=v_discount+v_disc; v_tax:=v_taxable+v_tax; v_vat_total:=v_vat_total+v_vat; v_grand:=v_grand+v_total;
 end loop;
 update public.sales_documents set subtotal=v_sub,discount_total=v_discount,taxable_amount=v_tax,vat_amount=v_vat_total,grand_total=v_grand where id=v_id;
 return v_id;
end;
$function$;

create or replace function public.advance_sales_document(p_document_id uuid,p_action text)
returns uuid language plpgsql security invoker set search_path=''
as $function$
declare v_src public.sales_documents%rowtype; v_next text; v_lines jsonb; v_new uuid; v_invoice uuid;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 select * into v_src from public.sales_documents where id=p_document_id for update;
 if not found then raise exception 'Document not found'; end if;
 if not private.has_business_role(v_src.business_id,array['owner','admin','accountant']) then raise exception 'Permission denied'; end if;
 if p_action='approve' then
   if v_src.status<>'draft' then raise exception 'Only draft documents can be approved'; end if;
   update public.sales_documents set status='approved',updated_at=now() where id=p_document_id;
   return p_document_id;
 elsif p_action='cancel' then
   if v_src.status not in ('draft','approved') then raise exception 'Only draft or approved documents can be cancelled'; end if;
   update public.sales_documents set status='cancelled',updated_at=now() where id=p_document_id;
   return p_document_id;
 elsif p_action='convert' then
   if v_src.status not in ('draft','approved') then raise exception 'Document already processed or unavailable'; end if;
   v_next:=case v_src.document_type when 'quotation' then 'sales_order' when 'sales_order' then 'delivery_challan' when 'delivery_challan' then 'sales_invoice' end;
   if v_next is null then raise exception 'Unsupported conversion'; end if;
   select jsonb_agg(jsonb_build_object('item_id',item_id,'description',description,'quantity',quantity,'unit',unit,'rate',rate,'discount_amount',discount_amount,'vat_rate',vat_rate) order by line_order)
   into v_lines from public.sales_document_lines where document_id=p_document_id;
   if v_next='sales_invoice' then
     v_invoice:=public.create_invoice_draft(v_src.business_id,v_src.fiscal_year_id,'sales','',v_src.document_date,v_src.contact_id,
       coalesce(v_src.narration,'From delivery challan '||v_src.document_number),v_lines);
     update public.sales_documents set status='converted',invoice_id=v_invoice,updated_at=now() where id=p_document_id;
     return v_invoice;
   else
     v_new:=public.create_sales_document(v_src.business_id,v_src.fiscal_year_id,v_next,v_src.document_date,v_src.valid_until,v_src.contact_id,
       coalesce(v_src.narration,'Converted from '||v_src.document_number),v_lines);
     update public.sales_documents set status=case when v_src.document_type='sales_order' then 'delivered' else 'converted' end,updated_at=now() where id=p_document_id;
     update public.sales_documents set source_document_id=p_document_id where id=v_new;
     return v_new;
   end if;
 else raise exception 'Unknown action'; end if;
end;
$function$;
revoke all on function public.create_sales_document(uuid,uuid,text,date,date,uuid,text,jsonb) from public,anon;
grant execute on function public.create_sales_document(uuid,uuid,text,date,date,uuid,text,jsonb) to authenticated;
revoke all on function public.advance_sales_document(uuid,text) from public,anon;
grant execute on function public.advance_sales_document(uuid,text) to authenticated;
