DO $$
DECLARE v_def text; v_old text; v_new text;
BEGIN
 SELECT pg_get_functiondef('private.restore_business_backup(uuid,jsonb)'::regprocedure) INTO v_def;
 v_old:=' if exists(select 1 from public.fiscal_years where business_id=p_target_business_id)'||chr(10)||
 '  or exists(select 1 from public.accounts where business_id=p_target_business_id)';
 v_new:=' if exists(select 1 from public.accounts where business_id=p_target_business_id)';
 IF position(v_old in v_def)=0 THEN RAISE EXCEPTION 'Restore fiscal-year emptiness marker missing'; END IF;
 v_def:=replace(v_def,v_old,v_new);
 v_old:='  raise exception ''Restore requires an empty business workspace. Create a new empty business first.'';'||chr(10)||
 ' end if;'||chr(10)||chr(10)||
 ' create temporary table if not exists lekhapal_restore_map';
 v_new:='  raise exception ''Restore requires an empty business workspace. Create a new empty business first.'';'||chr(10)||
 ' end if;'||chr(10)||
 ' if jsonb_array_length(coalesce(p_backup->''fiscal_years'',''[]''::jsonb))=0 then raise exception ''Backup must include at least one fiscal year''; end if;'||chr(10)||
 ' delete from public.fiscal_years where business_id=p_target_business_id;'||chr(10)||chr(10)||
 ' create temporary table if not exists lekhapal_restore_map';
 IF position(v_old in v_def)=0 THEN RAISE EXCEPTION 'Restore fiscal-year reset marker missing'; END IF;
 v_def:=replace(v_def,v_old,v_new);
 EXECUTE v_def;
END;
$$;
