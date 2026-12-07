-- Module 3a : planning de rotation, rencontres et publication.
-- Les migrations jusqu'à 20261204000850 sont en production : rien n'y est modifié.
--
-- Tables : schedules (1 par tournoi), schedule_days, schedule_breaks (déroulé),
-- matches (rencontres), match_teams (équipes d'une rencontre). Aucun droit anon ;
-- lecture authenticated réservée au chargé (RLS), aucune écriture directe : tout
-- passe par save_schedule / publish_schedule / unpublish_schedule (security
-- definer, message d'erreur = code, errcode P0001). Le public et le staff lisent
-- l'instantané publié par public_schedule / staff_schedule.
--
-- Publication : publish_schedule copie un instantané JSON (fourni par le
-- navigateur, qui calcule les horaires) dans published_snapshot. Modifier le
-- planning ensuite ne touche pas à cet instantané : le public voit toujours la
-- dernière version publiée jusqu'à republication ou dépublication.

-- ---------------------------------------------------------------------------
-- Catalogue : format de rupture par activité ; ateliers : en rotation ou non
-- ---------------------------------------------------------------------------

alter table public.activities
  add column rupture_format text not null default 'together'
    constraint activities_rupture_format_check
    check (rupture_format in ('together', 'duels', 'passages', 'free'));

-- Pré-réglages du catalogue officiel (déjà présent en production). Rejouable.
update public.activities
set rupture_format = case name
  when '1 contre 1' then 'duels'
  when 'Agilité' then 'together'
  when 'Parkour/Workout' then 'together'
  when 'Talent UFO STREET' then 'passages'
end
where committee_id is null
  and family_id = 'rupture'
  and name in ('1 contre 1', 'Agilité', 'Parkour/Workout', 'Talent UFO STREET');

alter table public.workshops add column in_rotation boolean not null default true;

-- Ateliers existants : les ruptures et les défis (règle « contract », ex. 11 Story)
-- ne tournent pas.
update public.workshops w
set in_rotation = false
from public.activities a
where a.id = w.activity_id
  and (a.family_id = 'rupture' or w.rule ->> 'type' = 'contract');

-- La duplication d'un tournoi garde in_rotation (reprend la fonction de 000730 à
-- l'identique, sauf cette colonne ; droits conservés par create or replace).
create or replace function public.duplicate_tournament(
  p_source_id uuid,
  p_name text,
  p_starts_on date,
  p_ends_on date,
  p_slug text
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_src public.tournaments;
  v_settings jsonb;
  v_configured jsonb;
  v_season_id uuid;
  v_new_id uuid;
begin
  -- Tournoi inconnu et absence de droits renvoient le même code.
  if v_uid is null or p_source_id is null
     or not public.can_manage_tournament(p_source_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  select * into v_src from public.tournaments t where t.id = p_source_id;
  if not found then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  if p_name is null or char_length(p_name) not between 3 and 120
     or p_starts_on is null or p_ends_on is null or p_ends_on < p_starts_on then
    raise exception 'INVALID_TOURNAMENT' using errcode = 'P0001';
  end if;

  if p_slug is null or p_slug !~ '^[a-z0-9-]{3,80}$' then
    raise exception 'INVALID_SLUG' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.tournaments t where t.slug = p_slug) then
    raise exception 'SLUG_TAKEN' using errcode = 'P0001';
  end if;

  select s.id into v_season_id from public.seasons s where s.is_current;
  if v_season_id is null then
    raise exception 'INVALID_TOURNAMENT' using errcode = 'P0001';
  end if;

  v_settings := v_src.settings;
  if jsonb_typeof(v_settings -> 'registration') = 'object' then
    v_settings := jsonb_set(v_settings, '{registration,closesAt}', 'null'::jsonb);
  end if;
  if jsonb_typeof(v_settings -> 'configured') = 'object' then
    select coalesce(jsonb_object_agg(c.key, false), '{}'::jsonb) into v_configured
    from jsonb_each(v_settings -> 'configured') c;
    v_settings := jsonb_set(v_settings, '{configured}', v_configured);
  end if;

  begin
    insert into public.tournaments (
      committee_id, program_id, season_id, slug, name, event_type,
      starts_on, ends_on, location, description, status, settings, finals, created_by
    ) values (
      v_src.committee_id, v_src.program_id, v_season_id, p_slug, p_name, v_src.event_type,
      p_starts_on, p_ends_on, v_src.location, v_src.description, 'draft',
      v_settings, v_src.finals, v_uid
    ) returning id into v_new_id;
  exception when unique_violation then
    -- Course avec une création concurrente du même slug.
    raise exception 'SLUG_TAKEN' using errcode = 'P0001';
  end;

  insert into public.tournament_categories (
    tournament_id, label, birth_year_min, birth_year_max, gender_rule, sort_order
  )
  select v_new_id, c.label, c.birth_year_min, c.birth_year_max, c.gender_rule, c.sort_order
  from public.tournament_categories c
  where c.tournament_id = p_source_id;

  -- Seuls les ateliers dont l'activité est encore disponible pour le tournoi.
  insert into public.workshops (
    tournament_id, activity_id, label, location_label, educators, rule,
    duration_minutes, sort_order, in_rotation
  )
  select v_new_id, w.activity_id, w.label, w.location_label, w.educators, w.rule,
    w.duration_minutes, w.sort_order, w.in_rotation
  from public.workshops w
  join public.activities a on a.id = w.activity_id
  where w.tournament_id = p_source_id
    and a.program_id = v_src.program_id
    and not a.is_archived
    and (a.committee_id is null or a.committee_id = v_src.committee_id);

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (v_uid, 'tournament.duplicated', 'tournament', v_new_id::text,
    jsonb_build_object('source_id', p_source_id, 'tournament_id', v_new_id));

  return v_new_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.schedules (
  tournament_id uuid primary key references public.tournaments on delete cascade,
  -- Réponses de l'assistant, rechargées pour une régénération (scénario, mode impair, graine…).
  settings jsonb not null default '{}',
  scenario text not null check (scenario in (
    'single_day', 'split_two_days', 'rotation_then_finals', 'category_per_day', 'full_each_day'
  )),
  round_minutes int not null check (round_minutes between 1 and 240),
  odd_team_mode text not null default 'bye' check (odd_team_mode in ('bye', 'trio')),
  seed bigint not null default 0,
  -- Contrôle de concurrence : incrémenté à chaque save_schedule.
  revision int not null default 0 check (revision >= 0),
  -- 'published' : la révision courante est celle qui a été publiée ; 'draft' : modifiée depuis.
  status text not null default 'draft' check (status in ('draft', 'published')),
  -- Dernière version publiée, servie au public et au staff (null = non publié).
  published_version int not null default 0 check (published_version >= 0),
  -- Révision du planning qui a été publiée ; status = 'published' ssi revision = published_revision.
  published_revision int not null default 0 check (published_revision >= 0),
  published_at timestamptz,
  published_snapshot jsonb check (published_snapshot is null or jsonb_typeof(published_snapshot) = 'object'),
  updated_at timestamptz not null default now()
);

-- Les clés vers ateliers, catégories et équipes sont différées : supprimer un élément encore
-- planifié reste refusé (23503, à la validation), mais la suppression en cascade d'un tournoi
-- (qui emporte aussi le planning) n'est pas bloquée par l'ordre de traitement.
create table public.schedule_days (
  tournament_id uuid not null references public.tournaments on delete cascade,
  day_index int not null check (day_index between 1 and 31),
  date date not null,
  start_time time not null,
  target_end_time time,
  round_count int not null check (round_count between 0 and 100),
  -- null = toutes les catégories ; sinon celles qui jouent ce jour-là.
  category_ids uuid[] check (category_ids is null or cardinality(category_ids) > 0),
  primary key (tournament_id, day_index)
);

create table public.schedule_breaks (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments on delete cascade,
  day_index int not null,
  -- Numéro de tour global ; 0 (ou le dernier tour de la veille) = début de journée.
  after_round int not null check (after_round >= 0),
  kind text not null check (kind in ('rupture', 'story', 'show', 'ceremony', 'snack', 'pause')),
  label text not null check (char_length(label) <= 120),
  minutes int not null check (minutes between 0 and 480),
  sort_order int not null default 0,
  workshop_id uuid references public.workshops deferrable initially deferred,
  rupture_format text check (rupture_format in ('together', 'duels', 'passages', 'free')),
  foreign key (tournament_id, day_index)
    references public.schedule_days (tournament_id, day_index) on delete cascade,
  constraint schedule_breaks_rupture_check check (
    (kind = 'rupture' and workshop_id is not null and rupture_format is not null)
    or (kind <> 'rupture' and workshop_id is null and rupture_format is null)
  )
);
create index schedule_breaks_tournament_idx on public.schedule_breaks (tournament_id, day_index, after_round, sort_order);

create table public.matches (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments on delete cascade,
  phase text not null check (phase in ('rotation', 'rupture')),
  round int check (round >= 1),
  break_id uuid references public.schedule_breaks on delete cascade,
  workshop_id uuid not null references public.workshops deferrable initially deferred,
  category_id uuid not null references public.tournament_categories deferrable initially deferred,
  -- Le module 4 ajoutera les autres statuts.
  status text not null default 'planned' constraint matches_status_check check (status in ('planned')),
  -- Passé à vrai par le module 4 à la première saisie de résultat : le planning n'est
  -- alors plus remplaçable.
  result_locked boolean not null default false,
  constraint matches_phase_shape check (
    (phase = 'rotation' and round is not null and break_id is null)
    or (phase = 'rupture' and round is null and break_id is not null)
  )
);
create unique index matches_rotation_workshop_idx
  on public.matches (tournament_id, round, workshop_id) where phase = 'rotation';
create index matches_break_idx on public.matches (break_id);
create index matches_workshop_idx on public.matches (workshop_id);
create index matches_category_idx on public.matches (category_id);

create table public.match_teams (
  match_id uuid not null references public.matches on delete cascade,
  team_id uuid not null references public.teams deferrable initially deferred,
  position int not null check (position >= 1),
  planned_at timestamptz,
  primary key (match_id, team_id),
  constraint match_teams_position_key unique (match_id, position)
);
create index match_teams_team_idx on public.match_teams (team_id);

-- ---------------------------------------------------------------------------
-- Droits et RLS : lecture par le chargé uniquement, aucune écriture directe
-- ---------------------------------------------------------------------------

revoke all on public.schedules, public.schedule_days, public.schedule_breaks,
  public.matches, public.match_teams from public, anon, authenticated, service_role;
grant select on public.schedules, public.schedule_days, public.schedule_breaks,
  public.matches, public.match_teams to authenticated, service_role;

alter table public.schedules enable row level security;
alter table public.schedule_days enable row level security;
alter table public.schedule_breaks enable row level security;
alter table public.matches enable row level security;
alter table public.match_teams enable row level security;

create policy schedules_select on public.schedules
  for select to authenticated
  using ((select public.can_manage_tournament(tournament_id)));
create policy schedule_days_select on public.schedule_days
  for select to authenticated
  using ((select public.can_manage_tournament(tournament_id)));
create policy schedule_breaks_select on public.schedule_breaks
  for select to authenticated
  using ((select public.can_manage_tournament(tournament_id)));
create policy matches_select on public.matches
  for select to authenticated
  using ((select public.can_manage_tournament(tournament_id)));
create policy match_teams_select on public.match_teams
  for select to authenticated
  using (exists (
    select 1 from public.matches m
    where m.id = match_id and (select public.can_manage_tournament(m.tournament_id))
  ));

-- ---------------------------------------------------------------------------
-- save_schedule : remplace tout le planning, tout ou rien
-- ---------------------------------------------------------------------------

create function public.save_schedule(
  p_tournament_id uuid,
  p_expected_revision int,
  p_schedule jsonb
) returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_t public.tournaments;
  v_revision int;
  v_settings jsonb;
  v_scenario text;
  v_odd text;
  v_round_minutes int;
  v_prev_teams uuid[];
  v_rounds int;
  v_break_ids uuid[] := '{}';
  v_break_id uuid;
  v_break_idx int;
  v_match_id uuid;
  v_cat uuid[];
  v_kind text;
  v_format text;
  v_ws_id uuid;
  v_ws_tournament uuid;
  v_ws_in_rotation boolean;
  v_ws_rule text;
  v_ws_family text;
  v_ws_format text;
  v_phase text;
  v_round int;
  v_category uuid;
  v_n_teams int;
  v_team_status text;
  v_team_category uuid;
  v_team_tournament uuid;
  v_team_id uuid;
  v_constraint text;
  v_n_days int;
  v_n_breaks int;
  v_n_matches int;
  d record;
  b record;
  m record;
  tm record;
begin
  -- Tournoi inconnu et absence de droits renvoient le même code.
  if v_uid is null or p_tournament_id is null or not public.can_manage_tournament(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  -- Verrou de ligne sur le tournoi (FOR NO KEY UPDATE) : sérialise les enregistrements et
  -- publications concurrents d'un même tournoi. Il est compatible avec le FOR KEY SHARE que
  -- prennent les clés étrangères, donc il ne bloque pas les inscriptions ; il entre en
  -- conflit avec un autre FOR NO KEY UPDATE / UPDATE sur la même ligne.
  select * into v_t from public.tournaments t where t.id = p_tournament_id for no key update;
  if not found then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_t.status in ('finished', 'archived') then
    raise exception 'SCHEDULE_TOURNAMENT_CLOSED' using errcode = 'P0001';
  end if;

  select s.revision into v_revision from public.schedules s where s.tournament_id = p_tournament_id;
  v_revision := coalesce(v_revision, 0);
  if p_expected_revision is null or p_expected_revision <> v_revision then
    raise exception 'SCHEDULE_STALE' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.matches mt where mt.tournament_id = p_tournament_id and mt.result_locked) then
    raise exception 'SCHEDULE_RESULTS_LOCKED' using errcode = 'P0001';
  end if;

  -- Équipes déjà au planning : une équipe forfait y reste.
  select coalesce(array_agg(distinct mt.team_id), '{}') into v_prev_teams
  from public.match_teams mt
  join public.matches ma on ma.id = mt.match_id
  where ma.tournament_id = p_tournament_id;

  -- Tout défaut de forme de la charge utile (classes SQLSTATE 22 : données, 23 : intégrité)
  -- devient SCHEDULE_INVALID ; les codes métier (P0001) et toute autre erreur passent tels quels.
  begin
    if jsonb_typeof(p_schedule) <> 'object'
       or jsonb_typeof(p_schedule -> 'settings') <> 'object'
       or jsonb_typeof(p_schedule -> 'days') <> 'array'
       or coalesce(jsonb_typeof(p_schedule -> 'breaks'), 'array') <> 'array'
       or coalesce(jsonb_typeof(p_schedule -> 'matches'), 'array') <> 'array' then
      raise exception 'SCHEDULE_INVALID' using errcode = 'P0001';
    end if;
    v_settings := p_schedule -> 'settings';
    v_scenario := v_settings ->> 'scenario';
    v_odd := coalesce(v_settings ->> 'oddTeamMode', 'bye');
    v_round_minutes := (p_schedule ->> 'roundMinutes')::int;
    if v_scenario is null or v_round_minutes is null
       or jsonb_array_length(p_schedule -> 'days') > 31
       or jsonb_array_length(coalesce(p_schedule -> 'breaks', '[]')) > 300
       or jsonb_array_length(coalesce(p_schedule -> 'matches', '[]')) > 3000 then
      raise exception 'SCHEDULE_INVALID' using errcode = 'P0001';
    end if;
    if jsonb_array_length(p_schedule -> 'days') = 0 then
      raise exception 'SCHEDULE_EMPTY' using errcode = 'P0001';
    end if;

    -- Remplacement : on repart d'un planning vide (les rencontres d'abord, puis les
    -- blocs, puis les jours ; match_teams suit en cascade).
    delete from public.matches where tournament_id = p_tournament_id;
    delete from public.schedule_breaks where tournament_id = p_tournament_id;
    delete from public.schedule_days where tournament_id = p_tournament_id;

    insert into public.schedules (
      tournament_id, settings, scenario, round_minutes, odd_team_mode, seed, revision, status, updated_at
    ) values (
      p_tournament_id, v_settings, v_scenario, v_round_minutes, v_odd,
      coalesce((v_settings ->> 'seed')::bigint, 0), 1, 'draft', now()
    )
    on conflict (tournament_id) do update set
      settings = excluded.settings,
      scenario = excluded.scenario,
      round_minutes = excluded.round_minutes,
      odd_team_mode = excluded.odd_team_mode,
      seed = excluded.seed,
      revision = public.schedules.revision + 1,
      status = 'draft',
      updated_at = now()
    returning revision into v_revision;

    -- Jours
    for d in select e.value from jsonb_array_elements(p_schedule -> 'days') as e(value) loop
      if (d.value ->> 'date')::date < v_t.starts_on or (d.value ->> 'date')::date > v_t.ends_on then
        raise exception 'SCHEDULE_DAY_OUT_OF_RANGE' using errcode = 'P0001';
      end if;
      v_cat := case
        when jsonb_typeof(d.value -> 'categoryIds') = 'array'
          then array(select jsonb_array_elements_text(d.value -> 'categoryIds')::uuid)
        else null
      end;
      if v_cat is not null and exists (
        select 1 from unnest(v_cat) as c(id)
        where not exists (
          select 1 from public.tournament_categories tc
          where tc.id = c.id and tc.tournament_id = p_tournament_id
        )
      ) then
        raise exception 'SCHEDULE_INVALID' using errcode = 'P0001';
      end if;
      insert into public.schedule_days (
        tournament_id, day_index, date, start_time, target_end_time, round_count, category_ids
      ) values (
        p_tournament_id,
        (d.value ->> 'dayIndex')::int,
        (d.value ->> 'date')::date,
        (d.value ->> 'startTime')::time,
        (d.value ->> 'targetEndTime')::time,
        (d.value ->> 'roundCount')::int,
        v_cat
      );
    end loop;
    select coalesce(sum(sd.round_count), 0)::int into v_rounds
    from public.schedule_days sd where sd.tournament_id = p_tournament_id;

    -- Blocs du déroulé (l'ordre du tableau fixe breakIndex, base 0)
    for b in select e.value from jsonb_array_elements(coalesce(p_schedule -> 'breaks', '[]')) as e(value) loop
      v_kind := b.value ->> 'kind';
      if (b.value ->> 'afterRound')::int not between 0 and v_rounds then
        raise exception 'SCHEDULE_ROUND_OUT_OF_RANGE' using errcode = 'P0001';
      end if;
      v_ws_id := null;
      v_format := null;
      if v_kind = 'rupture' then
        v_ws_id := (b.value ->> 'workshopId')::uuid;
        select w.tournament_id, a.family_id, a.rupture_format
          into v_ws_tournament, v_ws_family, v_ws_format
        from public.workshops w
        join public.activities a on a.id = w.activity_id
        where w.id = v_ws_id;
        if not found or v_ws_tournament <> p_tournament_id or v_ws_family <> 'rupture' then
          raise exception 'SCHEDULE_WORKSHOP_INVALID' using errcode = 'P0001';
        end if;
        v_format := coalesce(b.value ->> 'ruptureFormat', v_ws_format);
      end if;
      insert into public.schedule_breaks (
        tournament_id, day_index, after_round, kind, label, minutes, sort_order, workshop_id, rupture_format
      ) values (
        p_tournament_id,
        (b.value ->> 'dayIndex')::int,
        (b.value ->> 'afterRound')::int,
        v_kind,
        coalesce(b.value ->> 'label', ''),
        (b.value ->> 'minutes')::int,
        coalesce((b.value ->> 'sortOrder')::int, 0),
        v_ws_id,
        v_format
      ) returning id into v_break_id;
      v_break_ids := array_append(v_break_ids, v_break_id);
    end loop;

    -- Un bloc se place dans la journée à laquelle il appartient : jour 1 accepte 0..r1 ;
    -- jour d > 1 accepte r0..r1 (r0 = tours des jours précédents : fin de la veille = début
    -- de journée). dayIndex lève l'ambiguïté ; un tour d'une autre journée est refusé.
    if exists (
      select 1
      from public.schedule_breaks sb
      join (
        select sd.day_index,
          sum(sd.round_count) over (order by sd.day_index) - sd.round_count as r0,
          sum(sd.round_count) over (order by sd.day_index) as r1
        from public.schedule_days sd where sd.tournament_id = p_tournament_id
      ) dc on dc.day_index = sb.day_index
      where sb.tournament_id = p_tournament_id
        and (sb.after_round < dc.r0 or sb.after_round > dc.r1)
    ) then
      raise exception 'SCHEDULE_ROUND_OUT_OF_RANGE' using errcode = 'P0001';
    end if;

    -- Rencontres
    for m in select e.value from jsonb_array_elements(coalesce(p_schedule -> 'matches', '[]')) as e(value) loop
      v_phase := m.value ->> 'phase';
      if v_phase not in ('rotation', 'rupture') or jsonb_typeof(m.value -> 'teams') <> 'array' then
        raise exception 'SCHEDULE_INVALID' using errcode = 'P0001';
      end if;
      v_n_teams := jsonb_array_length(m.value -> 'teams');
      if v_n_teams < 1 or v_n_teams > 64 then
        raise exception 'SCHEDULE_TEAM_INVALID' using errcode = 'P0001';
      end if;

      v_ws_id := (m.value ->> 'workshopId')::uuid;
      select w.tournament_id, w.in_rotation, w.rule ->> 'type', a.family_id
        into v_ws_tournament, v_ws_in_rotation, v_ws_rule, v_ws_family
      from public.workshops w
      join public.activities a on a.id = w.activity_id
      where w.id = v_ws_id;
      if not found or v_ws_tournament <> p_tournament_id then
        raise exception 'SCHEDULE_WORKSHOP_INVALID' using errcode = 'P0001';
      end if;

      v_category := (m.value ->> 'categoryId')::uuid;
      if not exists (
        select 1 from public.tournament_categories tc
        where tc.id = v_category and tc.tournament_id = p_tournament_id
      ) then
        raise exception 'SCHEDULE_INVALID' using errcode = 'P0001';
      end if;

      v_round := null;
      v_break_id := null;
      if v_phase = 'rotation' then
        if not v_ws_in_rotation then
          raise exception 'SCHEDULE_WORKSHOP_INVALID' using errcode = 'P0001';
        end if;
        v_round := (m.value ->> 'round')::int;
        if v_round is null or v_round not between 1 and v_rounds then
          raise exception 'SCHEDULE_ROUND_OUT_OF_RANGE' using errcode = 'P0001';
        end if;
        if v_n_teams not between 2 and 3 then
          raise exception 'SCHEDULE_TEAM_INVALID' using errcode = 'P0001';
        end if;
        if v_n_teams = 3 and v_ws_rule = 'versus' then
          raise exception 'SCHEDULE_TRIO_NOT_ALLOWED' using errcode = 'P0001';
        end if;
      else
        v_break_idx := (m.value ->> 'breakIndex')::int;
        if v_break_idx is null or v_break_idx not between 0 and coalesce(array_length(v_break_ids, 1), 0) - 1 then
          raise exception 'SCHEDULE_INVALID' using errcode = 'P0001';
        end if;
        v_break_id := v_break_ids[v_break_idx + 1];
        if v_ws_family <> 'rupture' or not exists (
          select 1 from public.schedule_breaks sb
          where sb.id = v_break_id and sb.kind = 'rupture' and sb.workshop_id = v_ws_id
        ) then
          raise exception 'SCHEDULE_WORKSHOP_INVALID' using errcode = 'P0001';
        end if;
      end if;

      begin
        insert into public.matches (tournament_id, phase, round, break_id, workshop_id, category_id)
        values (p_tournament_id, v_phase, v_round, v_break_id, v_ws_id, v_category)
        returning id into v_match_id;
      exception when unique_violation then
        raise exception 'SCHEDULE_WORKSHOP_TWICE_IN_ROUND' using errcode = 'P0001';
      end;

      for tm in
        select e.value, e.ordinality
        from jsonb_array_elements(m.value -> 'teams') with ordinality as e(value, ordinality)
      loop
        v_team_id := (tm.value ->> 'teamId')::uuid;
        select t.status, t.category_id, t.tournament_id
          into v_team_status, v_team_category, v_team_tournament
        from public.teams t where t.id = v_team_id;
        if not found or v_team_tournament <> p_tournament_id
           or not (v_team_status in ('confirmed', 'present')
                   or (v_team_status = 'forfeit' and v_team_id = any (v_prev_teams))) then
          raise exception 'SCHEDULE_TEAM_INVALID' using errcode = 'P0001';
        end if;
        if v_team_category <> v_category then
          raise exception 'SCHEDULE_CATEGORY_MIX' using errcode = 'P0001';
        end if;
        begin
          insert into public.match_teams (match_id, team_id, position, planned_at)
          values (
            v_match_id, v_team_id,
            coalesce((tm.value ->> 'position')::int, tm.ordinality::int),
            (tm.value ->> 'plannedAt')::timestamptz
          );
        exception when unique_violation then
          get stacked diagnostics v_constraint = constraint_name;
          if v_constraint = 'match_teams_position_key' then
            raise exception 'SCHEDULE_TEAM_INVALID' using errcode = 'P0001';
          end if;
          raise exception 'SCHEDULE_TEAM_TWICE_IN_ROUND' using errcode = 'P0001';
        end;
      end loop;
    end loop;

    -- Une équipe au plus une fois par tour (rotation) et par bloc (rupture).
    if exists (
      select 1
      from public.match_teams mt
      join public.matches ma on ma.id = mt.match_id
      where ma.tournament_id = p_tournament_id
      group by mt.team_id, ma.phase, coalesce(ma.round::text, ma.break_id::text)
      having count(*) > 1
    ) then
      raise exception 'SCHEDULE_TEAM_TWICE_IN_ROUND' using errcode = 'P0001';
    end if;

    -- Catégories du jour : une rencontre n'est planifiée que pour une catégorie qui joue ce jour-là.
    if exists (
      select 1
      from public.matches ma
      join (
        select sd.day_index, sd.category_ids,
          sum(sd.round_count) over (order by sd.day_index) - sd.round_count as r0,
          sum(sd.round_count) over (order by sd.day_index) as r1
        from public.schedule_days sd where sd.tournament_id = p_tournament_id
      ) dc on (ma.phase = 'rotation' and ma.round > dc.r0 and ma.round <= dc.r1)
           or (ma.phase = 'rupture' and dc.day_index = (
                 select sb.day_index from public.schedule_breaks sb where sb.id = ma.break_id))
      where ma.tournament_id = p_tournament_id
        and dc.category_ids is not null
        and ma.category_id <> all (dc.category_ids)
    ) then
      raise exception 'SCHEDULE_CATEGORY_MIX' using errcode = 'P0001';
    end if;
  exception
    when sqlstate 'P0001' then
      raise;
    when data_exception or integrity_constraint_violation then
      raise exception 'SCHEDULE_INVALID' using errcode = 'P0001';
  end;

  select count(*)::int into v_n_days from public.schedule_days where tournament_id = p_tournament_id;
  select count(*)::int into v_n_breaks from public.schedule_breaks where tournament_id = p_tournament_id;
  select count(*)::int into v_n_matches from public.matches where tournament_id = p_tournament_id;

  -- Journal : identifiants et compteurs seulement (ni noms d'équipes ni données de joueur·ses).
  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    v_uid, 'schedule.saved', 'schedule', p_tournament_id::text,
    jsonb_build_object(
      'tournament_id', p_tournament_id, 'revision', v_revision,
      'days', v_n_days, 'breaks', v_n_breaks, 'matches', v_n_matches
    )
  );
  return v_revision;
end;
$$;

-- ---------------------------------------------------------------------------
-- Publication
-- ---------------------------------------------------------------------------

-- Instantané : objet JSON produit par le navigateur (buildSnapshot, module 3a). Clés de
-- premier niveau autorisées (défense en profondeur, indépendante de la version) :
--   version, generatedAt, tournament, days, timeline, matches, teams, workshops,
--   categories, breaks, rounds, rupturesBlocks, settings
-- Toute équipe référencée (champ « teamId » ou « teamIds », à toute profondeur) doit
-- être une équipe du tournoi confirmée, présente ou forfait.
create function public.publish_schedule(
  p_tournament_id uuid,
  p_expected_revision int,
  p_snapshot jsonb
) returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_t public.tournaments;
  v_revision int;
  v_version int;
begin
  if v_uid is null or p_tournament_id is null or not public.can_manage_tournament(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  -- Même verrou que save_schedule : pas de publication au milieu d'un enregistrement.
  select * into v_t from public.tournaments t where t.id = p_tournament_id for no key update;
  if not found then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_t.status = 'draft' then
    raise exception 'SCHEDULE_TOURNAMENT_DRAFT' using errcode = 'P0001';
  end if;
  -- Comme save_schedule : plus de nouvelle version une fois le tournoi terminé ou archivé.
  if v_t.status in ('finished', 'archived') then
    raise exception 'SCHEDULE_TOURNAMENT_CLOSED' using errcode = 'P0001';
  end if;
  select s.revision into v_revision from public.schedules s where s.tournament_id = p_tournament_id;
  if v_revision is null
     or not (
       exists (select 1 from public.matches ma where ma.tournament_id = p_tournament_id)
       or exists (select 1 from public.schedule_breaks sb where sb.tournament_id = p_tournament_id)
     ) then
    raise exception 'SCHEDULE_EMPTY' using errcode = 'P0001';
  end if;
  -- L'instantané doit correspondre à la révision enregistrée que le navigateur a sous les yeux.
  if p_expected_revision is null or p_expected_revision <> v_revision then
    raise exception 'SCHEDULE_STALE' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_snapshot) is distinct from 'object' or octet_length(p_snapshot::text) > 2000000
     or exists (
       select 1 from jsonb_object_keys(p_snapshot) as k(key)
       where k.key not in (
         'version', 'generatedAt', 'tournament', 'days', 'timeline', 'matches', 'teams',
         'workshops', 'categories', 'breaks', 'rounds', 'rupturesBlocks', 'settings'
       )
     ) then
    raise exception 'SCHEDULE_INVALID' using errcode = 'P0001';
  end if;
  -- Équipes référencées : identifiants de « teamId » / « teamIds », à toute profondeur.
  if exists (
    with recursive nodes(node) as (
      select p_snapshot
      union all
      select c.value
      from nodes n
      cross join lateral (
        select e.value from jsonb_each(case when jsonb_typeof(n.node) = 'object' then n.node else '{}'::jsonb end) e
        union all
        select e.value from jsonb_array_elements(case when jsonb_typeof(n.node) = 'array' then n.node else '[]'::jsonb end) e
      ) c
    ),
    refs(team_ref) as (
      select n.node -> 'teamId' from nodes n where jsonb_typeof(n.node) = 'object' and n.node ? 'teamId'
      union all
      select e.value
      from nodes n
      cross join lateral jsonb_array_elements(
        case when jsonb_typeof(n.node -> 'teamIds') = 'array' then n.node -> 'teamIds' else '[]'::jsonb end) e
    )
    select 1 from refs r
    where jsonb_typeof(r.team_ref) is distinct from 'string'
       or not exists (
         select 1 from public.teams t
         where t.id::text = r.team_ref #>> '{}'
           and t.tournament_id = p_tournament_id
           and t.status in ('confirmed', 'present', 'forfeit')
       )
  ) then
    raise exception 'SCHEDULE_INVALID' using errcode = 'P0001';
  end if;

  update public.schedules
  set published_version = published_version + 1,
      published_revision = revision,
      published_at = now(),
      published_snapshot = p_snapshot,
      status = 'published'
  where tournament_id = p_tournament_id
  returning published_version into v_version;

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    v_uid, 'schedule.published', 'schedule', p_tournament_id::text,
    jsonb_build_object('tournament_id', p_tournament_id, 'version', v_version, 'revision', v_revision)
  );
  return v_version;
end;
$$;

create function public.unpublish_schedule(p_tournament_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_version int;
begin
  if v_uid is null or p_tournament_id is null or not public.can_manage_tournament(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  -- La numérotation continue à la republication : published_version est conservé.
  update public.schedules
  set published_snapshot = null, status = 'draft'
  where tournament_id = p_tournament_id and published_snapshot is not null
  returning published_version into v_version;
  if not found then
    return; -- déjà dépublié
  end if;

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    v_uid, 'schedule.unpublished', 'schedule', p_tournament_id::text,
    jsonb_build_object('tournament_id', p_tournament_id, 'version', v_version)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Lecture de la dernière version publiée (public et staff)
-- ---------------------------------------------------------------------------

create function public.public_schedule(p_slug text) returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'version', s.published_version,
    'publishedAt', s.published_at,
    'snapshot', s.published_snapshot
  )
  from public.tournaments t
  join public.schedules s on s.tournament_id = t.id
  where t.slug = p_slug and t.status <> 'draft' and s.published_snapshot is not null;
$$;

create function public.staff_schedule(p_tournament_id uuid) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- Staff du tournoi (rôles de lecture ; « full » passe toujours) ou chargé.
  if auth.uid() is null or p_tournament_id is null
     or not (
       public.is_tournament_staff(p_tournament_id, array['scorer', 'scorekeeper', 'reception'])
       or public.can_manage_tournament(p_tournament_id)
     ) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (
    select jsonb_build_object(
      'version', s.published_version,
      'publishedAt', s.published_at,
      'snapshot', s.published_snapshot
    )
    from public.tournaments t
    join public.schedules s on s.tournament_id = t.id
    where t.id = p_tournament_id and t.status <> 'draft' and s.published_snapshot is not null
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Droits d'exécution
-- ---------------------------------------------------------------------------

revoke all on function public.save_schedule(uuid, int, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.publish_schedule(uuid, int, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.unpublish_schedule(uuid) from public, anon, authenticated, service_role;
revoke all on function public.public_schedule(text) from public, anon, authenticated, service_role;
revoke all on function public.staff_schedule(uuid) from public, anon, authenticated, service_role;

grant execute on function public.save_schedule(uuid, int, jsonb) to authenticated;
grant execute on function public.publish_schedule(uuid, int, jsonb) to authenticated;
grant execute on function public.unpublish_schedule(uuid) to authenticated;
grant execute on function public.public_schedule(text) to anon, authenticated;
grant execute on function public.staff_schedule(uuid) to authenticated;
