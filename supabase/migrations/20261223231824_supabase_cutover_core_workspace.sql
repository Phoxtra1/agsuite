-- AG Suite core Supabase cutover.
-- Scope: Suite/SEAL identity and Workspace. ACS, Coms and device ingest are excluded.

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE TABLE IF NOT EXISTS public.applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  app_slug text NOT NULL UNIQUE,
  app_name text NOT NULL,
  app_key text NOT NULL UNIQUE,
  app_type text NOT NULL DEFAULT 'product',
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_app_access (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  app_id uuid NOT NULL REFERENCES public.applications(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'user',
  permissions jsonb NOT NULL DEFAULT '{}'::jsonb,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, app_id)
);

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  app_id uuid NOT NULL REFERENCES public.applications(id) ON DELETE CASCADE,
  display_name text,
  avatar_url text,
  bio text,
  phone text,
  country text,
  role text NOT NULL DEFAULT 'user',
  status text NOT NULL DEFAULT 'active',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, app_id)
);

INSERT INTO public.applications (app_slug, app_name, app_key, app_type, status)
VALUES
  ('suite', 'Amineva Suite', 'suite_application', 'platform', 'active'),
  ('workspace', 'Amineva Workspace', 'workspace_application', 'product', 'active')
ON CONFLICT (app_slug) DO UPDATE
SET app_name = EXCLUDED.app_name, status = 'active', updated_at = now();

CREATE OR REPLACE FUNCTION public.provision_profile_for_app()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  account_email text;
  account_name text;
BEGIN
  IF NEW.active IS NOT TRUE THEN RETURN NEW; END IF;

  SELECT u.email, COALESCE(
    NULLIF(u.raw_user_meta_data->>'name', ''),
    NULLIF(u.raw_user_meta_data->>'full_name', ''),
    u.email
  )
  INTO account_email, account_name
  FROM auth.users u WHERE u.id = NEW.user_id;

  INSERT INTO public.profiles (user_id, app_id, display_name, role, status, metadata)
  VALUES (NEW.user_id, NEW.app_id, account_name, NEW.role, 'active',
          jsonb_build_object('email', account_email))
  ON CONFLICT (user_id, app_id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS user_app_access_profile_provision ON public.user_app_access;
CREATE TRIGGER user_app_access_profile_provision
AFTER INSERT OR UPDATE OF active, role ON public.user_app_access
FOR EACH ROW EXECUTE FUNCTION public.provision_profile_for_app();

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE target_app record;
BEGIN
  FOR target_app IN
    SELECT id FROM public.applications
    WHERE app_slug IN ('suite', 'workspace') AND status = 'active'
  LOOP
    INSERT INTO public.user_app_access (user_id, app_id, role, active)
    VALUES (NEW.id, target_app.id, 'user', true)
    ON CONFLICT (user_id, app_id) DO NOTHING;
  END LOOP;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created_ag_suite ON auth.users;
CREATE TRIGGER on_auth_user_created_ag_suite
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

CREATE OR REPLACE FUNCTION public.ensure_self_app_access(_app_slug text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  current_user_id uuid := auth.uid();
  target_app_id uuid;
BEGIN
  IF current_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF _app_slug NOT IN ('suite', 'workspace') THEN
    RAISE EXCEPTION 'Self-provisioning is not enabled for this application';
  END IF;

  SELECT id INTO target_app_id FROM public.applications
  WHERE app_slug = _app_slug AND status = 'active';
  IF target_app_id IS NULL THEN RAISE EXCEPTION 'Application not found or inactive'; END IF;

  INSERT INTO public.user_app_access (user_id, app_id, role, active)
  VALUES (current_user_id, target_app_id, 'user', true)
  ON CONFLICT (user_id, app_id) DO UPDATE
    SET active = true, updated_at = now()
    WHERE public.user_app_access.active IS NOT TRUE;
  RETURN target_app_id;
END;
$$;

CREATE TABLE IF NOT EXISTS public.products (
  id text PRIMARY KEY,
  name text NOT NULL,
  short_name text,
  description text,
  status text NOT NULL DEFAULT 'coming_soon',
  url text,
  admin_url text,
  category text,
  sort_order integer NOT NULL DEFAULT 0,
  is_public boolean NOT NULL DEFAULT false,
  is_external boolean NOT NULL DEFAULT false,
  product_type text NOT NULL DEFAULT 'admin',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.products
  (id, name, short_name, description, status, url, admin_url, category,
   sort_order, is_public, is_external, product_type)
VALUES
  ('agis', 'AGIS Intelligence', 'AGIS', 'Enterprise spatial and data analytics portal', 'live', 'https://agis.amineva.com', 'https://agis.amineva.com', 'platform', 1, true, false, 'admin'),
  ('agstock', 'AG Stock', 'AG Stock', 'Inventory and supply chain management engine', 'live', 'https://stock.amineva.com', 'https://stock.amineva.com', 'platform', 2, true, false, 'admin'),
  ('aminevaops', 'Sikasɛm Financial Ops', 'Sikasɛm', 'Financial management and operational accounting', 'live', 'https://ops.amineva.com', 'https://ops.amineva.com', 'platform', 3, true, false, 'admin'),
  ('agroclimate', 'AgroClimate', 'AgroClimate', 'Agricultural climate intelligence and harvest telemetry', 'live', 'https://agro.amineva.com', 'https://agro.amineva.com', 'platform', 5, true, false, 'admin'),
  ('adesua', 'Adesua Career Intel', 'Adesua', 'Career development and professional pathways platform', 'live', 'https://as.amineva.com', 'https://as.amineva.com', 'platform', 6, true, false, 'admin'),
  ('datalens', 'DataLens', 'DataLens', 'Cybersecurity auditing, monitoring and security intelligence for authorised digital systems.', 'live', 'https://dl.amineva.com', 'https://dl.amineva.com', 'platform', 7, true, true, 'admin')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.login_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  device_fingerprint text NOT NULL,
  user_agent text,
  ip_address text,
  location_hint text,
  browser text,
  os text,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, device_fingerprint)
);

CREATE TABLE IF NOT EXISTS public.workspace_documents (
  id text PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT 'Untitled document',
  content_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  content_text text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.workspace_document_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id text NOT NULL REFERENCES public.workspace_documents(id) ON DELETE CASCADE,
  content_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.workspace_document_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id text NOT NULL REFERENCES public.workspace_documents(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  mode text NOT NULL DEFAULT 'view' CHECK (mode IN ('view', 'edit')),
  revoked boolean NOT NULL DEFAULT false,
  expires_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.workspace_sheets (
  id text PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT 'Untitled sheet',
  workbook_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  content_text text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.workspace_slides (
  id text PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT 'Untitled presentation',
  deck_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  content_text text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.workspace_forms (
  id text PRIMARY KEY,
  form_id text NOT NULL UNIQUE,
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT 'Untitled form',
  schema_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.workspace_drive_state (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  state_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.drive_folders (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  parent_id text,
  color text,
  description text,
  pinned boolean NOT NULL DEFAULT false,
  starred boolean NOT NULL DEFAULT false,
  trashed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.drive_files (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  kind text NOT NULL DEFAULT 'upload' CHECK (kind IN ('upload', 'doc', 'sheet', 'slide', 'form')),
  folder_id text,
  source_id text,
  storage_path text,
  mime_type text,
  size_bytes bigint NOT NULL DEFAULT 0,
  starred boolean NOT NULL DEFAULT false,
  trashed_at timestamptz,
  tags text[] NOT NULL DEFAULT '{}'::text[],
  workspace_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.drive_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  file_id text NOT NULL REFERENCES public.drive_files(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  access text NOT NULL DEFAULT 'view' CHECK (access IN ('view', 'comment', 'edit')),
  expires_at timestamptz,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS user_app_access_user_idx ON public.user_app_access(user_id, active);
CREATE INDEX IF NOT EXISTS profiles_user_app_idx ON public.profiles(user_id, app_id);
CREATE INDEX IF NOT EXISTS workspace_documents_owner_updated_idx ON public.workspace_documents(owner_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS workspace_sheets_owner_updated_idx ON public.workspace_sheets(owner_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS workspace_slides_owner_updated_idx ON public.workspace_slides(owner_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS workspace_forms_owner_updated_idx ON public.workspace_forms(owner_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS drive_folders_owner_parent_idx ON public.drive_folders(owner_id, parent_id);
CREATE INDEX IF NOT EXISTS drive_files_owner_folder_idx ON public.drive_files(owner_id, folder_id, trashed_at);
CREATE INDEX IF NOT EXISTS workspace_document_shares_token_idx ON public.workspace_document_shares(token);
CREATE INDEX IF NOT EXISTS drive_shares_token_idx ON public.drive_shares(token);

DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'applications','user_app_access','profiles','products','login_devices',
    'workspace_documents','workspace_document_versions','workspace_document_shares',
    'workspace_sheets','workspace_slides','workspace_forms','workspace_drive_state',
    'drive_folders','drive_files','drive_shares'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
  END LOOP;
END;
$$;

DROP POLICY IF EXISTS "Active applications are readable" ON public.applications;
CREATE POLICY "Active applications are readable" ON public.applications
FOR SELECT TO anon, authenticated USING (status = 'active');

DROP POLICY IF EXISTS "Users can read their app grants" ON public.user_app_access;
CREATE POLICY "Users can read their app grants" ON public.user_app_access
FOR SELECT TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can read their app profiles" ON public.profiles;
CREATE POLICY "Users can read their app profiles" ON public.profiles
FOR SELECT TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update their app profiles" ON public.profiles;
CREATE POLICY "Users can update their app profiles" ON public.profiles
FOR UPDATE TO authenticated USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Products are publicly readable" ON public.products;
CREATE POLICY "Products are publicly readable" ON public.products
FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Users can view their own login devices" ON public.login_devices;
CREATE POLICY "Users can view their own login devices" ON public.login_devices
FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can insert their own login devices" ON public.login_devices;
CREATE POLICY "Users can insert their own login devices" ON public.login_devices
FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can update their own login devices" ON public.login_devices;
CREATE POLICY "Users can update their own login devices" ON public.login_devices
FOR UPDATE TO authenticated USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Workspace documents owner access" ON public.workspace_documents;
CREATE POLICY "Workspace documents owner access" ON public.workspace_documents
FOR ALL TO authenticated USING (auth.uid() = owner_id)
WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS "Workspace document versions owner access" ON public.workspace_document_versions;
CREATE POLICY "Workspace document versions owner access" ON public.workspace_document_versions
FOR ALL TO authenticated USING (
  EXISTS (SELECT 1 FROM public.workspace_documents d
          WHERE d.id = document_id AND d.owner_id = auth.uid())
)
WITH CHECK (
  EXISTS (SELECT 1 FROM public.workspace_documents d
          WHERE d.id = document_id AND d.owner_id = auth.uid())
);

DROP POLICY IF EXISTS "Workspace document shares owner access" ON public.workspace_document_shares;
CREATE POLICY "Workspace document shares owner access" ON public.workspace_document_shares
FOR ALL TO authenticated USING (
  EXISTS (SELECT 1 FROM public.workspace_documents d
          WHERE d.id = document_id AND d.owner_id = auth.uid())
)
WITH CHECK (
  EXISTS (SELECT 1 FROM public.workspace_documents d
          WHERE d.id = document_id AND d.owner_id = auth.uid())
);

DROP POLICY IF EXISTS "Workspace sheets owner access" ON public.workspace_sheets;
CREATE POLICY "Workspace sheets owner access" ON public.workspace_sheets
FOR ALL TO authenticated USING (auth.uid() = owner_id)
WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS "Workspace slides owner access" ON public.workspace_slides;
CREATE POLICY "Workspace slides owner access" ON public.workspace_slides
FOR ALL TO authenticated USING (auth.uid() = owner_id)
WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS "Workspace forms owner access" ON public.workspace_forms;
CREATE POLICY "Workspace forms owner access" ON public.workspace_forms
FOR ALL TO authenticated USING (auth.uid() = owner_id)
WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS "Workspace drive state owner access" ON public.workspace_drive_state;
CREATE POLICY "Workspace drive state owner access" ON public.workspace_drive_state
FOR ALL TO authenticated USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Drive folders owner access" ON public.drive_folders;
CREATE POLICY "Drive folders owner access" ON public.drive_folders
FOR ALL TO authenticated USING (auth.uid() = owner_id)
WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS "Drive files owner access" ON public.drive_files;
CREATE POLICY "Drive files owner access" ON public.drive_files
FOR ALL TO authenticated USING (auth.uid() = owner_id)
WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS "Drive shares owner access" ON public.drive_shares;
CREATE POLICY "Drive shares owner access" ON public.drive_shares
FOR ALL TO authenticated USING (
  EXISTS (SELECT 1 FROM public.drive_files f
          WHERE f.id = file_id AND f.owner_id = auth.uid())
)
WITH CHECK (
  EXISTS (SELECT 1 FROM public.drive_files f
          WHERE f.id = file_id AND f.owner_id = auth.uid())
);

CREATE OR REPLACE FUNCTION public.get_shared_document(_token text)
RETURNS TABLE (id text, title text, content_json jsonb, mode text, updated_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT d.id, d.title, d.content_json, s.mode, d.updated_at
  FROM public.workspace_document_shares s
  JOIN public.workspace_documents d ON d.id = s.document_id
  WHERE s.token = _token AND s.revoked IS FALSE
    AND (s.expires_at IS NULL OR s.expires_at > now())
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.update_shared_document(
  _token text, _content_json jsonb, _content_text text, _title text DEFAULT NULL
)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE changed boolean := false;
BEGIN
  UPDATE public.workspace_documents d
  SET content_json = COALESCE(_content_json, '{}'::jsonb),
      content_text = COALESCE(_content_text, ''),
      title = COALESCE(NULLIF(_title, ''), d.title),
      updated_at = now()
  WHERE d.id IN (
    SELECT s.document_id FROM public.workspace_document_shares s
    WHERE s.token = _token AND s.mode = 'edit' AND s.revoked IS FALSE
      AND (s.expires_at IS NULL OR s.expires_at > now())
  );
  GET DIAGNOSTICS changed = ROW_COUNT;
  RETURN changed;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_published_workspace_form(_form_code text)
RETURNS TABLE (
  id text, form_id text, title text, owner_id uuid, schema_json jsonb,
  status text, created_at timestamptz, updated_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT f.id, f.form_id, f.title, f.owner_id, f.schema_json, f.status, f.created_at, f.updated_at
  FROM public.workspace_forms f
  WHERE f.form_id = _form_code AND f.status = 'published'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.submit_workspace_form_response(_form_code text, _response jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  form_row public.workspace_forms%ROWTYPE;
  response_limit integer;
  response_count integer;
BEGIN
  IF jsonb_typeof(_response) IS DISTINCT FROM 'object'
     OR COALESCE(_response->>'id', '') = '' THEN RETURN false; END IF;

  SELECT * INTO form_row FROM public.workspace_forms
  WHERE form_id = _form_code AND status = 'published' FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;

  response_limit := NULLIF(form_row.schema_json #>> '{settings,responseLimit}', '')::integer;
  response_count := jsonb_array_length(COALESCE(form_row.schema_json->'responses', '[]'::jsonb));
  IF response_limit IS NOT NULL AND response_limit > 0 AND response_count >= response_limit THEN
    RETURN false;
  END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(COALESCE(form_row.schema_json->'responses', '[]'::jsonb)) r
    WHERE r->>'id' = _response->>'id'
  ) THEN RETURN true; END IF;

  UPDATE public.workspace_forms
  SET schema_json = jsonb_set(
      COALESCE(schema_json, '{}'::jsonb),
      '{responses}',
      COALESCE(schema_json->'responses', '[]'::jsonb) || jsonb_build_array(_response),
      true
    ),
    updated_at = now()
  WHERE id = form_row.id;
  RETURN true;
END;
$$;

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT SELECT ON public.applications, public.products TO anon, authenticated;
GRANT SELECT ON public.user_app_access, public.profiles, public.login_devices TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.profiles, public.login_devices TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.workspace_documents, public.workspace_document_versions, public.workspace_document_shares,
  public.workspace_sheets, public.workspace_slides, public.workspace_forms,
  public.workspace_drive_state, public.drive_folders, public.drive_files, public.drive_shares
TO authenticated;

REVOKE ALL ON FUNCTION public.ensure_self_app_access(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ensure_self_app_access(text) TO authenticated;
REVOKE ALL ON FUNCTION public.provision_profile_for_app() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_shared_document(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_shared_document(text) TO anon, authenticated;
REVOKE ALL ON FUNCTION public.update_shared_document(text, jsonb, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_shared_document(text, jsonb, text, text) TO anon, authenticated;
REVOKE ALL ON FUNCTION public.get_published_workspace_form(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_published_workspace_form(text) TO anon, authenticated;
REVOKE ALL ON FUNCTION public.submit_workspace_form_response(text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_workspace_form_response(text, jsonb) TO anon, authenticated;

DROP TRIGGER IF EXISTS applications_updated_at ON public.applications;
CREATE TRIGGER applications_updated_at BEFORE UPDATE ON public.applications
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS user_app_access_updated_at ON public.user_app_access;
CREATE TRIGGER user_app_access_updated_at BEFORE UPDATE ON public.user_app_access
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS profiles_updated_at ON public.profiles;
CREATE TRIGGER profiles_updated_at BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS products_updated_at ON public.products;
CREATE TRIGGER products_updated_at BEFORE UPDATE ON public.products
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS workspace_documents_updated_at ON public.workspace_documents;
CREATE TRIGGER workspace_documents_updated_at BEFORE UPDATE ON public.workspace_documents
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS workspace_sheets_updated_at ON public.workspace_sheets;
CREATE TRIGGER workspace_sheets_updated_at BEFORE UPDATE ON public.workspace_sheets
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS workspace_slides_updated_at ON public.workspace_slides;
CREATE TRIGGER workspace_slides_updated_at BEFORE UPDATE ON public.workspace_slides
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS workspace_forms_updated_at ON public.workspace_forms;
CREATE TRIGGER workspace_forms_updated_at BEFORE UPDATE ON public.workspace_forms
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS workspace_drive_state_updated_at ON public.workspace_drive_state;
CREATE TRIGGER workspace_drive_state_updated_at BEFORE UPDATE ON public.workspace_drive_state
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS drive_folders_updated_at ON public.drive_folders;
CREATE TRIGGER drive_folders_updated_at BEFORE UPDATE ON public.drive_folders
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS drive_files_updated_at ON public.drive_files;
CREATE TRIGGER drive_files_updated_at BEFORE UPDATE ON public.drive_files
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('workspace-drive', 'workspace-drive', false, 104857600)
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 104857600;

DROP POLICY IF EXISTS "Workspace drive read own files" ON storage.objects;
CREATE POLICY "Workspace drive read own files" ON storage.objects
FOR SELECT TO authenticated
USING (bucket_id = 'workspace-drive' AND (storage.foldername(name))[1] = auth.uid()::text);
DROP POLICY IF EXISTS "Workspace drive upload own files" ON storage.objects;
CREATE POLICY "Workspace drive upload own files" ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'workspace-drive' AND (storage.foldername(name))[1] = auth.uid()::text);
DROP POLICY IF EXISTS "Workspace drive update own files" ON storage.objects;
CREATE POLICY "Workspace drive update own files" ON storage.objects
FOR UPDATE TO authenticated
USING (bucket_id = 'workspace-drive' AND (storage.foldername(name))[1] = auth.uid()::text)
WITH CHECK (bucket_id = 'workspace-drive' AND (storage.foldername(name))[1] = auth.uid()::text);
DROP POLICY IF EXISTS "Workspace drive delete own files" ON storage.objects;
CREATE POLICY "Workspace drive delete own files" ON storage.objects
FOR DELETE TO authenticated
USING (bucket_id = 'workspace-drive' AND (storage.foldername(name))[1] = auth.uid()::text);

-- Keep the event-trigger function but remove direct execution grants to API roles.
DO $$
BEGIN
  IF to_regprocedure('public.rls_auto_enable()') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
  END IF;
END;
$$;
