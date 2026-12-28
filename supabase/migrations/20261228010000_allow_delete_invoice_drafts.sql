-- Allow business owners, admins and accountants to delete unposted invoice drafts only.
-- Posted invoices remain immutable and cannot be deleted through the client API.
CREATE POLICY "invoices_delete_drafts"
ON public.invoices
FOR DELETE
TO authenticated
USING (
  status = 'draft'
  AND private.has_business_role(business_id, ARRAY['owner'::text, 'admin'::text, 'accountant'::text])
);
