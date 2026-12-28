DO $$
DECLARE v_def text;
v_old text := $old$
  or exists(select 1 from public.stock_movements where business_id=p_target_business_id)
  or exists(select 1 from public.bank_reconciliations where business_id=p_target_business_id)
  or exists(select 1 from public.bank_statement_lines where business_id=p_target_business_id) then
$old$;
v_new text := $new$
  or exists(select 1 from public.stock_movements where business_id=p_target_business_id)
  or exists(select 1 from public.voucher_lines where business_id=p_target_business_id)
  or exists(select 1 from public.invoice_lines where business_id=p_target_business_id)
  or exists(select 1 from public.vat_monthly_summaries where business_id=p_target_business_id)
  or exists(select 1 from public.bank_reconciliations where business_id=p_target_business_id)
  or exists(select 1 from public.bank_statement_lines where business_id=p_target_business_id) then
$new$;
v_arrays_old text := $old$
  or coalesce(jsonb_typeof(p_backup->'stock_movements'),'')<>'array' then
$old$;
v_arrays_new text := $new$
  or coalesce(jsonb_typeof(p_backup->'stock_movements'),'')<>'array'
  or (p_backup ? 'vat_monthly_summaries' and jsonb_typeof(p_backup->'vat_monthly_summaries')<>'array')
  or (p_backup ? 'bank_reconciliations' and jsonb_typeof(p_backup->'bank_reconciliations')<>'array')
  or (p_backup ? 'bank_statement_lines' and jsonb_typeof(p_backup->'bank_statement_lines')<>'array') then
$new$;
BEGIN
 SELECT pg_get_functiondef('private.restore_business_backup(uuid,jsonb)'::regprocedure) INTO v_def;
 IF position(v_old in v_def)=0 OR position(v_arrays_old in v_def)=0 THEN
  RAISE EXCEPTION 'Restore validation markers not found';
 END IF;
 v_def:=replace(v_def,v_old,v_new);
 v_def:=replace(v_def,v_arrays_old,v_arrays_new);
 EXECUTE v_def;
END;
$$;