-- "ทำต่อเดือนใหม่": a request closed as production_not_completed kept its order number claimed, so the same
-- number could never be issued again. When the number is used again, the claim of the closed request is
-- released first, pointing at the operation that closed it. Cancelled requests work as before.
-- Replaces two internal functions only. No table, stock balance or movement is changed.
GRANT inventory_executor TO postgres WITH SET TRUE, INHERIT FALSE;
SET LOCAL ROLE inventory_executor;
CREATE OR REPLACE FUNCTION duplicate_order_private.guard_issue_release()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF TG_OP<>'UPDATE' THEN RAISE EXCEPTION 'Issue audit cannot be deleted'; END IF;
 IF (to_jsonb(NEW)-'released_operation_id') IS DISTINCT FROM (to_jsonb(OLD)-'released_operation_id')
 OR OLD.released_operation_id IS NOT NULL OR NEW.released_operation_id IS NULL
 OR NOT EXISTS(SELECT 1 FROM public.inventory_cancellations c JOIN public.inventory_operations o ON o.id=c.operation_id
 WHERE c.transaction_id=OLD.request_id AND c.operation_id=NEW.released_operation_id
 AND ((o.kind='cancel_request' AND o.actor_id=inventory_identity.current_uid() AND o.result IS NULL)
  OR c.closure_kind='production_not_completed'))
 THEN RAISE EXCEPTION 'Only atomic cancellation may release issue claim'; END IF;
 RETURN NEW;
END $function$;
CREATE OR REPLACE FUNCTION duplicate_order_private.claim_issues(p_operation uuid, p_lines jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE tid uuid; t public.transactions%ROWTYPE; ident duplicate_order_private.request_identity%ROWTYPE;
 prior duplicate_order_private.issued_identity%ROWTYPE; detail jsonb;
BEGIN
 PERFORM pg_catalog.pg_advisory_xact_lock(72401,1);
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Issue requires read committed isolation'; END IF;
 IF inventory_identity.current_uid() IS NULL OR coalesce(public.inv_role(),'') NOT IN ('admin','staff')
 OR NOT EXISTS(SELECT 1 FROM public.inventory_operations WHERE id=p_operation AND actor_id=inventory_identity.current_uid() AND kind IN ('create_request','confirm_pick') AND result IS NULL)
 THEN RAISE EXCEPTION 'Unauthorized issue operation'; END IF;
 FOR tid IN SELECT DISTINCT (x->>'transaction_id')::uuid FROM jsonb_array_elements(p_lines) x ORDER BY 1 LOOP
  SELECT * INTO STRICT t FROM public.transactions WHERE id=tid;
  IF t.category='ซ่อมและอื่นๆ' THEN CONTINUE; END IF;
  SELECT * INTO ident FROM duplicate_order_private.request_identity WHERE request_id=tid;
  IF NOT FOUND THEN RAISE EXCEPTION 'DUPLICATE_POLICY_REVIEW_REQUIRED'; END IF;
  IF ident.reference_key IS DISTINCT FROM duplicate_order_private.reference_key(t.order_ref) OR ident.model_id IS DISTINCT FROM t.model_id THEN RAISE EXCEPTION 'Request identity drift'; END IF;
  IF NOT EXISTS(SELECT 1 FROM duplicate_order_private.model_policy p WHERE p.model_id=t.model_id AND p.recorded_category=t.category AND p.work_kind=ident.work_kind)
  THEN RAISE EXCEPTION 'Recorded category/policy drift'; END IF;
  IF EXISTS(SELECT 1 FROM public.inventory_cancellations WHERE transaction_id=tid) THEN RAISE EXCEPTION 'Request cancelled'; END IF;
  IF EXISTS(SELECT 1 FROM duplicate_order_private.issued_identity WHERE request_id=tid AND released_operation_id IS NULL) THEN CONTINUE; END IF;
  -- Work closed as not completed gives its number back when the same job is continued.
  UPDATE duplicate_order_private.issued_identity i SET released_operation_id=c.operation_id FROM public.inventory_cancellations c
  WHERE c.transaction_id=i.request_id AND c.closure_kind='production_not_completed' AND i.released_operation_id IS NULL
   AND i.reference_key=ident.reference_key AND i.request_id<>tid AND ((ident.work_kind='primary' AND i.work_kind='primary' AND i.parent_category=ident.parent_category) OR i.model_id=ident.model_id);
  SELECT * INTO prior FROM duplicate_order_private.issued_identity WHERE released_operation_id IS NULL AND reference_key=ident.reference_key AND request_id<>tid AND ((ident.work_kind='primary' AND work_kind='primary' AND parent_category=ident.parent_category) OR (ident.work_kind<>'primary' AND model_id=ident.model_id)) ORDER BY issued_at,request_id LIMIT 1;
  IF FOUND THEN
   SELECT jsonb_build_object('previous_order_ref',tx.order_ref,'issued_at',prior.issued_at,
    'issuer_name',CASE WHEN public.inv_role()='admin' OR prior.issuer_id=inventory_identity.current_uid() THEN pr.full_name ELSE NULL END)
   INTO detail FROM public.transactions tx LEFT JOIN public.profiles pr ON pr.id=prior.issuer_id WHERE tx.id=prior.request_id;
   RAISE EXCEPTION 'DUPLICATE_ORDER_ISSUED' USING ERRCODE='P0001',DETAIL=detail::text;
  END IF;
  INSERT INTO duplicate_order_private.issued_identity(request_id,parent_category,reference_key,work_kind,operation_id,issued_at,issuer_id,model_id)
  VALUES(tid,ident.parent_category,ident.reference_key,ident.work_kind,p_operation,clock_timestamp(),inventory_identity.current_uid(),ident.model_id);
 END LOOP;
END $function$;
RESET ROLE;
REVOKE SET OPTION FOR inventory_executor FROM postgres;
