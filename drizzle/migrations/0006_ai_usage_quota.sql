CREATE TABLE public.ai_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('label', 'menu_page', 'compare')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ai_usage_user_kind_created_idx ON public.ai_usage (user_id, kind, created_at);
CREATE INDEX ai_usage_created_idx ON public.ai_usage (created_at);

-- Read-only for users: rows are written only by consume_ai_quota below.
GRANT SELECT ON public.ai_usage TO authenticated;
GRANT ALL ON public.ai_usage TO service_role;

ALTER TABLE public.ai_usage ENABLE ROW LEVEL SECURITY;

CREATE POLICY "own ai usage is readable" ON public.ai_usage
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE OR REPLACE FUNCTION public.consume_ai_quota(_kind text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  -- Limits per rolling 24 hours.
  c_label_limit     CONSTANT integer := 30;
  c_menu_page_limit CONSTANT integer := 24;
  c_compare_limit   CONSTANT integer := 60;
  c_global_limit    CONSTANT integer := 600;
  -- Exempt from the per-user limits, never from the global cap.
  c_owner           CONSTANT uuid := '776825b4-a6aa-4280-bcc4-09ee5cc82d79';
  c_window          CONSTANT interval := interval '24 hours';

  v_uid    uuid := auth.uid();
  v_limit  integer;
  v_user   integer;
  v_global integer;
  v_left   integer;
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

  -- One caller at a time per user, so parallel requests cannot overshoot.
  PERFORM pg_advisory_xact_lock(hashtextextended('ai_quota:' || v_uid::text, 0));

  SELECT count(*) INTO v_user
  FROM public.ai_usage
  WHERE user_id = v_uid AND kind = _kind AND created_at > now() - c_window;

  SELECT count(*) INTO v_global
  FROM public.ai_usage
  WHERE created_at > now() - c_window;

  IF v_uid <> c_owner AND v_user >= v_limit THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'user');
  END IF;
  IF v_global >= c_global_limit THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'global');
  END IF;

  INSERT INTO public.ai_usage (user_id, kind) VALUES (v_uid, _kind);

  v_left := c_global_limit - v_global - 1;
  IF v_uid <> c_owner THEN
    v_left := LEAST(v_left, v_limit - v_user - 1);
  END IF;
  RETURN jsonb_build_object('allowed', true, 'remaining', v_left);
END;
$$;

REVOKE ALL ON FUNCTION public.consume_ai_quota(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consume_ai_quota(text) TO authenticated;