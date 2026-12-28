CREATE INDEX IF NOT EXISTS invoice_lines_original_invoice_line_id_idx
ON public.invoice_lines(original_invoice_line_id)
WHERE original_invoice_line_id IS NOT NULL;
