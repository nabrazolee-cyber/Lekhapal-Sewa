CREATE OR REPLACE FUNCTION public.validate_invoice_line()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_business_id uuid;
  v_status text;
  v_expected_taxable numeric(20,2);
  v_expected_vat numeric(20,2);
BEGIN
  IF TG_OP='UPDATE' THEN
    SELECT status INTO v_status FROM public.invoices WHERE id=OLD.invoice_id;
    IF current_user='postgres' AND v_status='draft'
       AND (to_jsonb(NEW)-'cost_amount')=(to_jsonb(OLD)-'cost_amount')
       AND OLD.cost_amount IS NULL AND NEW.cost_amount IS NOT NULL AND NEW.cost_amount>=0 THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Invoice lines are immutable; only the posting routine can set the stock cost on a draft line';
  END IF;
  IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Unsupported invoice line operation'; END IF;
  IF NEW.cost_amount IS NOT NULL THEN RAISE EXCEPTION 'Stock cost is calculated by the server when the invoice is posted'; END IF;
  SELECT business_id,status INTO v_business_id,v_status FROM public.invoices WHERE id=NEW.invoice_id;
  IF NOT FOUND OR v_business_id<>NEW.business_id THEN
    RAISE EXCEPTION 'Invoice line must belong to the same business as its invoice';
  END IF;
  IF v_status<>'draft' THEN RAISE EXCEPTION 'Cannot add lines to a non-draft invoice'; END IF;
  IF NEW.item_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.items WHERE id=NEW.item_id AND business_id=NEW.business_id
  ) THEN RAISE EXCEPTION 'Item does not belong to this business'; END IF;
  IF NEW.original_invoice_line_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.invoice_lines source_line
    JOIN public.invoices source_invoice ON source_invoice.id=source_line.invoice_id
    WHERE source_line.id=NEW.original_invoice_line_id AND source_invoice.business_id=NEW.business_id
  ) THEN RAISE EXCEPTION 'Original invoice line does not belong to this business'; END IF;
  v_expected_taxable:=round(NEW.quantity*NEW.rate,2)-NEW.discount_amount;
  v_expected_vat:=round(v_expected_taxable*NEW.vat_rate/100,2);
  IF NEW.taxable_amount<>v_expected_taxable OR NEW.vat_amount<>v_expected_vat
     OR NEW.line_total<>v_expected_taxable+v_expected_vat THEN
    RAISE EXCEPTION 'Invoice line totals are invalid';
  END IF;
  RETURN NEW;
END;
$function$

