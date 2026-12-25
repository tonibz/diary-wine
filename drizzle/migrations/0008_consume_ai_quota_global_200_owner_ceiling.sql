CREATE OR REPLACE FUNCTION public.consume_ai_quota(_kind text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  -- Limits per rolling 24 hours.
  c_global_limit    CONSTANT integer := 200;  -- everyone except the owner, all kinds
  c_global_alert    CONSTANT integer := 150;  -- early warning threshold for the cap above
  c_owner_limit     CONSTANT integer := 200;  -- the owner's own ceiling, all kinds
  c_label_limit     CONSTANT integer := 30;
  c_menu_page_limit CONSTANT integer := 24;
  c_compare_limit   CONSTANT integer := 60;
  c_owner           CONSTANT uuid := '776825b4-a6aa-4280-bcc4-09ee5cc82d79';
  c_window          CONSTANT interval := interval '24 hours';

  v_uid    uuid := auth.uid();
  v_limit  integer;
  v_user   integer;
  v_global integer;
  v_owner  integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'consume_ai_quota: not signed in' USING ERRCODE = '28000';
  END IF;

  v_limit := CASE _kind
    WHEN 'label' THEN c_label_limit
    WHEN 'menu_page' THEN c_menu_page_limit
    WHEN 'compare' THEN c_compare_limit
  END;
  IF v_limit IS NULL THEN
    RAISE EXCEPTION 'consume_ai_quota: unknown kind %', _kind USING ERRCODE = '22023';
  END IF;

  -- Lock order is always: 1. the caller's own lock, 2. the shared lock.
  PERFORM pg_advisory_xact_lock(hashtextextended('ai_quota:' || v_uid::text, 0));

  -- The owner: no per-kind limits, no app-wide cap, one ceiling for all kinds.
  -- These calls never count towards the app-wide cap or its alert.
  IF v_uid = c_owner THEN
    SELECT count(*) INTO v_owner
    FROM public.ai_usage
    WHERE user_id = c_owner AND created_at > now() - c_window;

    IF v_owner >= c_owner_limit THEN
      RETURN jsonb_build_object('allowed', false, 'reason', 'user', 'alert', NULL);
    END IF;

    INSERT INTO public.ai_usage (user_id, kind) VALUES (v_uid, _kind);
    RETURN jsonb_build_object(
      'allowed', true,
      'remaining', c_owner_limit - v_owner - 1,
      'alert', NULL
    );
  END IF;

  -- One shared lock for everyone else, so parallel users cannot overshoot the cap.
  PERFORM pg_advisory_xact_lock(hashtextextended('ai_quota:global', 0));

  SELECT count(*) INTO v_user
  FROM public.ai_usage
  WHERE user_id = v_uid AND kind = _kind AND created_at > now() - c_window;

  SELECT count(*) INTO v_global
  FROM public.ai_usage
  WHERE user_id <> c_owner AND created_at > now() - c_window;

  IF v_user >= v_limit THEN
    RETURN jsonb_build_object(
      'allowed', false, 'reason', 'user', 'global_used', v_global, 'alert', NULL
    );
  END IF;

  IF v_global >= c_global_limit THEN
    RETURN jsonb_build_object(
      'allowed', false, 'reason', 'global', 'global_used', v_global, 'alert', 'capped'
    );
  END IF;

  INSERT INTO public.ai_usage (user_id, kind) VALUES (v_uid, _kind);
  v_global := v_global + 1;

  RETURN jsonb_build_object(
    'allowed', true,
    'remaining', LEAST(v_limit - v_user - 1, c_global_limit - v_global),
    'global_used', v_global,
    'alert', CASE WHEN v_global >= c_global_alert THEN 'near' ELSE NULL END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.consume_ai_quota(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consume_ai_quota(text) TO authenticated, service_role;

REVOKE ALL ON public.ai_usage FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.ai_usage FROM authenticated;
GRANT SELECT ON public.ai_usage TO authenticated;