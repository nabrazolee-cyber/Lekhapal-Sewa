-- Safe linked sales and purchase returns.
ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS original_invoice_id uuid
  REFERENCES public.invoices(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS invoices_original_invoice_id_idx
  ON public.invoices(original_invoice_id)
  WHERE original_invoice_id IS NOT NULL;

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
    IF NEW.original_invoice_id IS NOT NULL THEN
      RAISE EXCEPTION 'Only return invoices can reference an original invoice';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.original_invoice_id IS NULL THEN
    RAISE EXCEPTION 'Select the original posted invoice for this return';
  END IF;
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
    FOR v_line IN SELECT item_id,sum(quantity)::numeric(20,4) quantity
      FROM public.invoice_lines WHERE invoice_id=NEW.id GROUP BY item_id
    LOOP
      IF v_line.item_id IS NULL THEN RAISE EXCEPTION 'Return lines must be linked to an item from the original invoice'; END IF;
      SELECT coalesce(sum(quantity),0) INTO v_original_qty FROM public.invoice_lines
       WHERE invoice_id=v_original.id AND item_id=v_line.item_id;
      IF v_original_qty=0 THEN RAISE EXCEPTION 'Returned item is not present in the original invoice'; END IF;
      SELECT coalesce(sum(rl.quantity),0) INTO v_returned_qty
       FROM public.invoices ri JOIN public.invoice_lines rl ON rl.invoice_id=ri.id
       WHERE ri.original_invoice_id=v_original.id AND ri.invoice_type=NEW.invoice_type
         AND ri.status='posted' AND ri.id<>NEW.id AND rl.item_id=v_line.item_id;
      IF v_returned_qty+v_line.quantity>v_original_qty THEN
        RAISE EXCEPTION 'Return quantity exceeds original invoice quantity (original %, already returned %, this return %)',
          v_original_qty,v_returned_qty,v_line.quantity;
      END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS invoices_validate_return ON public.invoices;
CREATE TRIGGER invoices_validate_return
BEFORE INSERT OR UPDATE OF invoice_type,original_invoice_id,business_id,contact_id,invoice_date,status
ON public.invoices FOR EACH ROW EXECUTE FUNCTION private.validate_invoice_return();

CREATE OR REPLACE FUNCTION public.create_invoice_return_draft(
  p_business_id uuid,p_fiscal_year_id uuid,p_invoice_type text,p_invoice_date date,
  p_contact_id uuid,p_narration text,p_lines jsonb,p_original_invoice_id uuid
)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=''
AS $$
DECLARE v_id uuid; v_base_type text; v_number text;
BEGIN
  IF p_invoice_type NOT IN ('sales_return','purchase_return') THEN RAISE EXCEPTION 'Invalid return invoice type'; END IF;
  IF NOT public.is_business_member(p_business_id) THEN RAISE EXCEPTION 'You are not a member of this business'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.invoices oi WHERE oi.id=p_original_invoice_id
    AND oi.business_id=p_business_id AND oi.contact_id IS NOT DISTINCT FROM p_contact_id
    AND oi.status='posted'
    AND oi.invoice_type=CASE p_invoice_type WHEN 'sales_return' THEN 'sales' ELSE 'purchase' END
    AND p_invoice_date>=oi.invoice_date) THEN
    RAISE EXCEPTION 'Choose a matching posted original invoice';
  END IF;
  v_base_type:=CASE p_invoice_type WHEN 'sales_return' THEN 'sales' ELSE 'purchase' END;
  v_id:=public.create_invoice_draft(p_business_id,p_fiscal_year_id,v_base_type,
    'RETURN-TMP-'||gen_random_uuid()::text,p_invoice_date,p_contact_id,p_narration,p_lines);
  v_number:=public.reserve_invoice_number(p_business_id,p_invoice_type);
  UPDATE public.invoices SET invoice_type=p_invoice_type,invoice_number=v_number,
    original_invoice_id=p_original_invoice_id
    WHERE id=v_id AND business_id=p_business_id AND status='draft';
  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_invoice_return_draft(uuid,uuid,text,date,uuid,text,jsonb,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.create_invoice_return_draft(uuid,uuid,text,date,uuid,text,jsonb,uuid) TO authenticated;

DO $$
DECLARE v_def text;
  v_old text := 'v_cost:=round(v_line.quantity*v_line.purchase_rate,2);' || chr(10) ||
                '    v_unit_cost:=round(v_line.purchase_rate,6);';
  v_new text := 'select case when coalesce(sum(sm.quantity_out),0)>0 then round((sum(sm.quantity_out*sm.unit_cost)/sum(sm.quantity_out))*v_line.quantity,2) else 0 end' || chr(10) ||
                '    into v_cost from public.stock_movements sm' || chr(10) ||
                '    where sm.invoice_id=v_inv.original_invoice_id and sm.item_id=v_line.item_id and sm.movement_type=''sale'';' || chr(10) ||
                '    if v_cost<=0 then raise exception ''Original sale stock cost not found for returned item''; end if;' || chr(10) ||
                '    v_unit_cost:=round(v_cost/v_line.quantity,6);';
BEGIN
  SELECT pg_get_functiondef('private.post_invoice(uuid)'::regprocedure) INTO v_def;
  IF position(v_old in v_def)=0 THEN RAISE EXCEPTION 'Expected sales-return costing block not found'; END IF;
  EXECUTE replace(v_def,v_old,v_new);
END;
$$;
