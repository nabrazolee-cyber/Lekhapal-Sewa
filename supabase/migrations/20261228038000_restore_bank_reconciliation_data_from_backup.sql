DO $$
DECLARE v_def text;
v_empty text := '  or exists(select 1 from public.stock_movements where business_id=p_target_business_id) then';
v_empty_new text := '  or exists(select 1 from public.stock_movements where business_id=p_target_business_id)' || chr(10) ||
'  or exists(select 1 from public.bank_reconciliations where business_id=p_target_business_id)' || chr(10) ||
'  or exists(select 1 from public.bank_statement_lines where business_id=p_target_business_id) then';
v_map_marker text := ' update public.businesses set';
v_map_insert text := $map$
 for v in select value from jsonb_array_elements(coalesce(p_backup->'bank_reconciliations','[]'::jsonb)) loop
  v_id:=gen_random_uuid();
  insert into pg_temp.lekhapal_restore_map values('bank_reconciliation',(v.value->>'id')::uuid,v_id);
 end loop;
$map$;
v_restore_marker text := ' -- Recompute voucher totals and post only records that were posted in the source archive.';
v_restore_insert text := $restore$
 for v in select value from jsonb_array_elements(coalesce(p_backup->'bank_reconciliations','[]'::jsonb)) loop
  select new_id into v_id from pg_temp.lekhapal_restore_map where kind='bank_reconciliation' and old_id=(v.value->>'id')::uuid;
  select new_id into v_parent from pg_temp.lekhapal_restore_map where kind='account' and old_id=(v.value->>'account_id')::uuid;
  insert into public.bank_reconciliations(id,business_id,account_id,statement_start,statement_end,opening_balance,closing_balance,status,notes,created_by,created_at,updated_at)
  values(v_id,p_target_business_id,v_parent,(v.value->>'statement_start')::date,(v.value->>'statement_end')::date,
   coalesce((v.value->>'opening_balance')::numeric,0),coalesce((v.value->>'closing_balance')::numeric,0),'draft',
   concat(coalesce(v.value->>'notes',''),' [Restored from backup; please re-match and finalize.]'),
   (select auth.uid()),coalesce(nullif(v.value->>'created_at','')::timestamptz,now()),now());
 end loop;
 for v in select value from jsonb_array_elements(coalesce(p_backup->'bank_statement_lines','[]'::jsonb)) loop
  select new_id into v_id from pg_temp.lekhapal_restore_map where kind='bank_reconciliation' and old_id=(v.value->>'reconciliation_id')::uuid;
  insert into public.bank_statement_lines(business_id,reconciliation_id,transaction_date,description,reference,debit,credit,matched_voucher_line_id,match_status,created_at)
  values(p_target_business_id,v_id,(v.value->>'transaction_date')::date,v.value->>'description',nullif(v.value->>'reference',''),
   coalesce((v.value->>'debit')::numeric,0),coalesce((v.value->>'credit')::numeric,0),null,
   case when v.value->>'match_status'='ignored' then 'ignored' else 'unmatched' end,
   coalesce(nullif(v.value->>'created_at','')::timestamptz,now()));
 end loop;
$restore$;
BEGIN
 SELECT pg_get_functiondef('private.restore_business_backup(uuid,jsonb)'::regprocedure) INTO v_def;
 IF position(v_empty in v_def)=0 OR position(v_map_marker in v_def)=0 OR position(v_restore_marker in v_def)=0 THEN
  RAISE EXCEPTION 'Backup restore extension markers not found';
 END IF;
 v_def:=replace(v_def,v_empty,v_empty_new);
 v_def:=replace(v_def,v_map_marker,v_map_insert||chr(10)||v_map_marker);
 v_def:=replace(v_def,v_restore_marker,v_restore_insert||chr(10)||v_restore_marker);
 EXECUTE v_def;
END;
$$;
