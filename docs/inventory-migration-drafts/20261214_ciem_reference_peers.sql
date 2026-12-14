-- Read-only helper: returns the reference + model name (no staff names, no dates) of active CIEM requests that share
-- the same order NUMBER as p_reference. Used by the request form to warn when a Driver/Package pair's full reference differs.
GRANT inventory_executor TO postgres WITH SET TRUE, INHERIT FALSE;
GRANT CREATE ON SCHEMA public TO inventory_executor;
SET LOCAL ROLE inventory_executor;
CREATE OR REPLACE FUNCTION public.inventory_ciem_reference_peers(p_reference text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $f$
BEGIN
 PERFORM public.inv_read(ARRAY['admin','staff']);
 IF nullif(btrim(p_reference),'') IS NULL THEN RETURN '[]'::jsonb; END IF;
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('order_ref',x.order_ref,'model_name',x.model_name,'package',x.pkg) ORDER BY x.created_at DESC),'[]'::jsonb)
  FROM (SELECT t.order_ref,t.model_name,t.created_at,(mp.work_kind='supplemental') AS pkg
        FROM public.transactions t
        LEFT JOIN duplicate_order_private.model_policy mp ON mp.model_id=t.model_id AND mp.recorded_category=t.category
        WHERE t.category='CIEM' AND nullif(btrim(t.order_ref),'') IS NOT NULL
          AND duplicate_order_private.reference_key(t.order_ref)=duplicate_order_private.reference_key(p_reference)
          AND NOT EXISTS(SELECT 1 FROM public.inventory_cancellations c WHERE c.transaction_id=t.id)
        ORDER BY t.created_at DESC LIMIT 20) x);
END $f$;
REVOKE ALL ON FUNCTION public.inventory_ciem_reference_peers(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.inventory_ciem_reference_peers(text) TO authenticated;
RESET ROLE;
REVOKE CREATE ON SCHEMA public FROM inventory_executor;
REVOKE SET OPTION FOR inventory_executor FROM postgres;
