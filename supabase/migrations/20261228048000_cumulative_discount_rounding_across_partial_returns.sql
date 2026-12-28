CREATE OR REPLACE FUNCTION private.validate_invoice_return()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_original public.invoices%rowtype;
  v_line record;
  v_original_qty numeric(20,4);
  v_original_discount numeric(20,2);
  v_returned_qty numeric(20,4);
  v_returned_discount numeric(20,2);
  v_expected_discount numeric(20,2);
  v_expected_type text;
BEGIN
  IF NEW.invoice_type NOT IN ('sales_return','purchase_return') THEN
    IF NEW.original_invoice_id IS NOT NULL THEN RAISE EXCEPTION 'Only return invoices can reference an original invoice'; END IF;
    RETURN NEW;
  END IF;
  IF NEW.original_invoice_id IS NULL THEN RAISE EXCEPTION 'Select the original posted invoice for this return'; END IF;
  SELECT * INTO v_original FROM public.invoices WHERE id=NEW.original_invoice_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Original invoice not found'; END IF;
  v_expected_type:=CASE NEW.invoice_type WHEN 'sales_return' THEN 'sales' ELSE 'purchase' END;
  IF v_original.invoice_type<>v_expected_type OR v_original.status<>'posted'
     OR v_original.business_id<>NEW.business_id
     OR v_original.contact_id IS DISTINCT FROM NEW.contact_id
     OR NEW.invoice_date<v_original.invoice_date THEN
    RAISE EXCEPTION 'Original invoice must be a posted matching invoice for the same party and business';
  END IF;
  IF NEW.status='posted' THEN
    FOR v_line IN
      SELECT original_invoice_line_id,sum(quantity)::numeric(20,4) AS quantity,
             sum(discount_amount)::numeric(20,2) AS discount_amount
      FROM public.invoice_lines WHERE invoice_id=NEW.id
      GROUP BY original_invoice_line_id
    LOOP
      IF v_line.original_invoice_line_id IS NULL THEN
        RAISE EXCEPTION 'Each return line must reference its exact original invoice line';
      END IF;
      SELECT quantity,discount_amount INTO v_original_qty,v_original_discount
      FROM public.invoice_lines
      WHERE id=v_line.original_invoice_line_id AND invoice_id=v_original.id;
      IF NOT FOUND THEN RAISE EXCEPTION 'Return line does not belong to the selected original invoice'; END IF;
      IF EXISTS (
        SELECT 1 FROM public.invoice_lines rl
        JOIN public.invoice_lines ol ON ol.id=rl.original_invoice_line_id
        WHERE rl.invoice_id=NEW.id AND rl.original_invoice_line_id=v_line.original_invoice_line_id
          AND (rl.item_id IS DISTINCT FROM ol.item_id OR rl.unit<>ol.unit
            OR abs(rl.rate-ol.rate)>0.0001 OR abs(rl.vat_rate-ol.vat_rate)>0.0001)
      ) THEN
        RAISE EXCEPTION 'Return price, VAT and unit must match the selected original invoice line';
      END IF;
      SELECT coalesce(sum(rl.quantity),0),coalesce(sum(rl.discount_amount),0)
      INTO v_returned_qty,v_returned_discount
      FROM public.invoices ri JOIN public.invoice_lines rl ON rl.invoice_id=ri.id
      WHERE ri.original_invoice_id=v_original.id AND ri.invoice_type=NEW.invoice_type
        AND ri.status='posted' AND ri.id<>NEW.id
        AND rl.original_invoice_line_id=v_line.original_invoice_line_id;
      v_expected_discount:=round(v_original_discount*(v_returned_qty+v_line.quantity)/nullif(v_original_qty,0),2)-v_returned_discount;
      IF abs(v_line.discount_amount-v_expected_discount)>0.01 THEN
        RAISE EXCEPTION 'Return discount does not match the remaining proportional discount (expected %, received %)',
          v_expected_discount,v_line.discount_amount;
      END IF;
      IF v_returned_qty+v_line.quantity>v_original_qty THEN
        RAISE EXCEPTION 'Return quantity exceeds original invoice line quantity (original %, already returned %, this return %)',
          v_original_qty,v_returned_qty,v_line.quantity;
      END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$;
