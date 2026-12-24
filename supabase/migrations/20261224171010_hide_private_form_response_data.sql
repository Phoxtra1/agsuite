CREATE OR REPLACE FUNCTION public.get_published_workspace_form(_form_code text)
RETURNS TABLE (
  id text,
  form_id text,
  title text,
  owner_id uuid,
  schema_json jsonb,
  status text,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    f.id,
    f.form_id,
    f.title,
    f.owner_id,
    COALESCE(f.schema_json, '{}'::jsonb) - 'responses' - 'auditLogs' AS schema_json,
    f.status,
    f.created_at,
    f.updated_at
  FROM public.workspace_forms f
  WHERE f.form_id = _form_code
    AND f.status = 'published'
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_published_workspace_form(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_published_workspace_form(text) TO anon, authenticated;
