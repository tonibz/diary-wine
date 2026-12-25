-- 1. Rows of deleted accounts stay and keep counting towards the app-wide cap.
ALTER TABLE public.ai_usage ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE public.ai_usage DROP CONSTRAINT ai_usage_user_id_fkey;
ALTER TABLE public.ai_usage
  ADD CONSTRAINT ai_usage_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;

-- Ownerless rows are never visible to anyone through the Data API.
ALTER POLICY "own ai usage is readable" ON public.ai_usage
  USING (user_id IS NOT NULL AND user_id = (SELECT auth.uid()));

-- 2. Server-only quota function: the user id is an argument, verified by the server.
CREATE FUNCTION public.consume_ai_quota(_user_id uuid, _kind text)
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

  v_uid    uuid := _user_id;
  v_limit  integer;
  v_user   integer;
  v_global integer;
  v_owner  integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'consume_ai_quota: no user id' USING ERRCODE = '22004';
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

  -- IS DISTINCT FROM, not <>: rows of deleted accounts (null user_id) still count.
  SELECT count(*) INTO v_global
  FROM public.ai_usage
  WHERE user_id IS DISTINCT FROM c_owner AND created_at > now() - c_window;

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

REVOKE ALL ON FUNCTION public.consume_ai_quota(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_ai_quota(uuid, text) TO service_role;

DROP FUNCTION public.consume_ai_quota(text);