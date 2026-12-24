CREATE OR REPLACE FUNCTION public.update_shared_document(
  _token text,
  _content_json jsonb,
  _content_text text,
  _title text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  affected_rows integer := 0;
BEGIN
  UPDATE public.workspace_documents d
  SET content_json = COALESCE(_content_json, '{}'::jsonb),
      content_text = COALESCE(_content_text, ''),
      title = COALESCE(NULLIF(_title, ''), d.title),
      updated_at = now()
  WHERE d.id IN (
    SELECT s.document_id
    FROM public.workspace_document_shares s
    WHERE s.token = _token
      AND s.mode = 'edit'
      AND s.revoked IS FALSE
      AND (s.expires_at IS NULL OR s.expires_at > now())
  );

  GET DIAGNOSTICS affected_rows = ROW_COUNT;
  RETURN affected_rows > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.update_shared_document(text, jsonb, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_shared_document(text, jsonb, text, text) TO anon, authenticated;
