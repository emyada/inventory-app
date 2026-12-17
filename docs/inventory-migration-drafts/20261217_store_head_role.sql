-- New role store_head (หัวหน้าหน้าร้าน): sees every store page, can sell and cancel sales (cancel is recorded:
-- cancelled_by / cancelled_at / reason / store_movements), cannot adjust stock, transfer, return or change settings (those stay admin-only).
-- Edits are guarded in-place replaces of existing function definitions (each must change; each name must have exactly one overload).
GRANT inventory_executor TO postgres WITH SET TRUE, INHERIT FALSE;
GRANT CREATE ON SCHEMA public TO inventory_executor;
ALTER TABLE public.profiles DROP CONSTRAINT profiles_role_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_role_check CHECK (role = ANY (ARRAY['admin'::text,'staff'::text,'purchasing'::text,'store'::text,'store_head'::text]));
-- stock_manage_profile is owned by postgres (service_role only): edit it before switching to inventory_executor
DO $acct$
DECLARE d text; d2 text;
BEGIN
 SELECT pg_get_functiondef(p.oid) INTO STRICT d FROM pg_proc p JOIN pg_namespace s ON s.oid=p.pronamespace WHERE s.nspname='public' AND p.proname='stock_manage_profile';
 d2:=replace(d,'(''admin'',''staff'',''purchasing'',''store'')','(''admin'',''staff'',''purchasing'',''store'',''store_head'')'); IF d2=d THEN RAISE EXCEPTION 'no change stock_manage_profile'; END IF; EXECUTE d2;
END $acct$;
SET LOCAL ROLE inventory_executor;
DO $mig$
DECLARE fn text; d text; d2 text; n int;
BEGIN
 -- 1) ARRAY[...] role lists that contain 'store' also get 'store_head'
 FOREACH fn IN ARRAY ARRAY['inventory_setup_status','inventory_submit_feedback','inventory_store_add_sale_lines','inventory_store_create_sale','inventory_store_set_sale_tag',
   'inventory_store_list_channels','inventory_store_list_main_items','inventory_store_list_order','inventory_store_list_sales','inventory_store_list_stock','inventory_store_list_transfers','inventory_store_report'] LOOP
  SELECT count(*) INTO n FROM pg_proc p JOIN pg_namespace s ON s.oid=p.pronamespace WHERE s.nspname='public' AND p.proname=fn; IF n<>1 THEN RAISE EXCEPTION '% overloads: %',fn,n; END IF;
  SELECT pg_get_functiondef(p.oid) INTO STRICT d FROM pg_proc p JOIN pg_namespace s ON s.oid=p.pronamespace WHERE s.nspname='public' AND p.proname=fn;
  d2:=regexp_replace(d,'ARRAY\[([^\]]*)''store''([^\]]*)\]','ARRAY[\1''store'',''store_head''\2]','g');
  d2:=replace(d2,'public.inv_role()=''store'' AND s.seller_id<>','public.inv_role() IN (''store'',''store_head'') AND s.seller_id<>');
  IF d2=d THEN RAISE EXCEPTION 'no change for %',fn; END IF;
  EXECUTE d2;
 END LOOP;
 -- 2) cancel sale: admin + store_head (store_head may cancel any sale; the cancel is recorded with who/when/why)
 SELECT pg_get_functiondef(p.oid) INTO STRICT d FROM pg_proc p JOIN pg_namespace s ON s.oid=p.pronamespace WHERE s.nspname='public' AND p.proname='inventory_store_cancel_sale';
 d2:=replace(d,'ARRAY[''admin'']','ARRAY[''admin'',''store_head'']'); IF d2=d THEN RAISE EXCEPTION 'no change cancel'; END IF; EXECUTE d2;
 -- 3) list sales also returns who cancelled
 SELECT pg_get_functiondef(p.oid) INTO STRICT d FROM pg_proc p JOIN pg_namespace s ON s.oid=p.pronamespace WHERE s.nspname='public' AND p.proname='inventory_store_list_sales';
 d2:=replace(d,'''cancel_reason'',s.cancel_reason,','''cancel_reason'',s.cancel_reason,''cancelled_by_name'',(SELECT coalesce(nullif(btrim(pr.full_name),''''),pr.username) FROM public.profiles pr WHERE pr.id=s.cancelled_by),');
 IF d2=d THEN RAISE EXCEPTION 'no change list_sales cancelled_by'; END IF; EXECUTE d2;
 -- 4) role validators
 FOREACH fn IN ARRAY ARRAY['inv_role'] LOOP
  SELECT pg_get_functiondef(p.oid) INTO STRICT d FROM pg_proc p JOIN pg_namespace s ON s.oid=p.pronamespace WHERE s.nspname='public' AND p.proname=fn;
  d2:=replace(d,'(''admin'',''staff'',''purchasing'',''store'')','(''admin'',''staff'',''purchasing'',''store'',''store_head'')'); IF d2=d THEN RAISE EXCEPTION 'no change %',fn; END IF; EXECUTE d2;
 END LOOP;
END $mig$;
RESET ROLE;
REVOKE CREATE ON SCHEMA public FROM inventory_executor;
REVOKE SET OPTION FOR inventory_executor FROM postgres;
