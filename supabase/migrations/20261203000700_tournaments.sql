-- Tournois : saisons, modèles de catégories, tournois, catégories, ateliers.

create table public.seasons (
  id uuid primary key default gen_random_uuid(),
  label text not null unique,
  starts_on date not null,
  ends_on date not null,
  is_current boolean not null default false,
  constraint seasons_dates_check check (ends_on >= starts_on)
);
create unique index seasons_one_current_idx on public.seasons (is_current) where is_current;

create table public.category_templates (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references public.seasons on delete cascade,
  code text not null,
  label text not null,
  birth_year_min int not null,
  birth_year_max int not null,
  gender_rule text not null check (gender_rule in ('mixed', 'female', 'any')),
  sort_order int not null,
  unique (season_id, code)
);

create table public.tournaments (
  id uuid primary key default gen_random_uuid(),
  committee_id uuid not null references public.committees,
  program_id uuid not null references public.programs,
  season_id uuid not null references public.seasons,
  slug text not null unique check (slug ~ '^[a-z0-9-]{3,80}$'),
  name text not null check (char_length(name) between 3 and 120),
  event_type text not null check (event_type in ('rdv', 'final_departmental', 'final_regional', 'other')),
  starts_on date not null,
  ends_on date not null,
  location text not null default '',
  description text not null default '',
  status text not null default 'draft' check (status in (
    'draft', 'registration_open', 'registration_closed', 'in_progress', 'finished', 'archived'
  )),
  settings jsonb not null,
  finals jsonb not null,
  created_by uuid references public.profiles on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  constraint tournaments_dates_check check (ends_on >= starts_on)
);
create index tournaments_committee_idx on public.tournaments (committee_id);
create index tournaments_season_idx on public.tournaments (season_id);
create index tournaments_program_idx on public.tournaments (program_id);

create table public.tournament_categories (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments on delete cascade,
  label text not null,
  birth_year_min int,
  birth_year_max int,
  gender_rule text not null default 'any' check (gender_rule in ('mixed', 'female', 'any')),
  sort_order int not null default 0,
  check (birth_year_min is null or birth_year_max is null or birth_year_min <= birth_year_max)
);
create index tournament_categories_tournament_idx on public.tournament_categories (tournament_id);

create table public.workshops (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments on delete cascade,
  activity_id uuid not null references public.activities,
  label text not null,
  location_label text not null default '',
  educators text not null default '',
  rule jsonb not null check (rule->>'type' in ('versus', 'cooperation', 'winners', 'ranking', 'contract')),
  duration_minutes int not null check (duration_minutes between 1 and 240),
  sort_order int not null default 0
);
create index workshops_tournament_idx on public.workshops (tournament_id);
create index workshops_activity_idx on public.workshops (activity_id);

-- ---------------------------------------------------------------------------
-- Fonction d'accès : ne révèle pas l'existence d'un tournoi (false dans les deux cas)
-- ---------------------------------------------------------------------------

create function public.can_manage_tournament(p_tournament_id uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_architect()
    or exists (
      select 1 from public.tournaments t
      where t.id = p_tournament_id
        and public.has_committee_role(t.committee_id, array['tournament_manager']::public.app_role[])
    );
$$;
revoke all on function public.can_manage_tournament(uuid) from public, anon, authenticated, service_role;
grant execute on function public.can_manage_tournament(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Privilèges de table (explicites : rien n'est accordé par défaut)
-- ---------------------------------------------------------------------------

revoke truncate, references, trigger on
  public.seasons, public.category_templates, public.tournaments,
  public.tournament_categories, public.workshops
  from anon, authenticated;

-- tournaments et workshops : droits anon colonne par colonne. On retire d'abord tout
-- droit de table (anciens privilèges par défaut de Supabase : « grant all to anon »),
-- sans quoi la restriction par colonne n'aurait aucun effet.
revoke all on public.tournaments, public.workshops from anon;

grant select on
  public.seasons, public.category_templates, public.tournament_categories
to anon;
-- Tournois : tout sauf created_by (identifiant du profil du chargé). Garder en phase
-- avec TOURNAMENT_COLUMNS (src/lib/tournaments/access.ts) et les pages publiques.
grant select (
  id, committee_id, program_id, season_id, slug, name, event_type, starts_on, ends_on,
  location, description, status, settings, finals, created_at
) on public.tournaments to anon;
-- Ateliers : les prénoms des éducateurs (educators) ne sont pas publics.
grant select (id, tournament_id, activity_id, label, location_label, rule, duration_minutes, sort_order)
  on public.workshops to anon;
grant select on
  public.seasons, public.category_templates, public.tournaments,
  public.tournament_categories, public.workshops
to authenticated;
-- Saisons et modèles de catégories : lecture seule via l'API (gérés par migration / service).
grant insert, update, delete on
  public.tournaments, public.tournament_categories, public.workshops
to authenticated;
grant select, insert, update, delete on
  public.seasons, public.category_templates, public.tournaments,
  public.tournament_categories, public.workshops
to service_role;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.seasons enable row level security;
alter table public.category_templates enable row level security;
alter table public.tournaments enable row level security;
alter table public.tournament_categories enable row level security;
alter table public.workshops enable row level security;

create policy seasons_select on public.seasons
  for select to anon, authenticated using (true);
create policy category_templates_select on public.category_templates
  for select to anon, authenticated using (true);

-- tournaments : la lecture teste le comité directement (et non can_manage_tournament,
-- dont la sous-requête ne voit pas la ligne en cours d'insertion : INSERT ... RETURNING).
create policy tournaments_select_anon on public.tournaments
  for select to anon
  using (status <> 'draft');
create policy tournaments_select_auth on public.tournaments
  for select to authenticated
  using (
    status <> 'draft'
    or (select public.is_architect())
    or (select public.has_committee_role(
      committee_id, array['tournament_manager']::public.app_role[]
    ))
  );
create policy tournaments_insert on public.tournaments
  for insert to authenticated
  with check (
    (select public.is_architect())
    or (
      status = 'draft'
      and (select public.has_committee_role(
        committee_id, array['tournament_manager']::public.app_role[]
      ))
    )
  );
create policy tournaments_update on public.tournaments
  for update to authenticated
  using ((select public.can_manage_tournament(id)))
  with check ((select public.can_manage_tournament(id)));
create policy tournaments_delete on public.tournaments
  for delete to authenticated
  using ((select public.can_manage_tournament(id)));

-- tournament_categories
create policy tournament_categories_select_anon on public.tournament_categories
  for select to anon
  using (exists (
    select 1 from public.tournaments t
    where t.id = tournament_id and t.status <> 'draft'
  ));
create policy tournament_categories_select_auth on public.tournament_categories
  for select to authenticated
  using (
    exists (
      select 1 from public.tournaments t
      where t.id = tournament_id and t.status <> 'draft'
    )
    or (select public.can_manage_tournament(tournament_id))
  );
create policy tournament_categories_insert on public.tournament_categories
  for insert to authenticated
  with check ((select public.can_manage_tournament(tournament_id)));
create policy tournament_categories_update on public.tournament_categories
  for update to authenticated
  using ((select public.can_manage_tournament(tournament_id)))
  with check ((select public.can_manage_tournament(tournament_id)));
create policy tournament_categories_delete on public.tournament_categories
  for delete to authenticated
  using ((select public.can_manage_tournament(tournament_id)));

-- workshops
create policy workshops_select_anon on public.workshops
  for select to anon
  using (exists (
    select 1 from public.tournaments t
    where t.id = tournament_id and t.status <> 'draft'
  ));
create policy workshops_select_auth on public.workshops
  for select to authenticated
  using (
    exists (
      select 1 from public.tournaments t
      where t.id = tournament_id and t.status <> 'draft'
    )
    or (select public.can_manage_tournament(tournament_id))
  );
create policy workshops_insert on public.workshops
  for insert to authenticated
  with check ((select public.can_manage_tournament(tournament_id)));
create policy workshops_update on public.workshops
  for update to authenticated
  using ((select public.can_manage_tournament(tournament_id)))
  with check ((select public.can_manage_tournament(tournament_id)));
create policy workshops_delete on public.workshops
  for delete to authenticated
  using ((select public.can_manage_tournament(tournament_id)));

-- ---------------------------------------------------------------------------
-- Garde-fous : comité figé, transitions de statut, suppression en brouillon
-- (transitions identiques à canTransition, src/domain/tournament/status.ts)
-- ---------------------------------------------------------------------------

create function public.tournaments_guard() returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.committee_id is distinct from old.committee_id
     and (select auth.uid()) is not null
     and not (select public.is_architect()) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  if new.created_by is distinct from old.created_by
     and (select auth.uid()) is not null
     and not (select public.is_architect()) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  if new.status is distinct from old.status and not (
    (old.status = 'draft' and new.status in ('registration_open', 'in_progress'))
    or (old.status = 'registration_open' and new.status in ('registration_closed', 'in_progress'))
    or (old.status = 'registration_closed' and new.status in ('registration_open', 'in_progress'))
    or (old.status = 'in_progress' and new.status = 'finished')
    or (old.status = 'finished' and new.status = 'archived')
  ) then
    raise exception 'INVALID_STATUS_TRANSITION' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke execute on function public.tournaments_guard() from public, anon, authenticated;

create trigger tournaments_guard
  before update on public.tournaments
  for each row execute function public.tournaments_guard();

-- Insertion : un non-architecte crée toujours un brouillon et en est l'auteur.
create function public.tournaments_insert_guard() returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and not (select public.is_architect()) then
    if new.status <> 'draft' then
      raise exception 'INVALID_STATUS_TRANSITION' using errcode = 'P0001';
    end if;
    new.created_by := (select auth.uid());
  end if;
  return new;
end;
$$;
revoke execute on function public.tournaments_insert_guard() from public, anon, authenticated;

create trigger tournaments_insert_guard
  before insert on public.tournaments
  for each row execute function public.tournaments_insert_guard();

create function public.tournaments_delete_guard() returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if old.status <> 'draft' then
    raise exception 'TOURNAMENT_NOT_DRAFT' using errcode = 'P0001';
  end if;
  return old;
end;
$$;
revoke execute on function public.tournaments_delete_guard() from public, anon, authenticated;

create trigger tournaments_delete_guard
  before delete on public.tournaments
  for each row execute function public.tournaments_delete_guard();

-- ---------------------------------------------------------------------------
-- Audit
-- ---------------------------------------------------------------------------

create function public.audit_tournament_change() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.audit_log (actor_id, action, entity, entity_id, details)
    values (auth.uid(), 'tournament.created', 'tournament', new.id::text,
      jsonb_build_object('name', new.name, 'committee_id', new.committee_id, 'status', new.status));
  elsif new.status is distinct from old.status then
    insert into public.audit_log (actor_id, action, entity, entity_id, details)
    values (auth.uid(), 'tournament.status_changed', 'tournament', new.id::text,
      jsonb_build_object('from', old.status, 'to', new.status));
  end if;
  return null;
end;
$$;
revoke execute on function public.audit_tournament_change() from public, anon, authenticated;

create trigger audit_tournament_change
  after insert or update on public.tournaments
  for each row execute function public.audit_tournament_change();

-- ---------------------------------------------------------------------------
-- Ateliers : l'activité doit être disponible pour ce tournoi
-- ---------------------------------------------------------------------------

create function public.workshops_check_activity() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE'
     and new.activity_id = old.activity_id
     and new.tournament_id = old.tournament_id then
    return new;
  end if;
  if not exists (
    select 1
    from public.activities a
    join public.tournaments t on t.id = new.tournament_id
    where a.id = new.activity_id
      and a.program_id = t.program_id
      and not a.is_archived
      and (a.committee_id is null or a.committee_id = t.committee_id)
  ) then
    raise exception 'ACTIVITY_NOT_AVAILABLE' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke execute on function public.workshops_check_activity() from public, anon, authenticated;

create trigger workshops_check_activity
  before insert or update on public.workshops
  for each row execute function public.workshops_check_activity();
