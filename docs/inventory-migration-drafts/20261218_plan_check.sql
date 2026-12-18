-- "ตรวจกับ Master Plan": a separate copy of order code / model / technician only. No customer data.
-- Adds new objects only; no existing table, function or row is changed.
GRANT inventory_executor TO postgres WITH SET TRUE, INHERIT FALSE;
CREATE SCHEMA plan_check_private AUTHORIZATION inventory_executor;
REVOKE ALL ON SCHEMA plan_check_private FROM PUBLIC;
GRANT CREATE ON SCHEMA public TO inventory_executor;
SET LOCAL ROLE inventory_executor;
CREATE TABLE plan_check_private.orders(
 category text NOT NULL, code text NOT NULL CHECK(code ~ '^[A-Z]{1,6}[0-9]{1,6}$'), number integer NOT NULL,
 model text NOT NULL DEFAULT '', technician text NOT NULL DEFAULT '', PRIMARY KEY(category,code));
CREATE INDEX plan_check_orders_number ON plan_check_private.orders(category,number);
CREATE TABLE plan_check_private.sync(category text PRIMARY KEY, synced_at timestamptz NOT NULL, row_count integer NOT NULL);
-- Only the SHA-256 of the sender key is stored.
CREATE TABLE plan_check_private.sender_key(key_hash bytea PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE plan_check_private.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE plan_check_private.sync ENABLE ROW LEVEL SECURITY;
ALTER TABLE plan_check_private.sender_key ENABLE ROW LEVEL SECURITY;

-- Called by the mirror sheet. The key can do one thing: replace this copy.
-- p_rows = [[code, model, technician], ...]
CREATE FUNCTION public.plan_check_receive(p_key text, p_category text, p_rows jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $f$
DECLARE n integer; prior integer;
BEGIN
 IF p_key IS NULL OR length(p_key)<32 OR NOT EXISTS(SELECT 1 FROM plan_check_private.sender_key k
   WHERE k.key_hash=pg_catalog.sha256(convert_to(p_key,'UTF8'))) THEN RAISE EXCEPTION 'Permission denied'; END IF;
 IF p_category IS DISTINCT FROM 'Sleepplug' THEN RAISE EXCEPTION 'Unsupported category'; END IF;
 IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rows) NOT BETWEEN 1 AND 50000 THEN RAISE EXCEPTION 'Invalid rows'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_rows) r WHERE jsonb_typeof(r) IS DISTINCT FROM 'array' OR jsonb_array_length(r)<>3
   OR coalesce(r->>0,'') !~ '^[A-Z]{1,6}[0-9]{1,6}$' OR length(coalesce(r->>1,''))>40 OR length(coalesce(r->>2,''))>40)
 THEN RAISE EXCEPTION 'Invalid row content'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(72402,1);
 SELECT count(DISTINCT r->>0) INTO n FROM jsonb_array_elements(p_rows) r;
 SELECT s.row_count INTO prior FROM plan_check_private.sync s WHERE s.category=p_category;
 -- A half-loaded sheet must not wipe the copy.
 IF prior IS NOT NULL AND n<prior*0.8 THEN RAISE EXCEPTION 'Too few rows: % (previous %)',n,prior; END IF;
 DELETE FROM plan_check_private.orders o WHERE o.category=p_category;
 INSERT INTO plan_check_private.orders(category,code,number,model,technician)
 SELECT DISTINCT ON (r.v->>0) p_category,r.v->>0,substring(r.v->>0 FROM '[0-9]+$')::integer,btrim(coalesce(r.v->>1,'')),btrim(coalesce(r.v->>2,''))
 FROM jsonb_array_elements(p_rows) WITH ORDINALITY r(v,ord) ORDER BY r.v->>0,r.ord DESC;
 INSERT INTO plan_check_private.sync(category,synced_at,row_count) VALUES(p_category,clock_timestamp(),n)
 ON CONFLICT(category) DO UPDATE SET synced_at=EXCLUDED.synced_at,row_count=EXCLUDED.row_count;
 RETURN jsonb_build_object('rows',n);
END $f$;

-- Admin only. Recent requests with their plan row, and plan orders that have a technician but no withdrawal.
CREATE FUNCTION public.inventory_plan_check(p_category text, p_days integer, p_start_number integer)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $f$
DECLARE requests jsonb; missing jsonb;
BEGIN
 PERFORM public.inv_read(ARRAY['admin']);
 IF p_category IS DISTINCT FROM 'Sleepplug' OR p_days IS NULL OR p_days NOT BETWEEN 1 AND 366 OR p_start_number IS NULL THEN RAISE EXCEPTION 'Invalid plan check'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.created_at DESC),'[]'::jsonb) INTO requests FROM (
  SELECT t.id,t.order_ref,t.model_name,t.staff_name,t.created_at,(o.code IS NOT NULL) AS found,o.model AS plan_model,o.technician AS plan_technician,
   CASE WHEN o.code IS NULL THEN (SELECT string_agg(x.code,', ' ORDER BY x.code) FROM plan_check_private.orders x
     WHERE x.category=p_category AND x.number=(substring(t.order_ref FROM '([0-9]{1,6})$'))::integer) END AS similar
  FROM public.transactions t LEFT JOIN plan_check_private.orders o ON o.category=p_category AND o.code=upper(regexp_replace(t.order_ref,'\s','','g'))
  WHERE t.category=p_category AND t.created_at>=now()-make_interval(days=>p_days)
   AND NOT EXISTS(SELECT 1 FROM public.inventory_cancellations c WHERE c.transaction_id=t.id)) q;
 SELECT coalesce(jsonb_agg(jsonb_build_object('code',o.code,'model',o.model,'technician',o.technician) ORDER BY o.number),'[]'::jsonb) INTO missing
 FROM plan_check_private.orders o WHERE o.category=p_category AND o.number>=p_start_number AND o.technician<>''
  AND o.number NOT IN (SELECT (substring(t.order_ref FROM '([0-9]{1,6})$'))::integer FROM public.transactions t
   WHERE t.category=p_category AND t.order_ref ~ '[0-9]$'
   AND NOT EXISTS(SELECT 1 FROM public.inventory_cancellations c WHERE c.transaction_id=t.id AND c.closure_kind='cancelled'));
 RETURN jsonb_build_object('synced_at',(SELECT s.synced_at FROM plan_check_private.sync s WHERE s.category=p_category),
  'row_count',(SELECT s.row_count FROM plan_check_private.sync s WHERE s.category=p_category),'requests',requests,'missing',missing);
END $f$;
REVOKE ALL ON FUNCTION public.plan_check_receive(text,text,jsonb) FROM PUBLIC,authenticated;
GRANT EXECUTE ON FUNCTION public.plan_check_receive(text,text,jsonb) TO anon;
REVOKE ALL ON FUNCTION public.inventory_plan_check(text,integer,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.inventory_plan_check(text,integer,integer) TO authenticated;
RESET ROLE;
REVOKE CREATE ON SCHEMA public FROM inventory_executor;
REVOKE SET OPTION FOR inventory_executor FROM postgres;
