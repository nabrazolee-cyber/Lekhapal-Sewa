-- Permit cancellation of drafts only when a reason is supplied.
do $migration$
declare v_def text;
begin
  v_def := pg_get_functiondef('public.validate_invoice_header()'::regprocedure);
  if position('elsif new.status = ''cancelled''' in v_def) = 0 then
    v_def := replace(
      v_def,
      '  elsif new.status <> ''draft'' then' || chr(10) || '    raise exception ''Unsupported invoice status transition'';',
      '  elsif new.status = ''cancelled'' then' || chr(10) ||
      '    if nullif(btrim(new.cancellation_reason), '''') is null then raise exception ''Cancellation reason is required''; end if;' || chr(10) ||
      '  elsif new.status <> ''draft'' then' || chr(10) ||
      '    raise exception ''Unsupported invoice status transition'';'
    );
    if position('elsif new.status = ''cancelled''' in v_def) = 0 then
      raise exception 'Could not safely patch invoice status validation';
    end if;
    execute v_def;
  end if;
end;
$migration$;

create or replace function public.cancel_invoice_draft(p_invoice_id uuid,p_reason text)
returns uuid language plpgsql security invoker set search_path = ''
as $function$
declare v_business_id uuid; v_status text;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if nullif(btrim(p_reason),'') is null then raise exception 'Cancellation reason is required'; end if;
  select business_id,status into v_business_id,v_status from public.invoices where id=p_invoice_id;
  if not found then raise exception 'Invoice not found'; end if;
  if not private.has_business_role(v_business_id,array['owner','admin','accountant']) then
    raise exception 'You do not have permission to cancel this invoice';
  end if;
  if v_status <> 'draft' then raise exception 'Only draft invoices can be cancelled; use a linked credit note for posted invoices'; end if;
  update public.invoices set status='cancelled',cancellation_reason=btrim(p_reason)
  where id=p_invoice_id and status='draft';
  if not found then raise exception 'Invoice could not be cancelled'; end if;
  return p_invoice_id;
end;
$function$;
revoke all on function public.cancel_invoice_draft(uuid,text) from public,anon;
grant execute on function public.cancel_invoice_draft(uuid,text) to authenticated;
