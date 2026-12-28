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
  v_returned_qty numeric(20,4);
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
    IF EXISTS (
      SELECT 1 FROM public.invoice_lines rl
      WHERE rl.invoice_id=NEW.id AND NOT EXISTS (
        SELECT 1 FROM public.invoice_lines ol
        WHERE ol.invoice_id=v_original.id AND ol.item_id=rl.item_id AND ol.unit=rl.unit
          AND abs(ol.rate-rl.rate)<=0.0001 AND abs(ol.vat_rate-rl.vat_rate)<=0.0001
          AND abs((ol.discount_amount/NULLIF(ol.quantity,0))-(rl.discount_amount/NULLIF(rl.quantity,0)))<=0.01
      )
    ) THEN RAISE EXCEPTION 'Return price, discount, VAT and unit must match the original invoice line'; END IF;
    FOR v_line IN SELECT item_id,sum(quantity)::numeric(20,4) AS quantity FROM public.invoice_lines WHERE invoice_id=NEW.id GROUP BY item_id LOOP
      IF v_line.item_id IS NULL THEN RAISE EXCEPTION 'Return lines must be linked to an item from the original invoice'; END IF;
      SELECT coalesce(sum(quantity),0) INTO v_original_qty FROM public.invoice_lines WHERE invoice_id=v_original.id AND item_id=v_line.item_id;
      IF v_original_qty=0 THEN RAISE EXCEPTION 'Returned item is not present in the original invoice'; END IF;
      SELECT coalesce(sum(rl.quantity),0) INTO v_returned_qty
      FROM public.invoices ri JOIN public.invoice_lines rl ON rl.invoice_id=ri.id
      WHERE ri.original_invoice_id=v_original.id AND ri.invoice_type=NEW.invoice_type AND ri.status='posted' AND ri.id<>NEW.id AND rl.item_id=v_line.item_id;
      IF v_returned_qty+v_line.quantity>v_original_qty THEN
        RAISE EXCEPTION 'Return quantity exceeds the original invoice quantity for item % (original %, already returned %, this return %)',v_line.item_id,v_original_qty,v_returned_qty,v_line.quantity;
      END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$;
