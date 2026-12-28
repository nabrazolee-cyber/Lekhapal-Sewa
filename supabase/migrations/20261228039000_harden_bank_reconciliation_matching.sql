CREATE UNIQUE INDEX IF NOT EXISTS bank_statement_lines_unique_ledger_match
ON public.bank_statement_lines(matched_voucher_line_id)
WHERE matched_voucher_line_id IS NOT NULL;

CREATE OR REPLACE FUNCTION private.validate_bank_reconciliation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_account_business uuid;
  v_account_type text;
  v_uid uuid := (select auth.uid());
  v_unmatched_lines integer;
  v_unmatched_ledger integer;
  v_ledger numeric(20,2);
  v_statement numeric(20,2);
  v_account_opening numeric(20,2);
BEGIN
  SELECT business_id,account_type INTO v_account_business,v_account_type
  FROM public.accounts WHERE id=NEW.account_id;
  IF NOT FOUND OR v_account_business<>NEW.business_id OR v_account_type<>'asset' THEN
    RAISE EXCEPTION 'Choose an asset cash/bank account belonging to this business';
  END IF;
  IF NEW.statement_start>NEW.statement_end THEN
    RAISE EXCEPTION 'Statement start date must be on or before statement end date';
  END IF;
  IF NEW.opening_balance<0 OR NEW.closing_balance<0 THEN
    RAISE EXCEPTION 'Statement balances cannot be negative';
  END IF;
  IF TG_OP='INSERT' THEN
    IF NEW.created_by IS DISTINCT FROM v_uid THEN
      RAISE EXCEPTION 'Reconciliation creator must be the signed-in user';
    END IF;
    IF NEW.status<>'draft' THEN
      RAISE EXCEPTION 'New bank reconciliations must start as draft';
    END IF;
  END IF;
  IF TG_OP='UPDATE' AND OLD.status='reconciled' THEN
    RAISE EXCEPTION 'Reconciled statement is immutable';
  END IF;
  IF TG_OP='UPDATE' AND
     (NEW.business_id IS DISTINCT FROM OLD.business_id OR NEW.account_id IS DISTINCT FROM OLD.account_id
      OR NEW.statement_start IS DISTINCT FROM OLD.statement_start OR NEW.statement_end IS DISTINCT FROM OLD.statement_end)
     AND EXISTS(SELECT 1 FROM public.bank_statement_lines WHERE reconciliation_id=OLD.id) THEN
    RAISE EXCEPTION 'Cannot change reconciliation account or dates after statement lines are added';
  END IF;
  IF NEW.status='reconciled' THEN
    SELECT count(*) INTO v_unmatched_lines
    FROM public.bank_statement_lines
    WHERE reconciliation_id=NEW.id AND match_status NOT IN ('matched','ignored');
    SELECT count(*) INTO v_unmatched_ledger
    FROM public.voucher_lines vl
    JOIN public.vouchers v ON v.id=vl.voucher_id
    WHERE vl.business_id=NEW.business_id AND vl.account_id=NEW.account_id
      AND v.status='posted' AND v.voucher_date BETWEEN NEW.statement_start AND NEW.statement_end
      AND NOT EXISTS (
        SELECT 1 FROM public.bank_statement_lines bl
        WHERE bl.reconciliation_id=NEW.id AND bl.matched_voucher_line_id=vl.id
      );
    IF v_unmatched_lines>0 OR v_unmatched_ledger>0 THEN
      RAISE EXCEPTION 'Cannot finalize: % bank statement line(s) and % ledger entry(ies) remain unmatched',
        v_unmatched_lines,v_unmatched_ledger;
    END IF;
    SELECT CASE WHEN opening_balance_side='credit' THEN -opening_balance ELSE opening_balance END
    INTO v_account_opening FROM public.accounts WHERE id=NEW.account_id;
    SELECT coalesce(v_account_opening,0)+coalesce(sum(vl.debit-vl.credit),0)
    INTO v_ledger
    FROM public.voucher_lines vl
    JOIN public.vouchers v ON v.id=vl.voucher_id
    WHERE vl.business_id=NEW.business_id AND vl.account_id=NEW.account_id
      AND v.status='posted' AND v.voucher_date<=NEW.statement_end;
    SELECT NEW.opening_balance+coalesce(sum(credit-debit),0)
    INTO v_statement
    FROM public.bank_statement_lines WHERE reconciliation_id=NEW.id;
    IF abs(v_ledger-v_statement)>0.01 OR abs(v_statement-NEW.closing_balance)>0.01 THEN
      RAISE EXCEPTION 'Closing balance mismatch: ledger %, statement lines %, entered closing %',
        v_ledger,v_statement,NEW.closing_balance;
    END IF;
  END IF;
  NEW.updated_at:=now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.validate_bank_statement_line()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_rec public.bank_reconciliations%rowtype;
  v_voucher_status text;
  v_voucher_date date;
  v_line_business uuid;
  v_line_account uuid;
  v_debit numeric;
  v_credit numeric;
BEGIN
  SELECT * INTO v_rec
  FROM public.bank_reconciliations
  WHERE id=NEW.reconciliation_id AND business_id=NEW.business_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Reconciliation does not belong to this business'; END IF;
  IF v_rec.status<>'draft' THEN RAISE EXCEPTION 'Reconciled statements are locked'; END IF;
  IF NEW.transaction_date<v_rec.statement_start OR NEW.transaction_date>v_rec.statement_end THEN
    RAISE EXCEPTION 'Statement line date is outside the reconciliation period';
  END IF;
  IF NEW.debit<0 OR NEW.credit<0 OR ((NEW.debit>0)=(NEW.credit>0)) THEN
    RAISE EXCEPTION 'Enter exactly one positive debit or credit amount';
  END IF;
  IF NEW.matched_voucher_line_id IS NULL THEN
    IF NEW.match_status='matched' THEN RAISE EXCEPTION 'Matched status requires a voucher line'; END IF;
    IF NEW.match_status NOT IN ('unmatched','ignored') THEN RAISE EXCEPTION 'Invalid statement match status'; END IF;
    RETURN NEW;
  END IF;
  SELECT vl.business_id,vl.account_id,vl.debit,vl.credit,v.status,v.voucher_date
  INTO v_line_business,v_line_account,v_debit,v_credit,v_voucher_status,v_voucher_date
  FROM public.voucher_lines vl
  JOIN public.vouchers v ON v.id=vl.voucher_id
  WHERE vl.id=NEW.matched_voucher_line_id;
  IF NOT FOUND OR v_line_business<>NEW.business_id OR v_line_account<>v_rec.account_id OR v_voucher_status<>'posted' THEN
    RAISE EXCEPTION 'Selected ledger entry is not a posted entry for this bank account';
  END IF;
  IF v_voucher_date<v_rec.statement_start OR v_voucher_date>v_rec.statement_end THEN
    RAISE EXCEPTION 'Selected ledger entry is outside the reconciliation period';
  END IF;
  IF abs(v_debit-NEW.credit)>0.01 OR abs(v_credit-NEW.debit)>0.01 THEN
    RAISE EXCEPTION 'Statement and ledger amounts do not match';
  END IF;
  NEW.match_status:='matched';
  RETURN NEW;
END;
$$;
