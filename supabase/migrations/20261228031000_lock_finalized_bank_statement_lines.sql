DROP POLICY IF EXISTS bank_statement_lines_delete ON public.bank_statement_lines;
CREATE POLICY bank_statement_lines_delete ON public.bank_statement_lines
FOR DELETE TO authenticated
USING (
  private.has_business_role(business_id,ARRAY['owner','admin','accountant'])
  AND EXISTS (
    SELECT 1 FROM public.bank_reconciliations r
    WHERE r.id=bank_statement_lines.reconciliation_id
      AND r.business_id=bank_statement_lines.business_id
      AND r.status='draft'
  )
);
