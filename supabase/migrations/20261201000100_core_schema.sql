-- Schéma cœur : dispositifs, comités, profils, rôles, paramètres, audit.
-- La RLS est ajoutée par la migration suivante (tâche 4).

create type public.app_role as enum
  ('architect', 'committee_manager', 'tournament_manager', 'staff');

create table public.programs (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  theme jsonb not null,
  is_active boolean not null default true,
  created_at timestamptz default now()
);

create table public.committees (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  name text not null,
  department text not null,
  region text,
  is_active boolean default true
);

-- email nullable : le staff accède via une session anonyme Supabase.
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  email text,
  first_name text,
  last_name text,
  is_anonymous boolean not null default false,
  created_at timestamptz default now()
);

create table public.role_assignments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  role public.app_role not null,
  committee_id uuid references public.committees,
  tournament_id uuid, -- clé étrangère ajoutée au module 2
  granted_by uuid references public.profiles on delete set null,
  created_at timestamptz default now(),
  constraint role_assignments_scope_unique
    unique nulls not distinct (user_id, role, committee_id, tournament_id),
  constraint role_assignments_scope_check check (
    case role
      when 'architect' then committee_id is null and tournament_id is null
      when 'committee_manager' then committee_id is not null and tournament_id is null
      when 'tournament_manager' then committee_id is not null and tournament_id is null
      when 'staff' then tournament_id is not null
    end
  )
);

create index role_assignments_user_idx on public.role_assignments (user_id);
create index role_assignments_committee_idx on public.role_assignments (committee_id);

create table public.platform_settings (
  id boolean primary key default true check (id),
  public_refresh_seconds integer not null default 10
    check (public_refresh_seconds between 3 and 120),
  committee_managers_enabled boolean not null default false
);

insert into public.platform_settings (id) values (true) on conflict do nothing;

create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid,
  action text not null,
  entity text not null,
  entity_id text,
  details jsonb not null default '{}',
  created_at timestamptz default now()
);

-- Création automatique du profil à l'inscription (y compris session anonyme).
create function public.handle_new_user() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, first_name, last_name, is_anonymous)
  values (
    new.id,
    new.email,
    new.raw_user_meta_data ->> 'first_name',
    new.raw_user_meta_data ->> 'last_name',
    coalesce(new.is_anonymous, false)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

revoke all on function public.handle_new_user() from public, anon, authenticated;
