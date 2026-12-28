create table public.vat_monthly_summaries (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  bs_year integer not null check (bs_year between 1970 and 2200),
  bs_month integer not null check (bs_month between 1 and 12),
  ad_start_date date not null,
  ad_end_date date not null,
  taxable_sales numeric(18,2) not null default 0,
  output_vat numeric(18,2) not null default 0,
  taxable_purchases numeric(18,2) not null default 0,
  input_vat numeric(18,2) not null default 0,
  net_vat numeric(18,2) not null default 0,
  invoice_count integer not null default 0 check (invoice_count >= 0),
  invoice_details jsonb not null default '[]'::jsonb check (jsonb_typeof(invoice_details) = 'array'),
  created_by uuid not null default auth.uid() references auth.users(id),
  generated_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint vat_monthly_summaries_business_period_key unique (business_id, bs_year, bs_month),
  constraint vat_monthly_summaries_date_range_check check (ad_start_date <= ad_end_date)
);

create index vat_monthly_summaries_business_period_idx
  on public.vat_monthly_summaries (business_id, bs_year desc, bs_month desc);

alter table public.vat_monthly_summaries enable row level security;
revoke all on table public.vat_monthly_summaries from anon, authenticated;
grant select, insert, update on table public.vat_monthly_summaries to authenticated;

create policy vat_monthly_summaries_read
  on public.vat_monthly_summaries for select
  to authenticated
  using (private.has_business_role(business_id, array['owner','admin','accountant','staff','viewer']));

create policy vat_monthly_summaries_insert
  on public.vat_monthly_summaries for insert
  to authenticated
  with check (
    private.has_business_role(business_id, array['owner','admin','accountant'])
    and created_by = (select auth.uid())
  );

create policy vat_monthly_summaries_update
  on public.vat_monthly_summaries for update
  to authenticated
  using (private.has_business_role(business_id, array['owner','admin','accountant']))
  with check (private.has_business_role(business_id, array['owner','admin','accountant']));
