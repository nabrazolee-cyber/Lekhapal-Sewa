-- Invoice-line provenance, stock costing, deterministic FIFO and return-safe backup restore.
ALTER TABLE public.invoice_lines
  ADD COLUMN IF NOT EXISTS original_invoice_line_id uuid
  REFERENCES public.invoice_lines(id) ON DELETE SET NULL;
ALTER TABLE public.invoice_lines
  ADD COLUMN IF NOT EXISTS cost_amount numeric(20,2);
ALTER TABLE public.stock_movements
  ADD COLUMN IF NOT EXISTS line_order integer NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION private.post_invoice(p_invoice_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_uid uuid:=(select auth.uid());
 v_inv public.invoices%rowtype;
 v_voucher_id uuid;
 v_ar uuid; v_ap uuid; v_sales uuid; v_purchase uuid;
 v_output_vat uuid; v_input_vat uuid; v_cogs uuid; v_inventory uuid; v_variance uuid;
 v_debit numeric(20,2):=0; v_credit numeric(20,2):=0;
 v_cost numeric(20,2):=0; v_line_cost numeric(20,2):=0; v_unit_cost numeric(20,6);
 v_line record; v_vtype text; v_method text;
 v_party_account uuid; v_main_account uuid; v_tax_account uuid;
 v_party_debit numeric(20,2); v_party_credit numeric(20,2);
 v_main_debit numeric(20,2); v_main_credit numeric(20,2);
 v_tax_debit numeric(20,2); v_tax_credit numeric(20,2);
begin
 if v_uid is null then raise exception 'Authentication required'; end if;
 select * into v_inv from public.invoices where id=p_invoice_id for update;
 if not found then raise exception 'Invoice not found'; end if;
 if not private.has_business_role(v_inv.business_id,array['owner','admin','accountant']) then raise exception 'Only owner, admin or accountant can post invoices'; end if;
 if v_inv.status<>'draft' or v_inv.voucher_id is not null then raise exception 'Only unposted draft invoices can be posted'; end if;
 if v_inv.invoice_type not in ('sales','purchase','sales_return','purchase_return') then raise exception 'Unsupported invoice type'; end if;
 if not exists(select 1 from public.fiscal_years fy where fy.id=v_inv.fiscal_year_id and fy.business_id=v_inv.business_id and v_inv.invoice_date between fy.start_date and fy.end_date) then
  raise exception 'Invalid fiscal year for invoice date';
 end if;
 if not exists(select 1 from public.invoice_lines il where il.invoice_id=v_inv.id and il.business_id=v_inv.business_id) then raise exception 'Invoice has no lines'; end if;
 select stock_cost_method into v_method from public.businesses where id=v_inv.business_id;
 v_method:=coalesce(v_method,'weighted_average');

 insert into public.accounts(business_id,code,name,account_type)
 values
 (v_inv.business_id,'SYS-AR','Trade Receivables','asset'),
 (v_inv.business_id,'SYS-AP','Trade Payables','liability'),
 (v_inv.business_id,'SYS-SALES','Sales','income'),
 (v_inv.business_id,'SYS-PURCHASE','Purchases','expense'),
 (v_inv.business_id,'SYS-OVAT','Output VAT','liability'),
 (v_inv.business_id,'SYS-IVAT','Input VAT','asset'),
 (v_inv.business_id,'SYS-COGS','Cost of Goods Sold','expense'),
 (v_inv.business_id,'SYS-STOCK','Inventory','asset'),
 (v_inv.business_id,'SYS-STOCK-VARIANCE','Stock Cost Variance','expense')
 on conflict (business_id,code) where code is not null do nothing;
 select id into v_ar from public.accounts where business_id=v_inv.business_id and code='SYS-AR';
 select id into v_ap from public.accounts where business_id=v_inv.business_id and code='SYS-AP';
 select id into v_sales from public.accounts where business_id=v_inv.business_id and code='SYS-SALES';
 select id into v_purchase from public.accounts where business_id=v_inv.business_id and code='SYS-PURCHASE';
 select id into v_output_vat from public.accounts where business_id=v_inv.business_id and code='SYS-OVAT';
 select id into v_input_vat from public.accounts where business_id=v_inv.business_id and code='SYS-IVAT';
 select id into v_cogs from public.accounts where business_id=v_inv.business_id and code='SYS-COGS';
 select id into v_inventory from public.accounts where business_id=v_inv.business_id and code='SYS-STOCK';
 select id into v_variance from public.accounts where business_id=v_inv.business_id and code='SYS-STOCK-VARIANCE';

 v_vtype:=case v_inv.invoice_type when 'sales' then 'sales' when 'purchase' then 'purchase' when 'sales_return' then 'sales_return' else 'purchase_return' end;
 insert into public.vouchers(business_id,fiscal_year_id,voucher_number,voucher_type,voucher_date,reference_number,narration,status,total_debit,total_credit)
 values(v_inv.business_id,v_inv.fiscal_year_id,'INV-'||left(replace(v_inv.id::text,'-',''),12),v_vtype,v_inv.invoice_date,v_inv.invoice_number,
 coalesce(v_inv.narration,initcap(replace(v_inv.invoice_type,'_',' '))||' invoice '||v_inv.invoice_number),
 'draft',v_inv.grand_total,v_inv.grand_total)
 returning id into v_voucher_id;

 if v_inv.invoice_type in ('sales','sales_return') then
  v_party_account:=v_ar; v_main_account:=v_sales; v_tax_account:=v_output_vat;
  v_party_debit:=case when v_inv.invoice_type='sales' then v_inv.grand_total else 0 end;
  v_party_credit:=case when v_inv.invoice_type='sales_return' then v_inv.grand_total else 0 end;
  v_main_debit:=case when v_inv.invoice_type='sales_return' then v_inv.taxable_amount else 0 end;
  v_main_credit:=case when v_inv.invoice_type='sales' then v_inv.taxable_amount else 0 end;
  v_tax_debit:=case when v_inv.invoice_type='sales_return' then v_inv.vat_amount else 0 end;
  v_tax_credit:=case when v_inv.invoice_type='sales' then v_inv.vat_amount else 0 end;
 else
  v_party_account:=v_ap; v_tax_account:=v_input_vat;
  v_party_debit:=case when v_inv.invoice_type='purchase_return' then v_inv.grand_total else 0 end;
  v_party_credit:=case when v_inv.invoice_type='purchase' then v_inv.grand_total else 0 end;
  v_main_debit:=0; v_main_credit:=0;
  v_tax_debit:=case when v_inv.invoice_type='purchase' then v_inv.vat_amount else 0 end;
  v_tax_credit:=case when v_inv.invoice_type='purchase_return' then v_inv.vat_amount else 0 end;
 end if;
 if v_party_debit>0 or v_party_credit>0 then
  insert into public.voucher_lines(voucher_id,business_id,account_id,contact_id,description,debit,credit,line_order)
  values(v_voucher_id,v_inv.business_id,v_party_account,v_inv.contact_id,'Invoice settlement',v_party_debit,v_party_credit,1);
 end if;
 if v_main_debit>0 or v_main_credit>0 then
  insert into public.voucher_lines(voucher_id,business_id,account_id,description,debit,credit,line_order)
  values(v_voucher_id,v_inv.business_id,v_main_account,'Sales / sales return',v_main_debit,v_main_credit,2);
 end if;
 if v_tax_debit>0 or v_tax_credit>0 then
  insert into public.voucher_lines(voucher_id,business_id,account_id,description,debit,credit,line_order)
  values(v_voucher_id,v_inv.business_id,v_tax_account,'Invoice VAT',v_tax_debit,v_tax_credit,3);
 end if;

 for v_line in
  select il.*,coalesce(i.item_type,'service') as item_type,coalesce(i.purchase_rate,0) as purchase_rate
  from public.invoice_lines il left join public.items i on i.id=il.item_id and i.business_id=il.business_id
  where il.invoice_id=v_inv.id and il.business_id=v_inv.business_id order by il.line_order
 loop
  if v_inv.invoice_type='purchase' then
   if v_line.item_id is not null and v_line.item_type='goods' then
    v_unit_cost:=round(v_line.taxable_amount/v_line.quantity,6);
    insert into public.stock_movements(business_id,item_id,invoice_id,movement_date,movement_type,quantity_in,unit_cost,line_order)
    values(v_inv.business_id,v_line.item_id,v_inv.id,v_inv.invoice_date,'purchase',v_line.quantity,v_unit_cost,v_line.line_order);
    v_line_cost:=v_line.taxable_amount;
    v_main_account:=v_inventory;
   else
    v_line_cost:=v_line.taxable_amount;v_main_account:=v_purchase;
   end if;
   if v_line_cost>0 then
    insert into public.voucher_lines(voucher_id,business_id,account_id,description,debit,credit,line_order)
    values(v_voucher_id,v_inv.business_id,v_main_account,'Purchase line: '||v_line.description,v_line_cost,0,10+v_line.line_order);
   end if;
  elsif v_inv.invoice_type='purchase_return' then
   if v_line.item_id is not null and v_line.item_type='goods' then
    perform private.stock_issue_cost(v_inv.business_id,v_line.item_id,v_line.quantity,v_inv.invoice_date,v_method);
    select round((ol.taxable_amount/nullif(ol.quantity,0))*v_line.quantity,2) into v_cost from public.invoice_lines ol where ol.id=v_line.original_invoice_line_id and ol.invoice_id=v_inv.original_invoice_id;
    if v_cost is null then raise exception 'Original purchase line cost not found for returned item'; end if;
    update public.invoice_lines set cost_amount=v_cost where id=v_line.id;
    v_unit_cost:=round(v_cost/v_line.quantity,6);
    insert into public.stock_movements(business_id,item_id,invoice_id,movement_date,movement_type,quantity_out,unit_cost,line_order)
    values(v_inv.business_id,v_line.item_id,v_inv.id,v_inv.invoice_date,'purchase_return',v_line.quantity,v_unit_cost,v_line.line_order);
    insert into public.voucher_lines(voucher_id,business_id,account_id,description,debit,credit,line_order)
    values(v_voucher_id,v_inv.business_id,v_inventory,'Purchase return inventory cost',0,v_cost,10+v_line.line_order);
    if v_cost>v_line.taxable_amount then
     insert into public.voucher_lines(voucher_id,business_id,account_id,description,debit,credit,line_order)
     values(v_voucher_id,v_inv.business_id,v_variance,'Purchase return cost variance',v_cost-v_line.taxable_amount,0,100+v_line.line_order);
    elsif v_cost<v_line.taxable_amount then
     insert into public.voucher_lines(voucher_id,business_id,account_id,description,debit,credit,line_order)
     values(v_voucher_id,v_inv.business_id,v_variance,'Purchase return cost variance',0,v_line.taxable_amount-v_cost,100+v_line.line_order);
    end if;
   else
    insert into public.voucher_lines(voucher_id,business_id,account_id,description,debit,credit,line_order)
    values(v_voucher_id,v_inv.business_id,v_purchase,'Purchase return service',0,v_line.taxable_amount,10+v_line.line_order);
   end if;
  elsif v_inv.invoice_type='sales' then
   if v_line.item_id is not null and v_line.item_type='goods' then
    v_cost:=private.stock_issue_cost(v_inv.business_id,v_line.item_id,v_line.quantity,v_inv.invoice_date,v_method);
    update public.invoice_lines set cost_amount=v_cost where id=v_line.id;
    v_unit_cost:=round(v_cost/v_line.quantity,6);
    insert into public.stock_movements(business_id,item_id,invoice_id,movement_date,movement_type,quantity_out,unit_cost,line_order)
    values(v_inv.business_id,v_line.item_id,v_inv.id,v_inv.invoice_date,'sale',v_line.quantity,v_unit_cost,v_line.line_order);
    if v_cost>0 then
     insert into public.voucher_lines(voucher_id,business_id,account_id,description,debit,credit,line_order)
     values(v_voucher_id,v_inv.business_id,v_cogs,'Cost of goods sold ('||upper(v_method)||')',v_cost,0,100+v_line.line_order);
     insert into public.voucher_lines(voucher_id,business_id,account_id,description,debit,credit,line_order)
     values(v_voucher_id,v_inv.business_id,v_inventory,'Inventory issued',0,v_cost,200+v_line.line_order);
    end if;
   end if;
  elsif v_inv.invoice_type='sales_return' then
   if v_line.item_id is not null and v_line.item_type='goods' then
    select round((ol.cost_amount/nullif(ol.quantity,0))*v_line.quantity,2) into v_cost
    from public.invoice_lines ol where ol.id=v_line.original_invoice_line_id and ol.invoice_id=v_inv.original_invoice_id;
    if v_cost is null then
     select case when coalesce(sum(sm.quantity_out),0)>0 then round((sum(sm.quantity_out*sm.unit_cost)/sum(sm.quantity_out))*v_line.quantity,2) else 0 end
     into v_cost from public.stock_movements sm
     where sm.invoice_id=v_inv.original_invoice_id and sm.item_id=v_line.item_id and sm.movement_type='sale';
    end if;
    update public.invoice_lines set cost_amount=v_cost where id=v_line.id;
    if v_cost<=0 then raise exception 'Original sale stock cost not found for returned item'; end if;
    v_unit_cost:=round(v_cost/v_line.quantity,6);
    insert into public.stock_movements(business_id,item_id,invoice_id,movement_date,movement_type,quantity_in,unit_cost,line_order)
    values(v_inv.business_id,v_line.item_id,v_inv.id,v_inv.invoice_date,'sales_return',v_line.quantity,v_unit_cost,v_line.line_order);
    if v_cost>0 then
     insert into public.voucher_lines(voucher_id,business_id,account_id,description,debit,credit,line_order)
     values(v_voucher_id,v_inv.business_id,v_inventory,'Sales return stock',v_cost,0,100+v_line.line_order);
     insert into public.voucher_lines(voucher_id,business_id,account_id,description,debit,credit,line_order)
     values(v_voucher_id,v_inv.business_id,v_cogs,'Sales return cost reversal',0,v_cost,200+v_line.line_order);
    end if;
   end if;
  end if;
 end loop;

 select coalesce(sum(debit),0),coalesce(sum(credit),0) into v_debit,v_credit from public.voucher_lines where voucher_id=v_voucher_id;
 if v_debit<>v_credit then raise exception 'Generated voucher is not balanced (% debit / % credit)',v_debit,v_credit; end if;
 update public.vouchers set total_debit=v_debit,total_credit=v_credit,status='posted' where id=v_voucher_id;
 update public.invoices set status='posted',voucher_id=v_voucher_id,posted_at=now() where id=v_inv.id;
 return v_voucher_id;
end;
$function$


CREATE OR REPLACE FUNCTION private.restore_business_backup(p_target_business_id uuid, p_backup jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v record;
 v_id uuid;
 v_parent uuid;
 v_voucher uuid;
 v_status text;
 v_business jsonb;
begin
 if (select auth.uid()) is null then raise exception 'Authentication required'; end if;
 if not private.has_business_role(p_target_business_id,array['owner']) then raise exception 'Only the business owner can restore a backup'; end if;
 if coalesce((p_backup->>'format_version')::integer,0)<>1 then raise exception 'Unsupported backup format'; end if;
 v_business:=coalesce(p_backup->'business','{}'::jsonb);
 if coalesce(jsonb_typeof(p_backup->'fiscal_years'),'')<>'array'
  or coalesce(jsonb_typeof(p_backup->'accounts'),'')<>'array'
  or coalesce(jsonb_typeof(p_backup->'contacts'),'')<>'array'
  or coalesce(jsonb_typeof(p_backup->'items'),'')<>'array'
  or coalesce(jsonb_typeof(p_backup->'vouchers'),'')<>'array'
  or coalesce(jsonb_typeof(p_backup->'voucher_lines'),'')<>'array'
  or coalesce(jsonb_typeof(p_backup->'invoices'),'')<>'array'
  or coalesce(jsonb_typeof(p_backup->'invoice_lines'),'')<>'array'
  or coalesce(jsonb_typeof(p_backup->'stock_movements'),'')<>'array'
  or (p_backup ? 'vat_monthly_summaries' and jsonb_typeof(p_backup->'vat_monthly_summaries')<>'array')
  or (p_backup ? 'bank_reconciliations' and jsonb_typeof(p_backup->'bank_reconciliations')<>'array')
  or (p_backup ? 'bank_statement_lines' and jsonb_typeof(p_backup->'bank_statement_lines')<>'array') then
  raise exception 'Backup is incomplete or invalid';
 end if;
 if exists(select 1 from public.fiscal_years where business_id=p_target_business_id)
  or exists(select 1 from public.accounts where business_id=p_target_business_id)
  or exists(select 1 from public.contacts where business_id=p_target_business_id)
  or exists(select 1 from public.items where business_id=p_target_business_id)
  or exists(select 1 from public.vouchers where business_id=p_target_business_id)
  or exists(select 1 from public.invoices where business_id=p_target_business_id)
  or exists(select 1 from public.stock_movements where business_id=p_target_business_id)
  or exists(select 1 from public.voucher_lines where business_id=p_target_business_id)
  or exists(select 1 from public.invoice_lines where business_id=p_target_business_id)
  or exists(select 1 from public.vat_monthly_summaries where business_id=p_target_business_id)
  or exists(select 1 from public.bank_reconciliations where business_id=p_target_business_id)
  or exists(select 1 from public.bank_statement_lines where business_id=p_target_business_id) then
  raise exception 'Restore requires an empty business workspace. Create a new empty business first.';
 end if;

 create temporary table if not exists lekhapal_restore_map(kind text not null,old_id uuid not null,new_id uuid not null,primary key(kind,old_id)) on commit drop;
 truncate table pg_temp.lekhapal_restore_map;

 for v in select value from jsonb_array_elements(coalesce(p_backup->'fiscal_years','[]'::jsonb)) loop
  v_id:=gen_random_uuid(); insert into pg_temp.lekhapal_restore_map values('fiscal_year', (v.value->>'id')::uuid,v_id);
 end loop;
 for v in select value from jsonb_array_elements(coalesce(p_backup->'accounts','[]'::jsonb)) loop
  v_id:=gen_random_uuid(); insert into pg_temp.lekhapal_restore_map values('account',(v.value->>'id')::uuid,v_id);
 end loop;
 for v in select value from jsonb_array_elements(coalesce(p_backup->'contacts','[]'::jsonb)) loop
  v_id:=gen_random_uuid(); insert into pg_temp.lekhapal_restore_map values('contact',(v.value->>'id')::uuid,v_id);
 end loop;
 for v in select value from jsonb_array_elements(coalesce(p_backup->'items','[]'::jsonb)) loop
  v_id:=gen_random_uuid(); insert into pg_temp.lekhapal_restore_map values('item',(v.value->>'id')::uuid,v_id);
 end loop;
 for v in select value from jsonb_array_elements(coalesce(p_backup->'vouchers','[]'::jsonb)) loop
  v_id:=gen_random_uuid(); insert into pg_temp.lekhapal_restore_map values('voucher',(v.value->>'id')::uuid,v_id);
 end loop;
 for v in select value from jsonb_array_elements(coalesce(p_backup->'invoices','[]'::jsonb)) loop
  v_id:=gen_random_uuid(); insert into pg_temp.lekhapal_restore_map values('invoice',(v.value->>'id')::uuid,v_id);
 end loop;
 for v in select value from jsonb_array_elements(coalesce(p_backup->'invoice_lines','[]'::jsonb)) loop
  v_id:=gen_random_uuid(); insert into pg_temp.lekhapal_restore_map values('invoice_line',(v.value->>'id')::uuid,v_id);
 end loop;


 for v in select value from jsonb_array_elements(coalesce(p_backup->'bank_reconciliations','[]'::jsonb)) loop
  v_id:=gen_random_uuid();
  insert into pg_temp.lekhapal_restore_map values('bank_reconciliation',(v.value->>'id')::uuid,v_id);
 end loop;

 update public.businesses set
  name=coalesce(nullif(v_business->>'name',''),name),
  business_type=coalesce(nullif(v_business->>'business_type',''),business_type),
  pan_number=nullif(v_business->>'pan_number',''),
  vat_number=nullif(v_business->>'vat_number',''),
  address=nullif(v_business->>'address',''),
  phone=nullif(v_business->>'phone',''),
  email=nullif(v_business->>'email',''),
  stock_cost_method=case when v_business->>'stock_cost_method' in ('fifo','weighted_average') then v_business->>'stock_cost_method' else stock_cost_method end
 where id=p_target_business_id;

 for v in select value from jsonb_array_elements(p_backup->'fiscal_years') loop
  select new_id into v_id from pg_temp.lekhapal_restore_map where kind='fiscal_year' and old_id=(v.value->>'id')::uuid;
  insert into public.fiscal_years(id,business_id,name,start_date,end_date,is_active)
  values(v_id,p_target_business_id,v.value->>'name',(v.value->>'start_date')::date,(v.value->>'end_date')::date,coalesce((v.value->>'is_active')::boolean,false));
 end loop;
 for v in select value from jsonb_array_elements(p_backup->'accounts') loop
  select new_id into v_id from pg_temp.lekhapal_restore_map where kind='account' and old_id=(v.value->>'id')::uuid;
  v_parent:=null;
  if nullif(v.value->>'parent_id','') is not null then
   select new_id into v_parent from pg_temp.lekhapal_restore_map where kind='account' and old_id=(v.value->>'parent_id')::uuid;
  end if;
  insert into public.accounts(id,business_id,code,name,account_type,parent_id,opening_balance,opening_balance_side,is_active)
  values(v_id,p_target_business_id,nullif(v.value->>'code',''),v.value->>'name',v.value->>'account_type',null,coalesce((v.value->>'opening_balance')::numeric,0),coalesce(v.value->>'opening_balance_side','debit'),coalesce((v.value->>'is_active')::boolean,true));
 end loop;
 for v in select value from jsonb_array_elements(p_backup->'accounts') loop
  if nullif(v.value->>'parent_id','') is not null then
   update public.accounts set parent_id=(select new_id from pg_temp.lekhapal_restore_map where kind='account' and old_id=(v.value->>'parent_id')::uuid)
   where id=(select new_id from pg_temp.lekhapal_restore_map where kind='account' and old_id=(v.value->>'id')::uuid);
  end if;
 end loop;
 for v in select value from jsonb_array_elements(p_backup->'contacts') loop
  select new_id into v_id from pg_temp.lekhapal_restore_map where kind='contact' and old_id=(v.value->>'id')::uuid;
  insert into public.contacts(id,business_id,name,contact_type,pan_number,phone,email,address,opening_balance,balance_side)
  values(v_id,p_target_business_id,v.value->>'name',coalesce(v.value->>'contact_type','customer'),nullif(v.value->>'pan_number',''),nullif(v.value->>'phone',''),nullif(v.value->>'email',''),nullif(v.value->>'address',''),coalesce((v.value->>'opening_balance')::numeric,0),coalesce(v.value->>'balance_side','debit'));
 end loop;
 for v in select value from jsonb_array_elements(p_backup->'items') loop
  select new_id into v_id from pg_temp.lekhapal_restore_map where kind='item' and old_id=(v.value->>'id')::uuid;
  insert into public.items(id,business_id,name,item_code,unit,item_type,sales_rate,purchase_rate,opening_stock,vat_applicable,is_active)
  values(v_id,p_target_business_id,v.value->>'name',nullif(v.value->>'item_code',''),coalesce(v.value->>'unit','pcs'),coalesce(v.value->>'item_type','goods'),coalesce((v.value->>'sales_rate')::numeric,0),coalesce((v.value->>'purchase_rate')::numeric,0),coalesce((v.value->>'opening_stock')::numeric,0),coalesce((v.value->>'vat_applicable')::boolean,true),coalesce((v.value->>'is_active')::boolean,true));
 end loop;

 for v in select value from jsonb_array_elements(p_backup->'vouchers') loop
  select new_id into v_id from pg_temp.lekhapal_restore_map where kind='voucher' and old_id=(v.value->>'id')::uuid;
  select new_id into v_parent from pg_temp.lekhapal_restore_map where kind='fiscal_year' and old_id=(v.value->>'fiscal_year_id')::uuid;
  insert into public.vouchers(id,business_id,fiscal_year_id,voucher_number,voucher_type,voucher_date,reference_number,narration,status,total_debit,total_credit,created_by)
  values(v_id,p_target_business_id,v_parent,v.value->>'voucher_number',v.value->>'voucher_type',(v.value->>'voucher_date')::date,nullif(v.value->>'reference_number',''),nullif(v.value->>'narration',''),'draft',0,0,(select auth.uid()));
 end loop;
 for v in select value from jsonb_array_elements(p_backup->'invoices') loop
  select new_id into v_id from pg_temp.lekhapal_restore_map where kind='invoice' and old_id=(v.value->>'id')::uuid;
  select new_id into v_parent from pg_temp.lekhapal_restore_map where kind='fiscal_year' and old_id=(v.value->>'fiscal_year_id')::uuid;
  select new_id into v_voucher from pg_temp.lekhapal_restore_map where kind='voucher' and old_id=nullif(v.value->>'voucher_id','')::uuid;
  insert into public.invoices(id,business_id,fiscal_year_id,invoice_type,invoice_number,invoice_date,contact_id,original_invoice_id,status,subtotal,discount_total,taxable_amount,vat_amount,grand_total,narration,created_by,voucher_id,posted_at)
  values(v_id,p_target_business_id,v_parent,case v.value->>'invoice_type' when 'sales_return' then 'sales' when 'purchase_return' then 'purchase' else v.value->>'invoice_type' end,v.value->>'invoice_number',(v.value->>'invoice_date')::date,
   (select new_id from pg_temp.lekhapal_restore_map where kind='contact' and old_id=nullif(v.value->>'contact_id','')::uuid),
   null,'draft',0,0,0,0,0,nullif(v.value->>'narration',''),(select auth.uid()),null,null);
 end loop;

 for v in select value from jsonb_array_elements(p_backup->'voucher_lines') loop
  insert into public.voucher_lines(voucher_id,business_id,account_id,contact_id,description,debit,credit,line_order)
  values(
   (select new_id from pg_temp.lekhapal_restore_map where kind='voucher' and old_id=(v.value->>'voucher_id')::uuid),
   p_target_business_id,
   (select new_id from pg_temp.lekhapal_restore_map where kind='account' and old_id=(v.value->>'account_id')::uuid),
   (select new_id from pg_temp.lekhapal_restore_map where kind='contact' and old_id=nullif(v.value->>'contact_id','')::uuid),
   nullif(v.value->>'description',''),coalesce((v.value->>'debit')::numeric,0),coalesce((v.value->>'credit')::numeric,0),coalesce((v.value->>'line_order')::integer,0)
  );
 end loop;
 for v in select value from jsonb_array_elements(p_backup->'invoice_lines') order by (nullif(value->>'original_invoice_line_id','') is not null) loop
  insert into public.invoice_lines(id,invoice_id,business_id,original_invoice_line_id,item_id,description,quantity,unit,rate,discount_amount,vat_rate,taxable_amount,vat_amount,line_total,line_order,cost_amount)
  values(
   (select new_id from pg_temp.lekhapal_restore_map where kind='invoice_line' and old_id=(v.value->>'id')::uuid),
   (select new_id from pg_temp.lekhapal_restore_map where kind='invoice' and old_id=(v.value->>'invoice_id')::uuid),
   p_target_business_id,
   (select new_id from pg_temp.lekhapal_restore_map where kind='invoice_line' and old_id=nullif(v.value->>'original_invoice_line_id','')::uuid),
   (select new_id from pg_temp.lekhapal_restore_map where kind='item' and old_id=nullif(v.value->>'item_id','')::uuid),
   v.value->>'description',(v.value->>'quantity')::numeric,coalesce(v.value->>'unit','pcs'),(v.value->>'rate')::numeric,
   coalesce((v.value->>'discount_amount')::numeric,0),coalesce((v.value->>'vat_rate')::numeric,0),
   (v.value->>'taxable_amount')::numeric,(v.value->>'vat_amount')::numeric,(v.value->>'line_total')::numeric,coalesce((v.value->>'line_order')::integer,0),nullif(v.value->>'cost_amount','')::numeric
  );
 end loop;
 for v in select value from jsonb_array_elements(p_backup->'stock_movements') loop
  insert into public.stock_movements(business_id,item_id,invoice_id,movement_date,movement_type,quantity_in,quantity_out,unit_cost,line_order,created_at)
  values(p_target_business_id,
   (select new_id from pg_temp.lekhapal_restore_map where kind='item' and old_id=(v.value->>'item_id')::uuid),
   (select new_id from pg_temp.lekhapal_restore_map where kind='invoice' and old_id=(v.value->>'invoice_id')::uuid),
   (v.value->>'movement_date')::date,v.value->>'movement_type',coalesce((v.value->>'quantity_in')::numeric,0),
   coalesce((v.value->>'quantity_out')::numeric,0),coalesce((v.value->>'unit_cost')::numeric,0),coalesce((v.value->>'line_order')::integer,0),coalesce(nullif(v.value->>'created_at','')::timestamptz,now()));
 end loop;



 for v in select value from jsonb_array_elements(coalesce(p_backup->'bank_reconciliations','[]'::jsonb)) loop
  select new_id into v_id from pg_temp.lekhapal_restore_map
   where kind='bank_reconciliation' and old_id=(v.value->>'id')::uuid;
  select new_id into v_parent from pg_temp.lekhapal_restore_map
   where kind='account' and old_id=(v.value->>'account_id')::uuid;
  insert into public.bank_reconciliations(
   id,business_id,account_id,statement_start,statement_end,opening_balance,closing_balance,status,notes,created_by,created_at,updated_at
  ) values (
   v_id,p_target_business_id,v_parent,(v.value->>'statement_start')::date,(v.value->>'statement_end')::date,
   coalesce((v.value->>'opening_balance')::numeric,0),coalesce((v.value->>'closing_balance')::numeric,0),
   'draft',concat(coalesce(v.value->>'notes',''),' [Restored from backup; please re-match and finalize.]'),
   (select auth.uid()),coalesce(nullif(v.value->>'created_at','')::timestamptz,now()),now()
  );
 end loop;
 for v in select value from jsonb_array_elements(coalesce(p_backup->'bank_statement_lines','[]'::jsonb)) loop
  select new_id into v_id from pg_temp.lekhapal_restore_map
   where kind='bank_reconciliation' and old_id=(v.value->>'reconciliation_id')::uuid;
  insert into public.bank_statement_lines(
   business_id,reconciliation_id,transaction_date,description,reference,debit,credit,matched_voucher_line_id,match_status,created_at
  ) values (
   p_target_business_id,v_id,(v.value->>'transaction_date')::date,v.value->>'description',
   nullif(v.value->>'reference',''),coalesce((v.value->>'debit')::numeric,0),coalesce((v.value->>'credit')::numeric,0),
   null,case when v.value->>'match_status'='ignored' then 'ignored' else 'unmatched' end,
   coalesce(nullif(v.value->>'created_at','')::timestamptz,now())
  );
 end loop;

 -- Recompute voucher totals and post only records that were posted in the source archive.
 for v in select value from jsonb_array_elements(p_backup->'vouchers') loop
  select new_id into v_id from pg_temp.lekhapal_restore_map where kind='voucher' and old_id=(v.value->>'id')::uuid;
  update public.vouchers set
   total_debit=(select coalesce(sum(debit),0) from public.voucher_lines where voucher_id=v_id),
   total_credit=(select coalesce(sum(credit),0) from public.voucher_lines where voucher_id=v_id)
  where id=v_id;
  if v.value->>'invoice_type' in ('sales_return','purchase_return') then
   update public.invoices set invoice_type=v.value->>'invoice_type', original_invoice_id=(select new_id from pg_temp.lekhapal_restore_map where kind='invoice' and old_id=nullif(v.value->>'original_invoice_id','')::uuid) where id=v_id;
  end if;
  if v.value->>'status'='posted' then
   update public.vouchers set status='posted' where id=v_id;
  end if;
 end loop;
 for v in select value from jsonb_array_elements(p_backup->'invoices') order by case when value->>'invoice_type' in ('sales_return','purchase_return') then 1 else 0 end loop
  select new_id into v_id from pg_temp.lekhapal_restore_map where kind='invoice' and old_id=(v.value->>'id')::uuid;
  update public.invoices set
   subtotal=(select coalesce(sum(round(quantity*rate,2)),0) from public.invoice_lines where invoice_id=v_id),
   discount_total=(select coalesce(sum(discount_amount),0) from public.invoice_lines where invoice_id=v_id),
   taxable_amount=(select coalesce(sum(taxable_amount),0) from public.invoice_lines where invoice_id=v_id),
   vat_amount=(select coalesce(sum(vat_amount),0) from public.invoice_lines where invoice_id=v_id),
   grand_total=(select coalesce(sum(line_total),0) from public.invoice_lines where invoice_id=v_id)
  where id=v_id;
  if v.value->>'invoice_type' in ('sales_return','purchase_return') then
   update public.invoices set invoice_type=v.value->>'invoice_type', original_invoice_id=(select new_id from pg_temp.lekhapal_restore_map where kind='invoice' and old_id=nullif(v.value->>'original_invoice_id','')::uuid) where id=v_id;
  end if;
  if v.value->>'status'='posted' then
   select new_id into v_voucher from pg_temp.lekhapal_restore_map where kind='voucher' and old_id=nullif(v.value->>'voucher_id','')::uuid;
   if v_voucher is null then raise exception 'A posted invoice has no linked voucher in backup'; end if;
   update public.invoices set status='posted',voucher_id=v_voucher,posted_at=coalesce(nullif(v.value->>'posted_at','')::timestamptz,now()) where id=v_id;
  end if;
 end loop;

 for v in select value from jsonb_array_elements(coalesce(p_backup->'vat_monthly_summaries','[]'::jsonb)) loop
  insert into public.vat_monthly_summaries(
   business_id,bs_year,bs_month,ad_start_date,ad_end_date,taxable_sales,output_vat,
   taxable_purchases,input_vat,net_vat,invoice_count,invoice_details,created_by,generated_at,updated_at
  ) values (
   p_target_business_id,(v.value->>'bs_year')::integer,(v.value->>'bs_month')::integer,
   (v.value->>'ad_start_date')::date,(v.value->>'ad_end_date')::date,
   coalesce((v.value->>'taxable_sales')::numeric,0),coalesce((v.value->>'output_vat')::numeric,0),
   coalesce((v.value->>'taxable_purchases')::numeric,0),coalesce((v.value->>'input_vat')::numeric,0),
   coalesce((v.value->>'net_vat')::numeric,0),
   (select count(*) from public.invoices i where i.business_id=p_target_business_id
      and i.invoice_date between (v.value->>'ad_start_date')::date and (v.value->>'ad_end_date')::date and i.status='posted'),
   coalesce((select jsonb_agg(jsonb_build_object('invoice_id',i.id,'invoice_number',i.invoice_number,
      'invoice_date',i.invoice_date,'invoice_type',i.invoice_type,'contact_id',i.contact_id,
      'taxable_amount',i.taxable_amount,'vat_amount',i.vat_amount,'grand_total',i.grand_total))
      from public.invoices i where i.business_id=p_target_business_id
      and i.invoice_date between (v.value->>'ad_start_date')::date and (v.value->>'ad_end_date')::date and i.status='posted'),'[]'::jsonb),
   (select auth.uid()),coalesce(nullif(v.value->>'generated_at','')::timestamptz,now()),
   coalesce(nullif(v.value->>'updated_at','')::timestamptz,now())
  )
  on conflict (business_id,bs_year,bs_month) do update set
   taxable_sales=excluded.taxable_sales,output_vat=excluded.output_vat,
   taxable_purchases=excluded.taxable_purchases,input_vat=excluded.input_vat,
   net_vat=excluded.net_vat,invoice_count=excluded.invoice_count,
   invoice_details=excluded.invoice_details,updated_at=excluded.updated_at;
 end loop;

 return jsonb_build_object('success',true,'restored_business_id',p_target_business_id,
  'fiscal_years',jsonb_array_length(p_backup->'fiscal_years'),'accounts',jsonb_array_length(p_backup->'accounts'),
  'contacts',jsonb_array_length(p_backup->'contacts'),'items',jsonb_array_length(p_backup->'items'),
  'vouchers',jsonb_array_length(p_backup->'vouchers'),'invoices',jsonb_array_length(p_backup->'invoices'));
end;
$function$


CREATE OR REPLACE FUNCTION private.stock_issue_cost(p_business_id uuid, p_item_id uuid, p_quantity numeric, p_movement_date date, p_method text)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_opening numeric:=0; v_opening_cost numeric:=0; v_qty numeric:=0; v_value numeric:=0;
 v_remaining numeric; v_take numeric; v_cost numeric:=0;
 v_quantities numeric[]:=array[]::numeric[]; v_costs numeric[]:=array[]::numeric[];
 v_head integer:=1; v_m record;
begin
 if p_quantity<=0 then raise exception 'Issue quantity must be positive'; end if;
 if p_method not in ('fifo','weighted_average') then raise exception 'Unsupported stock costing method'; end if;
 if exists(select 1 from public.stock_movements sm where sm.business_id=p_business_id and sm.item_id=p_item_id and sm.movement_date>p_movement_date) then
  raise exception 'Backdated stock posting is blocked. Post transactions in date order.';
 end if;
 select coalesce(i.opening_stock,0),coalesce(i.purchase_rate,0) into v_opening,v_opening_cost
 from public.items i where i.id=p_item_id and i.business_id=p_business_id and i.item_type='goods';
 if not found then raise exception 'Stock item not found in this business'; end if;
 if p_method='weighted_average' then
  v_qty:=v_opening; v_value:=v_opening*v_opening_cost;
  for v_m in select quantity_in,quantity_out,unit_cost from public.stock_movements
   where business_id=p_business_id and item_id=p_item_id and movement_date<=p_movement_date
   order by movement_date,created_at,line_order,id
  loop
   if v_m.quantity_in>0 then
    v_qty:=v_qty+v_m.quantity_in; v_value:=v_value+(v_m.quantity_in*v_m.unit_cost);
   elsif v_m.quantity_out>0 then
    if v_qty<v_m.quantity_out then raise exception 'Insufficient stock for item %. Available %, required %',p_item_id,v_qty,v_m.quantity_out; end if;
    if v_qty>0 then v_value:=v_value-(v_m.quantity_out*(v_value/v_qty)); end if;
    v_qty:=v_qty-v_m.quantity_out;
   end if;
  end loop;
  if v_qty<p_quantity then raise exception 'Insufficient stock for item %. Available %, required %',p_item_id,v_qty,p_quantity; end if;
  if v_qty=0 then raise exception 'No stock value available'; end if;
  return round(p_quantity*(v_value/v_qty),2);
 end if;
 if v_opening>0 then v_quantities:=array_append(v_quantities,v_opening); v_costs:=array_append(v_costs,v_opening_cost); end if;
 for v_m in select quantity_in,quantity_out,unit_cost from public.stock_movements
  where business_id=p_business_id and item_id=p_item_id and movement_date<=p_movement_date
  order by movement_date,created_at,line_order,id
 loop
  if v_m.quantity_in>0 then
   v_quantities:=array_append(v_quantities,v_m.quantity_in); v_costs:=array_append(v_costs,v_m.unit_cost);
  elsif v_m.quantity_out>0 then
   v_remaining:=v_m.quantity_out;
   while v_remaining>0 loop
    if v_head>coalesce(array_length(v_quantities,1),0) then raise exception 'Insufficient stock while rebuilding FIFO layers for item %',p_item_id; end if;
    v_take:=least(v_remaining,v_quantities[v_head]);
    v_quantities[v_head]:=v_quantities[v_head]-v_take; v_remaining:=v_remaining-v_take;
    if v_quantities[v_head]=0 then v_head:=v_head+1; end if;
   end loop;
  end if;
 end loop;
 v_remaining:=p_quantity;
 while v_remaining>0 loop
  if v_head>coalesce(array_length(v_quantities,1),0) then raise exception 'Insufficient FIFO stock for item %. Required %',p_item_id,p_quantity; end if;
  v_take:=least(v_remaining,v_quantities[v_head]); v_cost:=v_cost+(v_take*v_costs[v_head]);
  v_quantities[v_head]:=v_quantities[v_head]-v_take; v_remaining:=v_remaining-v_take;
  if v_quantities[v_head]=0 then v_head:=v_head+1; end if;
 end loop;
 return round(v_cost,2);
end;
$function$


CREATE OR REPLACE FUNCTION private.validate_invoice_return()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_original public.invoices%rowtype;
  v_line record;
  v_original_qty numeric(20,4);
  v_returned_qty numeric(20,4);
  v_expected_type text;
BEGIN
  IF NEW.invoice_type NOT IN ('sales_return','purchase_return') THEN
    IF NEW.original_invoice_id IS NOT NULL THEN RAISE EXCEPTION 'Only return invoices can reference an original invoice'; END IF;
    RETURN NEW;
  END IF;
  IF NEW.original_invoice_id IS NULL THEN RAISE EXCEPTION 'Select the original posted invoice for this return'; END IF;
  SELECT * INTO v_original FROM public.invoices WHERE id=NEW.original_invoice_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Original invoice not found'; END IF;
  v_expected_type:=CASE NEW.invoice_type WHEN 'sales_return' THEN 'sales' ELSE 'purchase' END;
  IF v_original.invoice_type<>v_expected_type OR v_original.status<>'posted'
     OR v_original.business_id<>NEW.business_id
     OR v_original.contact_id IS DISTINCT FROM NEW.contact_id
     OR NEW.invoice_date<v_original.invoice_date THEN
    RAISE EXCEPTION 'Original invoice must be a posted matching invoice for the same party and business';
  END IF;
  IF NEW.status='posted' THEN
    FOR v_line IN
      SELECT original_invoice_line_id,sum(quantity)::numeric(20,4) AS quantity
      FROM public.invoice_lines WHERE invoice_id=NEW.id
      GROUP BY original_invoice_line_id
    LOOP
      IF v_line.original_invoice_line_id IS NULL THEN
        RAISE EXCEPTION 'Each return line must reference its exact original invoice line';
      END IF;
      SELECT quantity INTO v_original_qty FROM public.invoice_lines
      WHERE id=v_line.original_invoice_line_id AND invoice_id=v_original.id;
      IF NOT FOUND THEN RAISE EXCEPTION 'Return line does not belong to the selected original invoice'; END IF;
      IF EXISTS (
        SELECT 1 FROM public.invoice_lines rl
        JOIN public.invoice_lines ol ON ol.id=rl.original_invoice_line_id
        WHERE rl.invoice_id=NEW.id AND rl.original_invoice_line_id=v_line.original_invoice_line_id
          AND (rl.item_id IS DISTINCT FROM ol.item_id OR rl.unit<>ol.unit
            OR abs(rl.rate-ol.rate)>0.0001 OR abs(rl.vat_rate-ol.vat_rate)>0.0001
            OR abs((ol.discount_amount/NULLIF(ol.quantity,0))-(rl.discount_amount/NULLIF(rl.quantity,0)))>0.01)
      ) THEN
        RAISE EXCEPTION 'Return price, discount, VAT and unit must match the selected original invoice line';
      END IF;
      SELECT coalesce(sum(rl.quantity),0) INTO v_returned_qty
      FROM public.invoices ri JOIN public.invoice_lines rl ON rl.invoice_id=ri.id
      WHERE ri.original_invoice_id=v_original.id AND ri.invoice_type=NEW.invoice_type
        AND ri.status='posted' AND ri.id<>NEW.id
        AND rl.original_invoice_line_id=v_line.original_invoice_line_id;
      IF v_returned_qty+v_line.quantity>v_original_qty THEN
        RAISE EXCEPTION 'Return quantity exceeds original invoice line quantity (original %, already returned %, this return %)',
          v_original_qty,v_returned_qty,v_line.quantity;
      END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END;
$function$


CREATE OR REPLACE FUNCTION public.create_invoice_draft(p_business_id uuid, p_fiscal_year_id uuid, p_invoice_type text, p_invoice_number text, p_invoice_date date, p_contact_id uuid, p_narration text, p_lines jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
  v_original_invoice_line_id uuid;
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
  select start_date,end_date into v_start,v_end from public.fiscal_years where id=p_fiscal_year_id and business_id=p_business_id;
  if not found then raise exception 'Fiscal year does not belong to this business'; end if;
  if p_invoice_date<v_start or p_invoice_date>v_end then raise exception 'Invoice date must be inside the selected fiscal year'; end if;
  if p_contact_id is not null and not exists(select 1 from public.contacts where id=p_contact_id and business_id=p_business_id) then
    raise exception 'Contact does not belong to this business';
  end if;
  insert into public.invoices(business_id,fiscal_year_id,invoice_type,invoice_number,invoice_date,contact_id,narration,created_by)
  values(p_business_id,p_fiscal_year_id,p_invoice_type,v_invoice_number,p_invoice_date,p_contact_id,nullif(trim(p_narration),''),(select auth.uid()))
  returning id into v_invoice_id;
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
      select name,unit into v_description,v_unit from public.items where id=v_item_id and business_id=p_business_id;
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
    v_original_invoice_line_id:=nullif(v_line->>'original_invoice_line_id','')::uuid;
    insert into public.invoice_lines(invoice_id,business_id,original_invoice_line_id,item_id,description,quantity,unit,rate,discount_amount,vat_rate,taxable_amount,vat_amount,line_total,line_order)
    values(v_invoice_id,p_business_id,v_original_invoice_line_id,v_item_id,v_description,v_quantity,v_unit,v_rate,v_discount,v_vat_rate,v_taxable,v_vat,v_total,v_order);
    v_subtotal:=v_subtotal+v_gross;
    v_discount_total:=v_discount_total+v_discount;
    v_taxable_total:=v_taxable_total+v_taxable;
    v_vat_total:=v_vat_total+v_vat;
    v_grand_total:=v_grand_total+v_total;
  end loop;
  update public.invoices set subtotal=v_subtotal,discount_total=v_discount_total,taxable_amount=v_taxable_total,vat_amount=v_vat_total,grand_total=v_grand_total
  where id=v_invoice_id and business_id=p_business_id;
  return v_invoice_id;
end;
$function$


CREATE OR REPLACE FUNCTION public.validate_invoice_line()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_business_id uuid;
  v_status text;
  v_expected_taxable numeric(20,2);
  v_expected_vat numeric(20,2);
BEGIN
  IF TG_OP='UPDATE' THEN
    SELECT status INTO v_status FROM public.invoices WHERE id=OLD.invoice_id;
    IF current_user='postgres' AND v_status='draft'
       AND (to_jsonb(NEW)-'cost_amount')=(to_jsonb(OLD)-'cost_amount')
       AND OLD.cost_amount IS NULL AND NEW.cost_amount IS NOT NULL AND NEW.cost_amount>=0 THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Invoice lines are immutable; only the posting routine can set the stock cost on a draft line';
  END IF;
  IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Unsupported invoice line operation'; END IF;
  IF NEW.cost_amount IS NOT NULL THEN RAISE EXCEPTION 'Stock cost is calculated by the server when the invoice is posted'; END IF;
  SELECT business_id,status INTO v_business_id,v_status FROM public.invoices WHERE id=NEW.invoice_id;
  IF NOT FOUND OR v_business_id<>NEW.business_id THEN
    RAISE EXCEPTION 'Invoice line must belong to the same business as its invoice';
  END IF;
  IF v_status<>'draft' THEN RAISE EXCEPTION 'Cannot add lines to a non-draft invoice'; END IF;
  IF NEW.item_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.items WHERE id=NEW.item_id AND business_id=NEW.business_id
  ) THEN RAISE EXCEPTION 'Item does not belong to this business'; END IF;
  IF NEW.original_invoice_line_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.invoice_lines source_line
    JOIN public.invoices source_invoice ON source_invoice.id=source_line.invoice_id
    WHERE source_line.id=NEW.original_invoice_line_id AND source_invoice.business_id=NEW.business_id
  ) THEN RAISE EXCEPTION 'Original invoice line does not belong to this business'; END IF;
  v_expected_taxable:=round(NEW.quantity*NEW.rate,2)-NEW.discount_amount;
  v_expected_vat:=round(v_expected_taxable*NEW.vat_rate/100,2);
  IF NEW.taxable_amount<>v_expected_taxable OR NEW.vat_amount<>v_expected_vat
     OR NEW.line_total<>v_expected_taxable+v_expected_vat THEN
    RAISE EXCEPTION 'Invoice line totals are invalid';
  END IF;
  RETURN NEW;
END;
$function$

