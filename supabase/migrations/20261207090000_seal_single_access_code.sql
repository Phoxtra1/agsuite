-- SEAL: one server-verified administrator access code.
-- Legacy admin_credentials rows are intentionally retained; the new route no longer uses them.
create table if not exists public.seal_admin_config (
  id boolean primary key default true check (id is true),
  code_salt text not null,
  code_hash text not null,
  failed_attempts integer not null default 0 check (failed_attempts >= 0),
  locked_until timestamptz,
  session_version bigint not null default 1 check (session_version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.seal_admin_config enable row level security;
alter table public.seal_admin_config force row level security;

-- Only the Edge Function's service-role client may read or mutate this secret-bearing row.
revoke all on table public.seal_admin_config from anon, authenticated;
grant all on table public.seal_admin_config to service_role;

comment on table public.seal_admin_config is
  'Private SEAL administrator access-code verifier and lockout state. Never expose through the Data API.';
