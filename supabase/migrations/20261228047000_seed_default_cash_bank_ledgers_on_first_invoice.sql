DO $$
DECLARE v_def text; v_old text; v_new text;
BEGIN
 SELECT pg_get_functiondef('private.post_invoice(uuid)'::regprocedure) INTO v_def;
 v_old:='(v_inv.business_id,''SYS-STOCK-VARIANCE'',''Stock Cost Variance'',''expense'')';
 v_new:=v_old||','||chr(10)||
 '(v_inv.business_id,''SYS-CASH'',''Cash in Hand'',''asset''),'||chr(10)||
 '(v_inv.business_id,''SYS-BANK'',''Bank Account'',''asset'')';
 IF position(v_old in v_def)=0 THEN RAISE EXCEPTION 'Default account seed marker missing'; END IF;
 v_def:=replace(v_def,v_old,v_new);
 EXECUTE v_def;
END;
$$;
