-- Stub minimal du schéma auth de Supabase, pour les tests sur PostgreSQL nu.
-- NE JAMAIS appliquer sur Supabase (le schéma auth y est géré par la plateforme).
create schema if not exists auth;

create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique,
  email_confirmed_at timestamptz,
  is_anonymous boolean not null default false,
  raw_user_meta_data jsonb default '{}'
);

create or replace function auth.jwt() returns jsonb
language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;

create or replace function auth.uid() returns uuid
language sql stable as $$
  select nullif(auth.jwt() ->> 'sub', '')::uuid
$$;

do $$ begin
  if not exists (select from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select from pg_roles where rolname = 'service_role') then
    create role service_role nologin bypassrls;
  end if;
end $$;

grant usage on schema public, auth to anon, authenticated, service_role;

-- Comme les projets Supabase récents : AUCUN droit par défaut sur les nouvelles tables.
-- Chaque migration doit accorder explicitement ses droits (voir 20261202000600_explicit_table_grants.sql).

-- pgcrypto dans le schéma extensions, comme sur Supabase (empreinte des jetons staff).
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
