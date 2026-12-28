CREATE INDEX IF NOT EXISTS bank_reconciliations_account_id_idx ON public.bank_reconciliations(account_id);
CREATE INDEX IF NOT EXISTS bank_reconciliations_created_by_idx ON public.bank_reconciliations(created_by);
CREATE INDEX IF NOT EXISTS bank_statement_lines_business_id_idx ON public.bank_statement_lines(business_id);
