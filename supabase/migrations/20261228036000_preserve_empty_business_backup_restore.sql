CREATE OR REPLACE FUNCTION public.add_business_owner_membership()
RETURNS trigger LANGUAGE plpgsql SET search_path=''
AS $$
BEGIN
  INSERT INTO public.business_members(business_id,user_id,role)
  VALUES(NEW.id,NEW.owner_id,'owner');
  RETURN NEW;
END;
$$;
