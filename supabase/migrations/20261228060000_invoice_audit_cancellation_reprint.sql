-- Invoice cancellation controls, audit history, and reprint tracking.
alter table public.invoices
  add column if not exists cancellation_reason text,
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancelled_by uuid references auth.users(id),
  add column if not exists reprint_count integer not null default 0 check (reprint_count >= 0);

create table if not exists public.invoice_audit_log (
  id bigint generated always as identity primary key,
  business_id uuid not null references public.businesses(id) on delete cascade,
  invoice_id uuid,
  invoice_number text,
  action text not null check (action in ('INSERT','UPDATE','DELETE','PRINT')),
  actor_id uuid references auth.users(id),
  occurred_at timestamptz not null default now(),
  old_data jsonb,
  new_data jsonb,
  metadata jsonb not null default '{}'::jsonb
);
create index if not exists invoice_audit_log_business_time_idx on public.invoice_audit_log(business_id, occurred_at desc);
create index if not exists invoice_audit_log_invoice_idx on public.invoice_audit_log(invoice_id, occurred_at desc);

alter table public.invoice_audit_log enable row level security;
drop policy if exists "Business members can read invoice audit log" on public.invoice_audit_log;
create policy "Business members can read invoice audit log" on public.invoice_audit_log
  for select to authenticated using (public.is_business_member(business_id));
revoke all on public.invoice_audit_log from anon, authenticated;
grant select on public.invoice_audit_log to authenticated;
revoke all on sequence public.invoice_audit_log_id_seq from anon, authenticated;

create or replace function private.audit_invoice_changes()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare v_row jsonb; v_old jsonb; v_new jsonb; v_business_id uuid; v_invoice_id uuid; v_invoice_number text;
begin
  if tg_op = 'DELETE' then
    v_row := to_jsonb(old); v_old := v_row;
  else
    v_row := to_jsonb(new); v_new := v_row;
    if tg_op = 'UPDATE' then v_old := to_jsonb(old); end if;
  end if;
  v_business_id := (v_row->>'business_id')::uuid;
  v_invoice_id := (v_row->>'id')::uuid;
  v_invoice_number := v_row->>'invoice_number';
  insert into public.invoice_audit_log(business_id,invoice_id,invoice_number,action,actor_id,old_data,new_data)
  values (v_business_id,v_invoice_id,v_invoice_number,tg_op,
    coalesce(auth.uid(),case when tg_op='DELETE' then old.created_by else new.created_by end),v_old,v_new);
  return case when tg_op='DELETE' then old else new end;
end;
$function$;
revoke all on function private.audit_invoice_changes() from public, anon, authenticated;
drop trigger if exists invoices_audit_changes on public.invoices;
create trigger invoices_audit_changes after insert or update or delete on public.invoices
  for each row execute function private.audit_invoice_changes();

create or replace function private.enforce_invoice_cancellation_reason()
returns trigger language plpgsql set search_path = ''
as $function$
begin
  if new.status='cancelled' and old.status is distinct from 'cancelled' then
    if nullif(btrim(new.cancellation_reason),'') is null then raise exception 'Cancellation reason is required'; end if;
    new.cancelled_at := coalesce(new.cancelled_at,now());
    new.cancelled_by := coalesce(new.cancelled_by,auth.uid());
  end if;
  return new;
end;
$function$;
revoke all on function private.enforce_invoice_cancellation_reason() from public, anon, authenticated;
drop trigger if exists invoices_require_cancel_reason on public.invoices;
create trigger invoices_require_cancel_reason before update of status on public.invoices
  for each row execute function private.enforce_invoice_cancellation_reason();

-- This RPC is replaced in the next migration to avoid updating immutable posted invoices.
create or replace function public.record_invoice_print(p_invoice_id uuid)
returns integer language plpgsql security definer set search_path = ''
as $function$
declare v_invoice public.invoices%rowtype; v_count integer;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into v_invoice from public.invoices where id=p_invoice_id for update;
  if not found then raise exception 'Invoice not found'; end if;
  if not public.is_business_member(v_invoice.business_id) then raise exception 'You are not a member of this business'; end if;
  update public.invoices set reprint_count=reprint_count+1 where id=p_invoice_id returning reprint_count into v_count;
  insert into public.invoice_audit_log(business_id,invoice_id,invoice_number,action,actor_id,metadata)
  values(v_invoice.business_id,v_invoice.id,v_invoice.invoice_number,'PRINT',auth.uid(),
    jsonb_build_object('print_number',v_count,'copy_of_original',v_count>1));
  return v_count;
end;
$function$;
revoke all on function public.record_invoice_print(uuid) from public, anon;
grant execute on function public.record_invoice_print(uuid) to authenticated;
