-- The database's default privileges had given app roles full table rights;
-- row-level security already blocked writes, this removes the rights as well.
REVOKE ALL ON public.ai_usage FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ai_usage TO authenticated;