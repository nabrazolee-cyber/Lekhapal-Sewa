DO $$
DECLARE v_def text;
v_marker text := ' return jsonb_build_object(''success'',true,''restored_business_id'',p_target_business_id,';
v_insert text := $ins$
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
$ins$;
BEGIN
 SELECT pg_get_functiondef('private.restore_business_backup(uuid,jsonb)'::regprocedure) INTO v_def;
 IF position(v_marker in v_def)=0 THEN RAISE EXCEPTION 'Restore return marker not found'; END IF;
 EXECUTE replace(v_def,v_marker,v_insert||chr(10)||v_marker);
END;
$$;
