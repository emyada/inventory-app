-- "ตรวจกับ Master Plan" for CIEM as well as Sleepplug. Replaces the 3 plan-check functions; Sleepplug answers
-- stay the same (only extra fields are added). No table, stock, request or history row is touched.
-- CIEM rows sent by the mirror sheet: [code (B), model (C), Status (V), finished date (W)]. The third value is the
-- plan Status for CIEM (no technician check), the silicone technician for Sleepplug.
GRANT inventory_executor TO postgres WITH SET TRUE, INHERIT FALSE;
GRANT CREATE ON SCHEMA public TO inventory_executor;
SET LOCAL ROLE inventory_executor;

CREATE OR REPLACE FUNCTION public.plan_check_receive(p_key text, p_category text, p_rows jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $f$
DECLARE n integer; prior integer;
BEGIN
 IF p_key IS NULL OR length(p_key)<32 OR NOT EXISTS(SELECT 1 FROM plan_check_private.sender_key k
   WHERE k.key_hash=pg_catalog.sha256(convert_to(p_key,'UTF8'))) THEN RAISE EXCEPTION 'Permission denied'; END IF;
 IF p_category IS NULL OR p_category NOT IN ('Sleepplug','CIEM') THEN RAISE EXCEPTION 'Unsupported category'; END IF;
 IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rows) NOT BETWEEN 1 AND 50000 THEN RAISE EXCEPTION 'Invalid rows'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_rows) r WHERE jsonb_typeof(r) IS DISTINCT FROM 'array' OR jsonb_array_length(r)<>4
   OR coalesce(r->>0,'') !~ '^[A-Z]{1,6}[0-9]{1,6}$' OR length(coalesce(r->>1,''))>40 OR length(coalesce(r->>2,''))>40 OR coalesce(r->>3,'') !~ '^([0-9]{4}-[0-9]{2}-[0-9]{2})?$')
 THEN RAISE EXCEPTION 'Invalid row content'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(72402,1);
 SELECT count(DISTINCT r->>0) INTO n FROM jsonb_array_elements(p_rows) r;
 SELECT s.row_count INTO prior FROM plan_check_private.sync s WHERE s.category=p_category;
 -- A half-loaded sheet must not wipe the copy.
 IF prior IS NOT NULL AND n<prior*0.8 THEN RAISE EXCEPTION 'Too few rows: % (previous %)',n,prior; END IF;
 DELETE FROM plan_check_private.orders o WHERE o.category=p_category;
 INSERT INTO plan_check_private.orders(category,code,number,model,technician,finished_on)
 SELECT DISTINCT ON (r.v->>0) p_category,r.v->>0,substring(r.v->>0 FROM '[0-9]+$')::integer,btrim(coalesce(r.v->>1,'')),btrim(coalesce(r.v->>2,'')),nullif(r.v->>3,'')::date
 FROM jsonb_array_elements(p_rows) WITH ORDINALITY r(v,ord) ORDER BY r.v->>0,r.ord DESC;
 INSERT INTO plan_check_private.sync(category,synced_at,row_count) VALUES(p_category,clock_timestamp(),n)
 ON CONFLICT(category) DO UPDATE SET synced_at=EXCLUDED.synced_at,row_count=EXCLUDED.row_count;
 RETURN jsonb_build_object('rows',n);
END $f$;

-- Admin only. Recent requests with their plan row, and plan orders not withdrawn yet.
-- CIEM: a finished order is listed until both a Driver and a Package request exist for its number.
CREATE OR REPLACE FUNCTION public.inventory_plan_check(p_category text, p_days integer, p_start_number integer)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $f$
DECLARE requests jsonb; missing jsonb;
BEGIN
 PERFORM public.inv_read(ARRAY['admin']);
 IF p_category IS NULL OR p_category NOT IN ('Sleepplug','CIEM') OR p_days IS NULL OR p_days NOT BETWEEN 1 AND 366 OR p_start_number IS NULL THEN RAISE EXCEPTION 'Invalid plan check'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.created_at DESC),'[]'::jsonb) INTO requests FROM (
  SELECT t.id,t.order_ref,t.model_name,t.staff_name,t.created_at,
   EXISTS(SELECT 1 FROM jsonb_array_elements(t.bom_snapshot) b WHERE NOT coalesce((b->>'picked')::boolean,false)) AS pending,(o.code IS NOT NULL) AS found,o.model AS plan_model,o.technician AS plan_technician,o.finished_on,
   CASE WHEN o.code IS NULL THEN (SELECT string_agg(x.code,', ' ORDER BY x.code) FROM plan_check_private.orders x
     WHERE x.category=p_category AND x.number=(substring(t.order_ref FROM '([0-9]{1,6})$'))::integer) END AS similar,
   CASE WHEN o.code IS NULL AND p_category='CIEM' THEN (SELECT jsonb_build_object('code',x.code,'model',x.model,'technician',x.technician,'finished_on',x.finished_on)
     FROM plan_check_private.orders x WHERE x.category=p_category AND x.number=(substring(t.order_ref FROM '([0-9]{1,6})$'))::integer ORDER BY x.code LIMIT 1) END AS same_number
  FROM public.transactions t LEFT JOIN plan_check_private.orders o ON o.category=p_category AND o.code=upper(regexp_replace(t.order_ref,'\s','','g'))
  WHERE t.category=p_category AND t.created_at>=now()-make_interval(days=>p_days)
   AND NOT EXISTS(SELECT 1 FROM public.inventory_cancellations c WHERE c.transaction_id=t.id)) q;
 IF p_category='Sleepplug' THEN
  SELECT coalesce(jsonb_agg(jsonb_build_object('code',o.code,'model',o.model,'technician',o.technician,'finished_on',o.finished_on) ORDER BY o.finished_on,o.number),'[]'::jsonb) INTO missing
  FROM plan_check_private.orders o WHERE o.category=p_category AND o.number>=p_start_number AND (o.technician<>'' OR o.finished_on IS NOT NULL)
   AND o.number NOT IN (SELECT (substring(t.order_ref FROM '([0-9]{1,6})$'))::integer FROM public.transactions t
    WHERE t.category=p_category AND t.order_ref ~ '[0-9]$'
    AND NOT EXISTS(SELECT 1 FROM public.inventory_cancellations c WHERE c.transaction_id=t.id AND c.closure_kind='cancelled'));
 ELSE
  SELECT coalesce(jsonb_agg(jsonb_build_object('code',x.code,'model',x.model,'technician',x.technician,'finished_on',x.finished_on,'driver',x.driver,'package',x.package)
    ORDER BY x.finished_on,x.number),'[]'::jsonb) INTO missing
  FROM (SELECT o.*,
     EXISTS(SELECT 1 FROM public.transactions t WHERE t.category=p_category AND t.order_ref ~ '[0-9]$' AND t.model_name ~* '-Driver$'
       AND (substring(t.order_ref FROM '([0-9]{1,6})$'))::integer=o.number
       AND NOT EXISTS(SELECT 1 FROM public.inventory_cancellations c WHERE c.transaction_id=t.id AND c.closure_kind='cancelled')) AS driver,
     EXISTS(SELECT 1 FROM public.transactions t WHERE t.category=p_category AND t.order_ref ~ '[0-9]$' AND t.model_name ~* '^Package-'
       AND (substring(t.order_ref FROM '([0-9]{1,6})$'))::integer=o.number
       AND NOT EXISTS(SELECT 1 FROM public.inventory_cancellations c WHERE c.transaction_id=t.id AND c.closure_kind='cancelled')) AS package
   FROM plan_check_private.orders o WHERE o.category=p_category AND o.number>=p_start_number AND o.finished_on IS NOT NULL) x
  WHERE NOT (x.driver AND x.package);
 END IF;
 RETURN jsonb_build_object('synced_at',(SELECT s.synced_at FROM plan_check_private.sync s WHERE s.category=p_category),
  'row_count',(SELECT s.row_count FROM plan_check_private.sync s WHERE s.category=p_category),'requests',requests,'missing',missing);
END $f$;

-- Staff and admin, while typing an order. Adds withdrawn_all (every live request with that number, with its model)
-- so CIEM can allow a Package after a Driver; withdrawn keeps its old meaning.
CREATE OR REPLACE FUNCTION public.inventory_plan_lookup(p_category text, p_codes text[])
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $f$
BEGIN
 PERFORM public.inv_read(ARRAY['admin','staff']);
 IF p_category IS NULL OR p_category NOT IN ('Sleepplug','CIEM') OR p_codes IS NULL OR cardinality(p_codes) NOT BETWEEN 1 AND 100
  OR EXISTS(SELECT 1 FROM unnest(p_codes) c WHERE c IS NULL OR c !~ '^[A-Z]{0,6}[0-9]{1,6}$') THEN RAISE EXCEPTION 'Invalid plan lookup'; END IF;
 RETURN jsonb_build_object('synced_at',(SELECT s.synced_at FROM plan_check_private.sync s WHERE s.category=p_category),
  'codes',(SELECT jsonb_agg(jsonb_build_object('code',c.code,'found',o.code IS NOT NULL,'model',o.model,'technician',o.technician,'finished_on',o.finished_on,
    'similar',(SELECT coalesce(jsonb_agg(jsonb_build_object('code',x.code,'model',x.model,'technician',x.technician,'finished_on',x.finished_on) ORDER BY x.code),'[]'::jsonb)
      FROM plan_check_private.orders x WHERE x.category=p_category AND x.number=c.number AND x.code<>c.code),
    'withdrawn',(SELECT jsonb_build_object('order_ref',t.order_ref,'staff_name',t.staff_name,'created_at',t.created_at,'model_name',t.model_name) FROM public.transactions t
      WHERE t.category=p_category AND (substring(t.order_ref FROM '([0-9]{1,6})$'))::integer=c.number
       AND NOT EXISTS(SELECT 1 FROM public.inventory_cancellations k WHERE k.transaction_id=t.id) ORDER BY t.created_at DESC LIMIT 1),
    'withdrawn_all',(SELECT coalesce(jsonb_agg(jsonb_build_object('order_ref',t.order_ref,'staff_name',t.staff_name,'created_at',t.created_at,'model_name',t.model_name) ORDER BY t.created_at DESC),'[]'::jsonb)
      FROM public.transactions t WHERE t.category=p_category AND (substring(t.order_ref FROM '([0-9]{1,6})$'))::integer=c.number
       AND NOT EXISTS(SELECT 1 FROM public.inventory_cancellations k WHERE k.transaction_id=t.id))))
   FROM (SELECT DISTINCT u.code,(substring(u.code FROM '[0-9]+$'))::integer AS number FROM unnest(p_codes) u(code)) c
   LEFT JOIN plan_check_private.orders o ON o.category=p_category AND o.code=c.code));
END $f$;
RESET ROLE;
REVOKE CREATE ON SCHEMA public FROM inventory_executor;
REVOKE SET OPTION FOR inventory_executor FROM postgres;
