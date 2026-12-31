-- CIEM: a Driver model may carry a note after it ("MRA-Driver (ข้างเดียว)"); count it as a Driver withdrawal.
-- Replaces inventory_plan_check only (same as 20261221_plan_check_ciem_assembled.sql apart from the Driver pattern).
GRANT inventory_executor TO postgres WITH SET TRUE, INHERIT FALSE;
GRANT CREATE ON SCHEMA public TO inventory_executor;
SET LOCAL ROLE inventory_executor;
CREATE OR REPLACE FUNCTION public.inventory_plan_check(p_category text, p_days integer, p_start_number integer)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $f$
DECLARE requests jsonb; missing jsonb; assembled jsonb := '[]'::jsonb;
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
     EXISTS(SELECT 1 FROM public.transactions t WHERE t.category=p_category AND t.order_ref ~ '[0-9]$' AND t.model_name ~* '-Driver([^A-Za-z0-9]|$)'
       AND (substring(t.order_ref FROM '([0-9]{1,6})$'))::integer=o.number
       AND NOT EXISTS(SELECT 1 FROM public.inventory_cancellations c WHERE c.transaction_id=t.id AND c.closure_kind='cancelled')) AS driver,
     EXISTS(SELECT 1 FROM public.transactions t WHERE t.category=p_category AND t.order_ref ~ '[0-9]$' AND t.model_name ~* '^Package-'
       AND (substring(t.order_ref FROM '([0-9]{1,6})$'))::integer=o.number
       AND NOT EXISTS(SELECT 1 FROM public.inventory_cancellations c WHERE c.transaction_id=t.id AND c.closure_kind='cancelled')) AS package
   FROM plan_check_private.orders o WHERE o.category=p_category AND o.number>=p_start_number AND o.finished_on IS NOT NULL) x
  WHERE NOT (x.driver AND x.package);
  -- Assembled (column O) but not finished, and no Driver withdrawn for that number yet.
  SELECT coalesce(jsonb_agg(jsonb_build_object('code',o.code,'model',o.model,'technician',o.technician,'assembled_on',o.assembled_on) ORDER BY o.assembled_on,o.number),'[]'::jsonb) INTO assembled
  FROM plan_check_private.orders o WHERE o.category=p_category AND o.number>=p_start_number AND o.assembled_on IS NOT NULL AND o.finished_on IS NULL
   AND NOT EXISTS(SELECT 1 FROM public.transactions t WHERE t.category=p_category AND t.order_ref ~ '[0-9]$' AND t.model_name ~* '-Driver([^A-Za-z0-9]|$)'
     AND (substring(t.order_ref FROM '([0-9]{1,6})$'))::integer=o.number
     AND NOT EXISTS(SELECT 1 FROM public.inventory_cancellations c WHERE c.transaction_id=t.id AND c.closure_kind='cancelled'));
 END IF;
 RETURN jsonb_build_object('synced_at',(SELECT s.synced_at FROM plan_check_private.sync s WHERE s.category=p_category),
  'row_count',(SELECT s.row_count FROM plan_check_private.sync s WHERE s.category=p_category),'requests',requests,'missing',missing,'assembled',assembled);
END $f$;

RESET ROLE;
REVOKE CREATE ON SCHEMA public FROM inventory_executor;
REVOKE SET OPTION FOR inventory_executor FROM postgres;
