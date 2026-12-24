CREATE OR REPLACE FUNCTION public.submit_workspace_form_response(_form_code text, _response jsonb)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  form_row public.workspace_forms%ROWTYPE;
  response_limit integer;
  response_count integer;
  changed boolean := false;
BEGIN
  IF jsonb_typeof(_response) IS DISTINCT FROM 'object'
     OR COALESCE(_response->>'id', '') = '' THEN
    RETURN false;
  END IF;

  SELECT * INTO form_row
  FROM public.workspace_forms
  WHERE form_id = _form_code AND status = 'published'
  FOR UPDATE;

  IF NOT FOUND THEN RETURN false; END IF;

  response_limit := NULLIF(form_row.schema_json #>> '{settings,responseLimit}', '')::integer;
  response_count := CASE
    WHEN jsonb_typeof(form_row.schema_json->'responses') = 'array'
    THEN jsonb_array_length(form_row.schema_json->'responses')
    ELSE 0
  END;

  IF response_limit IS NOT NULL AND response_limit > 0 AND response_count >= response_limit THEN
    RETURN false;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(
      CASE
        WHEN jsonb_typeof(form_row.schema_json->'responses') = 'array'
        THEN form_row.schema_json->'responses'
        ELSE '[]'::jsonb
      END
    ) r
    WHERE r->>'id' = _response->>'id'
  ) THEN RETURN true; END IF;

  UPDATE public.workspace_forms
  SET schema_json = jsonb_set(
        COALESCE(schema_json, '{}'::jsonb),
        '{responses}',
        (CASE
          WHEN jsonb_typeof(schema_json->'responses') = 'array'
          THEN schema_json->'responses'
          ELSE '[]'::jsonb
        END) || jsonb_build_array(_response),
        true
      ),
      updated_at = now()
  WHERE id = form_row.id;

  changed := FOUND;
  RETURN changed;
END;
$$;
