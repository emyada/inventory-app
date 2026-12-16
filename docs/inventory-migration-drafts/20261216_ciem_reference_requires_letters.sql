-- CIEM (Driver and Package) order reference must be 1-6 English letters followed by digits (e.g. NA915).
-- Standalone Package sale (recorded as repair/others) is exempt. Only inventory_create_request_v2 changes (guarded in-place replace).
GRANT inventory_executor TO postgres WITH SET TRUE, INHERIT FALSE;
GRANT CREATE ON SCHEMA public TO inventory_executor;
SET LOCAL ROLE inventory_executor;
DO $mig$
DECLARE d text; d2 text;
 old text := E'lname:=md.name; cat:=md.category; note:='''';';
 new text := old || E'\n   IF md.category=''CIEM'' AND p_work_mode<>''standalone_package'' AND p_order_ref !~ ''^[A-Za-z]{1,6}[0-9]+$'' THEN RAISE EXCEPTION ''CIEM order reference must be 1-6 English letters followed by digits (e.g. NA915)''; END IF;';
BEGIN
 SELECT pg_get_functiondef(p.oid) INTO STRICT d FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname='inventory_create_request_v2';
 IF (length(d)-length(replace(d,old,'')))/length(old)<>1 THEN RAISE EXCEPTION 'expected anchor not found exactly once'; END IF;
 d2:=replace(d,old,new);
 EXECUTE d2;
END $mig$;
RESET ROLE;
REVOKE CREATE ON SCHEMA public FROM inventory_executor;
REVOKE SET OPTION FOR inventory_executor FROM postgres;
