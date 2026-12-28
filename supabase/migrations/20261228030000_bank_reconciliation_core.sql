CREATE TABLE IF NOT EXISTS public.bank_reconciliations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  statement_start date NOT NULL,
  statement_end date NOT NULL,
  opening_balance numeric(20,2) NOT NULL DEFAULT 0,
  closing_balance numeric(20,2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','reconciled')),
  notes text,
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (statement_end >= statement_start),
  UNIQUE (business_id,account_id,statement_start,statement_end)
);
CREATE TABLE IF NOT EXISTS public.bank_statement_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  reconciliation_id uuid NOT NULL REFERENCES public.bank_reconciliations(id) ON DELETE CASCADE,
  transaction_date date NOT NULL,
  description text NOT NULL,
  reference text,
  debit numeric(20,2) NOT NULL DEFAULT 0 CHECK (debit >= 0),
  credit numeric(20,2) NOT NULL DEFAULT 0 CHECK (credit >= 0),
  matched_voucher_line_id uuid REFERENCES public.voucher_lines(id) ON DELETE RESTRICT,
  match_status text NOT NULL DEFAULT 'unmatched' CHECK (match_status IN ('unmatched','matched','ignored')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0))
);
CREATE INDEX IF NOT EXISTS bank_reconciliations_business_account_idx ON public.bank_reconciliations(business_id,account_id,statement_end DESC);
CREATE INDEX IF NOT EXISTS bank_statement_lines_reconciliation_idx ON public.bank_statement_lines(reconciliation_id,transaction_date);
CREATE UNIQUE INDEX IF NOT EXISTS bank_statement_lines_unique_voucher_match_idx ON public.bank_statement_lines(matched_voucher_line_id) WHERE matched_voucher_line_id IS NOT NULL;
ALTER TABLE public.bank_reconciliations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_statement_lines ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bank_reconciliations,public.bank_statement_lines FROM anon;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.bank_reconciliations,public.bank_statement_lines TO authenticated;
CREATE POLICY bank_reconciliations_read ON public.bank_reconciliations FOR SELECT TO authenticated USING (private.has_business_role(business_id,ARRAY['owner','admin','accountant','staff','viewer']));
CREATE POLICY bank_reconciliations_insert ON public.bank_reconciliations FOR INSERT TO authenticated WITH CHECK (private.has_business_role(business_id,ARRAY['owner','admin','accountant']) AND created_by=(select auth.uid()));
CREATE POLICY bank_reconciliations_update ON public.bank_reconciliations FOR UPDATE TO authenticated USING (private.has_business_role(business_id,ARRAY['owner','admin','accountant'])) WITH CHECK (private.has_business_role(business_id,ARRAY['owner','admin','accountant']));
CREATE POLICY bank_reconciliations_delete ON public.bank_reconciliations FOR DELETE TO authenticated USING (status='draft' AND private.has_business_role(business_id,ARRAY['owner','admin','accountant']));
CREATE POLICY bank_statement_lines_read ON public.bank_statement_lines FOR SELECT TO authenticated USING (private.has_business_role(business_id,ARRAY['owner','admin','accountant','staff','viewer']));
CREATE POLICY bank_statement_lines_insert ON public.bank_statement_lines FOR INSERT TO authenticated WITH CHECK (private.has_business_role(business_id,ARRAY['owner','admin','accountant']));
CREATE POLICY bank_statement_lines_update ON public.bank_statement_lines FOR UPDATE TO authenticated USING (private.has_business_role(business_id,ARRAY['owner','admin','accountant'])) WITH CHECK (private.has_business_role(business_id,ARRAY['owner','admin','accountant']));
CREATE POLICY bank_statement_lines_delete ON public.bank_statement_lines FOR DELETE TO authenticated USING (private.has_business_role(business_id,ARRAY['owner','admin','accountant']));
CREATE OR REPLACE FUNCTION private.validate_bank_statement_line()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=''
AS $$
DECLARE v_rec public.bank_reconciliations%rowtype; v_voucher_status text; v_line_business uuid; v_line_account uuid; v_debit numeric; v_credit numeric;
BEGIN
 SELECT * INTO v_rec FROM public.bank_reconciliations WHERE id=NEW.reconciliation_id AND business_id=NEW.business_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Reconciliation does not belong to this business'; END IF;
 IF v_rec.status<>'draft' THEN RAISE EXCEPTION 'Reconciled statements are locked'; END IF;
 IF NEW.transaction_date<v_rec.statement_start OR NEW.transaction_date>v_rec.statement_end THEN RAISE EXCEPTION 'Statement line date is outside the reconciliation period'; END IF;
 IF NEW.matched_voucher_line_id IS NULL THEN
   IF NEW.match_status='matched' THEN RAISE EXCEPTION 'Matched status requires a voucher line'; END IF;
   RETURN NEW;
 END IF;
 SELECT vl.business_id,vl.account_id,vl.debit,vl.credit,v.status INTO v_line_business,v_line_account,v_debit,v_credit,v_voucher_status
 FROM public.voucher_lines vl JOIN public.vouchers v ON v.id=vl.voucher_id WHERE vl.id=NEW.matched_voucher_line_id;
 IF NOT FOUND OR v_line_business<>NEW.business_id OR v_line_account<>v_rec.account_id OR v_voucher_status<>'posted' THEN RAISE EXCEPTION 'Selected ledger entry is not a posted entry for this bank account'; END IF;
 IF abs(v_debit-NEW.credit)>0.01 OR abs(v_credit-NEW.debit)>0.01 THEN RAISE EXCEPTION 'Statement and ledger amounts do not match'; END IF;
 NEW.match_status:='matched'; RETURN NEW;
END;
$$;
CREATE TRIGGER bank_statement_lines_validate BEFORE INSERT OR UPDATE OF reconciliation_id,business_id,transaction_date,debit,credit,matched_voucher_line_id,match_status ON public.bank_statement_lines FOR EACH ROW EXECUTE FUNCTION private.validate_bank_statement_line();
CREATE OR REPLACE FUNCTION private.validate_bank_reconciliation()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=''
AS $$
DECLARE v_account_business uuid; v_account_type text; v_uid uuid:=(select auth.uid()); v_unmatched_lines integer; v_unmatched_ledger integer; v_ledger numeric(20,2); v_statement numeric(20,2);
BEGIN
 SELECT business_id,account_type INTO v_account_business,v_account_type FROM public.accounts WHERE id=NEW.account_id;
 IF NOT FOUND OR v_account_business<>NEW.business_id OR v_account_type<>'asset' THEN RAISE EXCEPTION 'Choose an asset cash/bank account belonging to this business'; END IF;
 IF TG_OP='INSERT' AND NEW.created_by IS DISTINCT FROM v_uid THEN RAISE EXCEPTION 'Reconciliation creator must be the signed-in user'; END IF;
 IF TG_OP='UPDATE' AND OLD.status='reconciled' THEN RAISE EXCEPTION 'Reconciled statement is immutable'; END IF;
 IF NEW.status='reconciled' THEN
   SELECT count(*) INTO v_unmatched_lines FROM public.bank_statement_lines WHERE reconciliation_id=NEW.id AND match_status NOT IN ('matched','ignored');
   SELECT count(*) INTO v_unmatched_ledger FROM public.voucher_lines vl JOIN public.vouchers v ON v.id=vl.voucher_id
   WHERE vl.business_id=NEW.business_id AND vl.account_id=NEW.account_id AND v.status='posted' AND v.voucher_date BETWEEN NEW.statement_start AND NEW.statement_end
   AND NOT EXISTS(SELECT 1 FROM public.bank_statement_lines bl WHERE bl.reconciliation_id=NEW.id AND bl.matched_voucher_line_id=vl.id);
   IF v_unmatched_lines>0 OR v_unmatched_ledger>0 THEN RAISE EXCEPTION 'Cannot finalize: % statement line(s) and % ledger entry(ies) remain unmatched',v_unmatched_lines,v_unmatched_ledger; END IF;
   SELECT NEW.opening_balance+coalesce(sum(vl.debit-vl.credit),0) INTO v_ledger FROM public.voucher_lines vl JOIN public.vouchers v ON v.id=vl.voucher_id
   WHERE vl.business_id=NEW.business_id AND vl.account_id=NEW.account_id AND v.status='posted' AND v.voucher_date<=NEW.statement_end;
   v_ledger:=v_ledger+coalesce((SELECT CASE WHEN opening_balance_side='credit' THEN -opening_balance ELSE opening_balance END FROM public.accounts WHERE id=NEW.account_id),0)-NEW.opening_balance;
   SELECT NEW.opening_balance+coalesce(sum(credit-debit),0) INTO v_statement FROM public.bank_statement_lines WHERE reconciliation_id=NEW.id;
   IF abs(v_ledger-v_statement)>0.01 OR abs(v_statement-NEW.closing_balance)>0.01 THEN RAISE EXCEPTION 'Closing balance mismatch: ledger %, statement lines %, entered closing %',v_ledger,v_statement,NEW.closing_balance; END IF;
 END IF;
 NEW.updated_at:=now(); RETURN NEW;
END;
$$;
CREATE TRIGGER bank_reconciliations_validate BEFORE INSERT OR UPDATE OF business_id,account_id,statement_start,statement_end,opening_balance,closing_balance,status ON public.bank_reconciliations FOR EACH ROW EXECUTE FUNCTION private.validate_bank_reconciliation();
