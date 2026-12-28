CREATE OR REPLACE FUNCTION public.add_business_owner_membership()
RETURNS trigger LANGUAGE plpgsql SET search_path=''
AS $$
BEGIN
  INSERT INTO public.business_members(business_id,user_id,role)
  VALUES(NEW.id,NEW.owner_id,'owner');
  INSERT INTO public.accounts(business_id,code,name,account_type,opening_balance,opening_balance_side,is_active)
  SELECT NEW.id,'SYS-CASH','Cash in Hand','asset',0,'debit',true
  WHERE NOT EXISTS(SELECT 1 FROM public.accounts WHERE business_id=NEW.id AND code='SYS-CASH');
  INSERT INTO public.accounts(business_id,code,name,account_type,opening_balance,opening_balance_side,is_active)
  SELECT NEW.id,'SYS-BANK','Bank Account','asset',0,'debit',true
  WHERE NOT EXISTS(SELECT 1 FROM public.accounts WHERE business_id=NEW.id AND code='SYS-BANK');
  RETURN NEW;
END;
$$;
INSERT INTO public.accounts(business_id,code,name,account_type,opening_balance,opening_balance_side,is_active)
SELECT b.id,'SYS-CASH','Cash in Hand','asset',0,'debit',true FROM public.businesses b
WHERE NOT EXISTS(SELECT 1 FROM public.accounts a WHERE a.business_id=b.id AND a.code='SYS-CASH');
INSERT INTO public.accounts(business_id,code,name,account_type,opening_balance,opening_balance_side,is_active)
SELECT b.id,'SYS-BANK','Bank Account','asset',0,'debit',true FROM public.businesses b
WHERE NOT EXISTS(SELECT 1 FROM public.accounts a WHERE a.business_id=b.id AND a.code='SYS-BANK');
