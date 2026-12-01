-- Fonctions d'accès, RLS et journalisation du cœur.
-- Les privilèges par défaut de Supabase accordent tout à anon/authenticated :
-- la RLS (et les privilèges ci-dessous) est la seule barrière.

-- ---------------------------------------------------------------------------
-- Fonctions d'accès (ne renvoient qu'un booléen ; appelées par les politiques)
-- ---------------------------------------------------------------------------

create function public.is_architect() returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.role_assignments ra
    where ra.user_id = auth.uid() and ra.role = 'architect'
  );
$$;

create function public.has_committee_role(
  p_committee_id uuid,
  p_roles public.app_role[]
) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.role_assignments ra
    where ra.user_id = auth.uid()
      and ra.committee_id = p_committee_id
      and ra.role = any (p_roles)
  );
$$;

create function public.can_manage_committee_access(p_committee_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_architect()
    or (
      coalesce(
        (select ps.committee_managers_enabled from public.platform_settings ps where ps.id),
        false
      )
      and public.has_committee_role(
        p_committee_id, array['committee_manager']::public.app_role[]
      )
    );
$$;

-- Lecture d'un profil tiers : la personne a un rôle dans un comité dont
-- l'utilisateur courant gère les accès. Security definer pour lire
-- role_assignments sans passer par sa propre RLS (évite la récursion).
create function public.can_view_profile(p_profile_id uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.role_assignments ra
    where ra.user_id = p_profile_id
      and ra.committee_id is not null
      and public.can_manage_committee_access(ra.committee_id)
  );
$$;

revoke all on function public.is_architect() from public, anon, authenticated, service_role;
revoke all on function public.has_committee_role(uuid, public.app_role[]) from public, anon, authenticated, service_role;
revoke all on function public.can_manage_committee_access(uuid) from public, anon, authenticated, service_role;
revoke all on function public.can_view_profile(uuid) from public, anon, authenticated, service_role;
grant execute on function public.is_architect() to anon, authenticated, service_role;
grant execute on function public.has_committee_role(uuid, public.app_role[]) to anon, authenticated, service_role;
grant execute on function public.can_manage_committee_access(uuid) to anon, authenticated, service_role;
grant execute on function public.can_view_profile(uuid) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Privilèges de table (défense en profondeur ; TRUNCATE échappe à la RLS)
-- ---------------------------------------------------------------------------

revoke truncate, references, trigger on
  public.programs, public.committees, public.profiles,
  public.role_assignments, public.platform_settings, public.audit_log
  from anon, authenticated;

-- anon : lecture seule, partout.
revoke insert, update, delete on
  public.programs, public.committees, public.profiles,
  public.role_assignments, public.platform_settings, public.audit_log
  from anon;

-- Écritures uniquement via fonctions security definer (RPC de la tâche 5).
revoke insert, update, delete on public.role_assignments, public.audit_log from authenticated;
revoke all on sequence public.audit_log_id_seq from anon, authenticated;

-- Profils : créés par trigger, jamais supprimés directement ; seuls
-- prénom et nom sont modifiables.
revoke insert, update, delete on public.profiles from authenticated;
grant update (first_name, last_name) on public.profiles to authenticated;

-- Paramètres : ligne unique, ni création ni suppression.
revoke insert, delete on public.platform_settings from authenticated;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.programs enable row level security;
alter table public.committees enable row level security;
alter table public.profiles enable row level security;
alter table public.role_assignments enable row level security;
alter table public.platform_settings enable row level security;
alter table public.audit_log enable row level security;

-- programs
create policy programs_select on public.programs
  for select to anon, authenticated
  using (is_active or (select public.is_architect()));
create policy programs_insert on public.programs
  for insert to authenticated
  with check ((select public.is_architect()));
create policy programs_update on public.programs
  for update to authenticated
  using ((select public.is_architect()))
  with check ((select public.is_architect()));
create policy programs_delete on public.programs
  for delete to authenticated
  using ((select public.is_architect()));

-- committees
create policy committees_select on public.committees
  for select to anon, authenticated
  using (true);
create policy committees_insert on public.committees
  for insert to authenticated
  with check ((select public.is_architect()));
create policy committees_update on public.committees
  for update to authenticated
  using ((select public.is_architect()))
  with check ((select public.is_architect()));
create policy committees_delete on public.committees
  for delete to authenticated
  using ((select public.is_architect()));

-- profiles (aucune politique pour anon : 0 ligne)
create policy profiles_select on public.profiles
  for select to authenticated
  using (
    id = (select auth.uid())
    or (select public.is_architect())
    or public.can_view_profile(id)
  );
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- role_assignments : lecture seule ; aucune écriture directe.
create policy role_assignments_select on public.role_assignments
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_architect()));

-- platform_settings
create policy platform_settings_select on public.platform_settings
  for select to anon, authenticated
  using (true);
create policy platform_settings_update on public.platform_settings
  for update to authenticated
  using ((select public.is_architect()))
  with check ((select public.is_architect()));

-- audit_log : lecture architecte ; aucune écriture directe.
create policy audit_log_select on public.audit_log
  for select to authenticated
  using ((select public.is_architect()));

-- ---------------------------------------------------------------------------
-- Journalisation
-- ---------------------------------------------------------------------------

create function public.audit_program_change() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    auth.uid(),
    case tg_op
      when 'INSERT' then 'program.created'
      when 'UPDATE' then 'program.updated'
      else 'program.deleted'
    end,
    'program',
    coalesce(new.id, old.id)::text,
    case tg_op
      when 'INSERT' then jsonb_build_object('new', to_jsonb(new))
      when 'UPDATE' then jsonb_build_object('old_theme', old.theme, 'new_theme', new.theme)
      else jsonb_build_object('old', to_jsonb(old))
    end
  );
  return null;
end;
$$;

create function public.audit_settings_updated() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    auth.uid(),
    'settings.updated',
    'platform_settings',
    null,
    jsonb_build_object('old', to_jsonb(old), 'new', to_jsonb(new))
  );
  return null;
end;
$$;

revoke all on function public.audit_program_change() from public, anon, authenticated, service_role;
revoke all on function public.audit_settings_updated() from public, anon, authenticated, service_role;

create trigger programs_audit
  after insert or update or delete on public.programs
  for each row execute function public.audit_program_change();

create trigger platform_settings_audit_update
  after update on public.platform_settings
  for each row execute function public.audit_settings_updated();
