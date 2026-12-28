-- Keep print tracking separate from immutable posted invoice rows.
create or replace function public.record_invoice_print(p_invoice_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_invoice public.invoices%rowtype;
  v_count integer;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into v_invoice from public.invoices where id=p_invoice_id;
  if not found then raise exception 'Invoice not found'; end if;
  if not public.is_business_member(v_invoice.business_id) then
    raise exception 'You are not a member of this business';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_invoice_id::text,0));
  select count(*)::integer + 1 into v_count
  from public.invoice_audit_log
  where invoice_id=p_invoice_id and action='PRINT';
  insert into public.invoice_audit_log(
    business_id,invoice_id,invoice_number,action,actor_id,metadata
  ) values (
    v_invoice.business_id,v_invoice.id,v_invoice.invoice_number,'PRINT',auth.uid(),
    jsonb_build_object('print_number',v_count,'copy_of_original',v_count>1)
  );
  return v_count;
end;
$function$;
revoke all on function public.record_invoice_print(uuid) from public, anon;
grant execute on function public.record_invoice_print(uuid) to authenticated;
