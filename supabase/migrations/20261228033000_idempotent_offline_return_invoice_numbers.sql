CREATE OR REPLACE FUNCTION public.create_invoice_return_draft(
  p_business_id uuid,p_fiscal_year_id uuid,p_invoice_type text,p_invoice_number text,
  p_invoice_date date,p_contact_id uuid,p_narration text,p_lines jsonb,p_original_invoice_id uuid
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
  v_number:=coalesce(nullif(trim(p_invoice_number),''),public.reserve_invoice_number(p_business_id,p_invoice_type));
  UPDATE public.invoices SET invoice_type=p_invoice_type,invoice_number=v_number,
    original_invoice_id=p_original_invoice_id
    WHERE id=v_id AND business_id=p_business_id AND status='draft';
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.create_invoice_return_draft(uuid,uuid,text,text,date,uuid,text,jsonb,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.create_invoice_return_draft(uuid,uuid,text,text,date,uuid,text,jsonb,uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.create_invoice_return_draft(
  p_business_id uuid,p_fiscal_year_id uuid,p_invoice_type text,p_invoice_date date,
  p_contact_id uuid,p_narration text,p_lines jsonb,p_original_invoice_id uuid
)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path=''
AS $$
  SELECT public.create_invoice_return_draft(
    p_business_id,p_fiscal_year_id,p_invoice_type,'',p_invoice_date,p_contact_id,p_narration,p_lines,p_original_invoice_id
  );
$$;
REVOKE ALL ON FUNCTION public.create_invoice_return_draft(uuid,uuid,text,date,uuid,text,jsonb,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.create_invoice_return_draft(uuid,uuid,text,date,uuid,text,jsonb,uuid) TO authenticated;
