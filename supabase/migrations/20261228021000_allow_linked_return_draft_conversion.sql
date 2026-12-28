-- Permit only controlled conversion of a draft into a linked return invoice.
DO $$
DECLARE v_def text;
v_old text := '  if new.business_id is distinct from old.business_id or' || chr(10) ||
'     new.fiscal_year_id is distinct from old.fiscal_year_id or' || chr(10) ||
'     new.invoice_type is distinct from old.invoice_type or' || chr(10) ||
'     new.invoice_number is distinct from old.invoice_number or' || chr(10) ||
'     new.invoice_date is distinct from old.invoice_date or' || chr(10) ||
'     new.contact_id is distinct from old.contact_id or' || chr(10) ||
'     new.created_by is distinct from old.created_by then' || chr(10) ||
'    raise exception ''Invoice identity cannot be changed'';' || chr(10) ||
'  end if;';
v_new text := '  if new.business_id is distinct from old.business_id or' || chr(10) ||
'     new.fiscal_year_id is distinct from old.fiscal_year_id or' || chr(10) ||
'     new.invoice_date is distinct from old.invoice_date or' || chr(10) ||
'     new.contact_id is distinct from old.contact_id or' || chr(10) ||
'     new.created_by is distinct from old.created_by then' || chr(10) ||
'    raise exception ''Invoice identity cannot be changed'';' || chr(10) ||
'  end if;' || chr(10) ||
'  if new.invoice_type is distinct from old.invoice_type and not (' || chr(10) ||
'     new.original_invoice_id is not null and' || chr(10) ||
'     ((old.invoice_type = ''sales'' and new.invoice_type = ''sales_return'') or' || chr(10) ||
'      (old.invoice_type = ''purchase'' and new.invoice_type = ''purchase_return''))' || chr(10) ||
'  ) then raise exception ''Invoice type cannot be changed except to a linked return''; end if;' || chr(10) ||
'  if new.invoice_number is distinct from old.invoice_number and not (' || chr(10) ||
'     new.original_invoice_id is not null and new.invoice_type in (''sales_return'',''purchase_return'')' || chr(10) ||
'  ) then raise exception ''Invoice number cannot be changed''; end if;';
BEGIN
 SELECT pg_get_functiondef('public.validate_invoice_header()'::regprocedure) INTO v_def;
 IF position(v_old in v_def)=0 THEN RAISE EXCEPTION 'Invoice header identity guard block not found'; END IF;
 EXECUTE replace(v_def,v_old,v_new);
END;
$$;
