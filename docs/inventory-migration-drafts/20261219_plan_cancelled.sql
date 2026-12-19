-- Plan check: also return the finished date, so the app can warn about orders the customer cancelled
-- (finished date without a technician). Replaces the two read functions only; grants are kept.
GRANT inventory_executor TO postgres WITH SET TRUE, INHERIT FALSE;
GRANT CREATE ON SCHEMA public TO inventory_executor;
SET LOCAL ROLE inventory_executor;
CREATE OR REPLACE FUNCTION public.inventory_plan_check(p_category text, p_days integer, p_start_number integer)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $f$
DECLARE requests jsonb; missing jsonb;
BEGIN
 PERFORM public.inv_read(ARRAY['admin']);
 IF p_category IS DISTINCT FROM 'Sleepplug' OR p_days IS NULL OR p_days NOT BETWEEN 1 AND 366 OR p_start_number IS NULL THEN RAISE EXCEPTION 'Invalid plan check'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.created_at DESC),'[]'::jsonb) INTO requests FROM (
  SELECT t.id,t.order_ref,t.model_name,t.staff_name,t.created_at,
   EXISTS(SELECT 1 FROM jsonb_array_elements(t.bom_snapshot) b WHERE NOT coalesce((b->>'picked')::boolean,false)) AS pending,(o.code IS NOT NULL) AS found,o.model AS plan_model,o.technician AS plan_technician,o.finished_on,
   CASE WHEN o.code IS NULL THEN (SELECT string_agg(x.code,', ' ORDER BY x.code) FROM plan_check_private.orders x
     WHERE x.category=p_category AND x.number=(substring(t.order_ref FROM '([0-9]{1,6})$'))::integer) END AS similar
  FROM public.transactions t LEFT JOIN plan_check_private.orders o ON o.category=p_category AND o.code=upper(regexp_replace(t.order_ref,'\s','','g'))
  WHERE t.category=p_category AND t.created_at>=now()-make_interval(days=>p_days)
   AND NOT EXISTS(SELECT 1 FROM public.inventory_cancellations c WHERE c.transaction_id=t.id)) q;
 SELECT coalesce(jsonb_agg(jsonb_build_object('code',o.code,'model',o.model,'technician',o.technician,'finished_on',o.finished_on) ORDER BY o.finished_on,o.number),'[]'::jsonb) INTO missing
 FROM plan_check_private.orders o WHERE o.category=p_category AND o.number>=p_start_number AND (o.technician<>'' OR o.finished_on IS NOT NULL)
  AND o.number NOT IN (SELECT (substring(t.order_ref FROM '([0-9]{1,6})$'))::integer FROM public.transactions t
   WHERE t.category=p_category AND t.order_ref ~ '[0-9]$'
   AND NOT EXISTS(SELECT 1 FROM public.inventory_cancellations c WHERE c.transaction_id=t.id AND c.closure_kind='cancelled'));
 RETURN jsonb_build_object('synced_at',(SELECT s.synced_at FROM plan_check_private.sync s WHERE s.category=p_category),
  'row_count',(SELECT s.row_count FROM plan_check_private.sync s WHERE s.category=p_category),'requests',requests,'missing',missing);
END $f$;
CREATE OR REPLACE FUNCTION public.inventory_plan_lookup(p_category text, p_codes text[])
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $f$
BEGIN
 PERFORM public.inv_read(ARRAY['admin','staff']);
 IF p_category IS DISTINCT FROM 'Sleepplug' OR p_codes IS NULL OR cardinality(p_codes) NOT BETWEEN 1 AND 100
  OR EXISTS(SELECT 1 FROM unnest(p_codes) c WHERE c IS NULL OR c !~ '^[A-Z]{0,6}[0-9]{1,6}$') THEN RAISE EXCEPTION 'Invalid plan lookup'; END IF;
 RETURN jsonb_build_object('synced_at',(SELECT s.synced_at FROM plan_check_private.sync s WHERE s.category=p_category),
  'codes',(SELECT jsonb_agg(jsonb_build_object('code',c.code,'found',o.code IS NOT NULL,'model',o.model,'technician',o.technician,'finished_on',o.finished_on,
    'similar',(SELECT coalesce(jsonb_agg(jsonb_build_object('code',x.code,'model',x.model,'technician',x.technician) ORDER BY x.code),'[]'::jsonb)
      FROM plan_check_private.orders x WHERE x.category=p_category AND x.number=c.number AND x.code<>c.code),
    'withdrawn',(SELECT jsonb_build_object('order_ref',t.order_ref,'staff_name',t.staff_name,'created_at',t.created_at) FROM public.transactions t
      WHERE t.category=p_category AND (substring(t.order_ref FROM '([0-9]{1,6})$'))::integer=c.number
       AND NOT EXISTS(SELECT 1 FROM public.inventory_cancellations k WHERE k.transaction_id=t.id) ORDER BY t.created_at DESC LIMIT 1)))
   FROM (SELECT DISTINCT u.code,(substring(u.code FROM '[0-9]+$'))::integer AS number FROM unnest(p_codes) u(code)) c
   LEFT JOIN plan_check_private.orders o ON o.category=p_category AND o.code=c.code));
END $f$;
RESET ROLE;
REVOKE CREATE ON SCHEMA public FROM inventory_executor;
REVOKE SET OPTION FOR inventory_executor FROM postgres;
