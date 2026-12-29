-- Performance and RLS policy hardening for Lekhapal Sewa.
-- These indexes cover foreign keys identified by Supabase database advisors.
create index if not exists invoice_number_counters_fiscal_year_idx
  on private.invoice_number_counters(fiscal_year_id);
create index if not exists invoice_audit_log_actor_id_idx
  on public.invoice_audit_log(actor_id);
create index if not exists invoices_cancelled_by_idx
  on public.invoices(cancelled_by);
create index if not exists sales_document_lines_business_id_idx
  on public.sales_document_lines(business_id);
create index if not exists sales_document_lines_item_id_idx
  on public.sales_document_lines(item_id);
create index if not exists sales_documents_contact_id_idx
  on public.sales_documents(contact_id);
create index if not exists sales_documents_created_by_idx
  on public.sales_documents(created_by);
create index if not exists sales_documents_fiscal_year_id_idx
  on public.sales_documents(fiscal_year_id);
create index if not exists sales_documents_invoice_id_idx
  on public.sales_documents(invoice_id);

-- Evaluate auth.uid() once per statement instead of once per candidate row.
alter policy sales_documents_insert on public.sales_documents
with check (
  private.has_business_role(business_id, array['owner','admin','accountant','staff'])
  and created_by = (select auth.uid())
);
