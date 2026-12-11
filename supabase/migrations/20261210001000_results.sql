-- Module 4a : saisie des résultats, corrections, cartes coachs, 11 Story, forfaits,
-- tirage au sort de départage, lecture publique et staff des résultats.
-- Les migrations jusqu'à 20261209000950 sont en production : rien n'y est modifié,
-- tout passe par ALTER / CREATE OR REPLACE (mark_forfeit : DROP puis CREATE, type de retour changé).
--
-- Cette migration est la frontière de sécurité : le staff peut appeler les RPC
-- directement, donc droits, fermeture de la saisie, délai de correction, version
-- lue et unicité des cartes sont vérifiés ici, pas seulement à l'écran.
--
-- Points de classement : calculés par le serveur (TypeScript, computeMatchPoints)
-- et stockés tels quels ; la base vérifie seulement leur forme (entiers ≥ 0, une
-- ligne par équipe de la rencontre). Risque accepté : un appel RPC direct d'un
-- staff autorisé peut enregistrer des points incohérents avec le score ; il reste
-- tracé (auteur, version, corrections, journal).
--
-- Délai de correction (_result_deadline) : même règle que editDeadline
-- (src/domain/ranking/deadlines.ts), lue dans l'instantané publié.
--
-- Lecture : aucune table n'est lisible par anon ni par le staff ; le public lit
-- public_results (ni auteur, ni motif, ni duel des coachs), le staff staff_results.

-- ---------------------------------------------------------------------------
-- Colonnes et contraintes existantes
-- ---------------------------------------------------------------------------

alter table public.matches drop constraint matches_status_check;
alter table public.matches add constraint matches_status_check
  check (status in ('planned', 'played', 'forfeit'));

-- Heure du passage en forfait (points de repos acquis jusque-là seulement).
alter table public.teams add column forfeit_at timestamptz;

-- Le journal des modifications d'équipe ignore aussi forfeit_at (posé par le
-- déclencheur ci-dessous, le changement de statut est déjà journalisé par sa RPC).
-- Reprend la fonction de 20261203000710 à l'identique, sauf cette colonne.
create or replace function public.audit_team_player_change() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entity text := case tg_table_name when 'teams' then 'team' else 'player' end;
  v_parent_key text := case tg_table_name when 'teams' then 'tournament_id' else 'team_id' end;
  v_old jsonb := to_jsonb(old);
  v_new jsonb;
  v_columns jsonb;
begin
  if tg_op = 'DELETE' then
    insert into public.audit_log (actor_id, action, entity, entity_id, details)
    values (
      auth.uid(), v_entity || '.deleted', v_entity, v_old ->> 'id',
      jsonb_build_object(v_parent_key, v_old -> v_parent_key)
    );
    return null;
  end if;

  v_new := to_jsonb(new);
  select coalesce(jsonb_agg(n.key order by n.key), '[]'::jsonb) into v_columns
  from jsonb_each(v_new) n
  where n.value is distinct from v_old -> n.key
    and n.key not in ('status', 'number', 'eligibility_waiver', 'forfeit_at');
  if jsonb_array_length(v_columns) = 0 then
    return null;
  end if;

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    auth.uid(), v_entity || '.updated', v_entity, v_new ->> 'id',
    jsonb_build_object(v_parent_key, v_new -> v_parent_key, 'columns', v_columns)
  );
  return null;
end;
$$;

-- forfeit_at suit le statut, quel que soit le chemin (mark_forfeit, declare_day_forfeit,
-- set_team_status) : posé au passage en forfait, effacé à la sortie (avec les forfaits
-- déclarés d'avance sur ses rencontres pas encore saisies, table match_forfeits).
create function public.teams_forfeit_at() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'forfeit' then
    if tg_op = 'INSERT' or old.status is distinct from 'forfeit' then
      new.forfeit_at := now();
    end if;
  else
    new.forfeit_at := null;
    if tg_op = 'UPDATE' and old.status = 'forfeit' then
      delete from public.match_forfeits where team_id = new.id;
    end if;
  end if;
  return new;
end;
$$;

create trigger teams_forfeit_at
  before insert or update of status on public.teams
  for each row execute function public.teams_forfeit_at();

-- Équipes déjà forfait : heure du dernier passage en forfait d'après le journal, à défaut
-- la création de l'équipe (teams n'a pas de colonne updated_at) : toutes ont une valeur.
update public.teams tm
set forfeit_at = coalesce(
  (
    select max(a.created_at) from public.audit_log a
    where a.action = 'team.status_changed' and a.entity = 'team'
      and a.entity_id = tm.id::text and a.details ->> 'to' = 'forfeit'
  ),
  tm.created_at
)
where tm.status = 'forfeit';

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

-- Résultat d'une rencontre. version : 1 à la première saisie, +1 à chaque
-- correction. entered_by : auteur de la version courante.
create table public.match_results (
  match_id uuid primary key references public.matches on delete cascade,
  version int not null default 1 check (version >= 1),
  entered_by uuid references auth.users on delete set null,
  entered_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Une ligne par équipe de la rencontre (clé vers match_teams : seules ses équipes).
create table public.match_result_teams (
  match_id uuid not null references public.match_results on delete cascade,
  team_id uuid not null,
  score int check (score >= 0),
  success boolean,
  place int check (place >= 1),
  winner boolean,
  forfeit boolean not null default false,
  card text check (card in ('cheh', 'coach_duel', 'double_point')),
  coach_duel_won boolean,
  points int not null check (points >= 0),
  outcome text not null check (outcome in ('win', 'draw', 'loss', 'none')),
  goals_for int check (goals_for >= 0),
  goals_against int check (goals_against >= 0),
  primary key (match_id, team_id),
  foreign key (match_id, team_id) references public.match_teams (match_id, team_id) on delete cascade,
  constraint match_result_teams_coach_duel_check check (coach_duel_won is null or card = 'coach_duel')
);
-- Une carte de chaque type par équipe (une équipe appartient à un seul tournoi) :
-- la base refuse une deuxième utilisation, même en saisie simultanée.
create unique index match_result_teams_card_idx on public.match_result_teams (team_id, card) where card is not null;

-- Corrections (et saisies tardives) : avant / après (null = aucun résultat), motif.
create table public.result_corrections (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches on delete cascade,
  author uuid references auth.users on delete set null,
  at timestamptz not null default now(),
  before jsonb,
  after jsonb not null,
  reason text check (char_length(reason) <= 500)
);
create index result_corrections_match_idx on public.result_corrections (match_id, at);

-- Forfait déclaré d'une équipe sur une rencontre pas encore saisie (effacé à la saisie).
create table public.match_forfeits (
  match_id uuid not null,
  team_id uuid not null,
  primary key (match_id, team_id),
  foreign key (match_id, team_id) references public.match_teams (match_id, team_id) on delete cascade
);
create index match_forfeits_team_idx on public.match_forfeits (team_id);

-- 11 Story : résultat par équipe et par tournoi (hors rencontres).
create table public.story_results (
  tournament_id uuid not null references public.tournaments on delete cascade,
  team_id uuid not null references public.teams on delete cascade,
  fulfilled boolean not null,
  points int not null check (points >= 0),
  entered_by uuid references auth.users on delete set null,
  entered_at timestamptz not null default now(),
  primary key (tournament_id, team_id)
);

-- Tirage au sort de départage, par catégorie : équipes dans l'ordre tiré.
create table public.tie_draws (
  tournament_id uuid not null references public.tournaments on delete cascade,
  category_id uuid not null references public.tournament_categories on delete cascade,
  team_ids uuid[] not null check (cardinality(team_ids) > 0),
  primary key (tournament_id, category_id)
);

-- ---------------------------------------------------------------------------
-- Droits et RLS : lecture directe par le chargé uniquement, aucune écriture directe
-- ---------------------------------------------------------------------------

revoke all on public.match_results, public.match_result_teams, public.result_corrections,
  public.match_forfeits, public.story_results, public.tie_draws
  from public, anon, authenticated, service_role;
grant select on public.match_results, public.match_result_teams, public.result_corrections,
  public.match_forfeits, public.story_results, public.tie_draws
  to authenticated, service_role;

alter table public.match_results enable row level security;
alter table public.match_result_teams enable row level security;
alter table public.result_corrections enable row level security;
alter table public.match_forfeits enable row level security;
alter table public.story_results enable row level security;
alter table public.tie_draws enable row level security;

create policy match_results_select on public.match_results
  for select to authenticated
  using (exists (
    select 1 from public.matches m
    where m.id = match_id and (select public.can_manage_tournament(m.tournament_id))
  ));
create policy match_result_teams_select on public.match_result_teams
  for select to authenticated
  using (exists (
    select 1 from public.matches m
    where m.id = match_id and (select public.can_manage_tournament(m.tournament_id))
  ));
create policy result_corrections_select on public.result_corrections
  for select to authenticated
  using (exists (
    select 1 from public.matches m
    where m.id = match_id and (select public.can_manage_tournament(m.tournament_id))
  ));
create policy match_forfeits_select on public.match_forfeits
  for select to authenticated
  using (exists (
    select 1 from public.matches m
    where m.id = match_id and (select public.can_manage_tournament(m.tournament_id))
  ));
create policy story_results_select on public.story_results
  for select to authenticated
  using ((select public.can_manage_tournament(tournament_id)));
create policy tie_draws_select on public.tie_draws
  for select to authenticated
  using ((select public.can_manage_tournament(tournament_id)));

-- ---------------------------------------------------------------------------
-- Aides internes
-- ---------------------------------------------------------------------------

-- Table de marque : chargé / architecte, staff « scorekeeper » ou « full ».
create function public._can_score_table(p_tournament_id uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
    and p_tournament_id is not null
    and (
      public.can_manage_tournament(p_tournament_id)
      or public.is_tournament_staff(p_tournament_id, array['scorekeeper'])
    );
$$;

-- Indice d'un bloc dans l'instantané (breakIndex) : même ordre que le brouillon
-- rechargé (toScheduleDraft, src/lib/schedule/load.ts) dont buildSnapshot numérote
-- les blocs : jour, tour, ordre d'affichage, identifiant.
create function public._break_index(p_break_id uuid) returns int
language sql
stable
security definer
set search_path = ''
as $$
  select x.idx
  from (
    select sb.id,
      (row_number() over (order by sb.day_index, sb.after_round, sb.sort_order, sb.id) - 1)::int as idx
    from public.schedule_breaks sb
    where sb.tournament_id = (select b.tournament_id from public.schedule_breaks b where b.id = p_break_id)
  ) x
  where x.id = p_break_id;
$$;

-- Créneau de la rencontre dans l'instantané publié (entrée de « timeline » : tour
-- ou bloc), ou null (pas d'instantané, créneau absent).
create function public._match_timeline_entry(p_match_id uuid) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_m public.matches;
  v_timeline jsonb;
  v_idx int;
  v_entry jsonb;
begin
  select * into v_m from public.matches m where m.id = p_match_id;
  if not found then
    return null;
  end if;
  select s.published_snapshot -> 'timeline' into v_timeline
  from public.schedules s where s.tournament_id = v_m.tournament_id;
  if jsonb_typeof(v_timeline) is distinct from 'array' then
    return null;
  end if;
  if v_m.phase = 'rotation' then
    select e.value into v_entry
    from jsonb_array_elements(v_timeline) e
    where e.value ->> 'kind' = 'round' and e.value ->> 'round' = v_m.round::text
    limit 1;
  else
    v_idx := public._break_index(v_m.break_id);
    select e.value into v_entry
    from jsonb_array_elements(v_timeline) e
    where e.value ->> 'kind' <> 'round' and e.value ->> 'breakIndex' = v_idx::text
    limit 1;
  end if;
  return v_entry;
end;
$$;

create function public._match_start(p_match_id uuid) returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select (public._match_timeline_entry(p_match_id) ->> 'start')::timestamptz;
$$;

-- Heure limite de saisie / correction libre (spec § 6.12.6), règle de editDeadline :
-- - rotation, tour R du jour D : début du plus petit tour R' > R du même jour D
--   (même si un bloc s'intercale) ; sinon (dernier tour du jour) fin de R + 15 min ;
-- - rupture, bloc B : fin du bloc + 15 min.
-- Null si le créneau est introuvable dans l'instantané publié (traité comme dépassé).
create function public._result_deadline(p_match_id uuid) returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_m public.matches;
  v_entry jsonb;
  v_next text;
begin
  select * into v_m from public.matches m where m.id = p_match_id;
  if not found then
    return null;
  end if;
  v_entry := public._match_timeline_entry(p_match_id);
  if v_entry is null then
    return null;
  end if;
  if v_m.phase = 'rotation' then
    select e.value ->> 'start' into v_next
    from public.schedules s
    cross join lateral jsonb_array_elements(s.published_snapshot -> 'timeline') e
    where s.tournament_id = v_m.tournament_id
      and e.value ->> 'kind' = 'round'
      and e.value ->> 'dayIndex' = v_entry ->> 'dayIndex'
      and (e.value ->> 'round')::int > v_m.round
    order by (e.value ->> 'round')::int
    limit 1;
    if v_next is not null then
      return v_next::timestamptz;
    end if;
  end if;
  return (v_entry ->> 'end')::timestamptz + interval '15 minutes';
end;
$$;

-- Saisie ouverte : tournoi en cours et planning publié à jour.
create function public._results_open(p_tournament_id uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.tournaments t
    join public.schedules s on s.tournament_id = t.id
    where t.id = p_tournament_id
      and t.status = 'in_progress'
      and s.status = 'published'
      and s.published_snapshot is not null
  );
$$;

-- Forme canonique d'une saisie (tableau trié par équipe) : sert à l'écriture, à la
-- comparaison avec le résultat enregistré (rejeu) et au journal des corrections.
-- Lève une erreur de données (classe 22) si un champ n'a pas le bon type.
create function public._canonical_result(p_teams jsonb) returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'teamId', x."teamId",
      'score', x.score,
      'success', x.success,
      'place', x.place,
      'winner', x.winner,
      'forfeit', coalesce(x.forfeit, false),
      'card', x.card,
      'coachDuelWon', x."coachDuelWon",
      'points', x.points,
      'outcome', x.outcome,
      'goalsFor', x."goalsFor",
      'goalsAgainst', x."goalsAgainst"
    ) order by x."teamId"), '[]'::jsonb)
  from jsonb_to_recordset(p_teams) as x(
    "teamId" uuid, score int, success boolean, place int, winner boolean, forfeit boolean,
    card text, "coachDuelWon" boolean, points int, outcome text, "goalsFor" int, "goalsAgainst" int
  );
$$;

-- Résultat enregistré, même forme que _canonical_result.
create function public._stored_result(p_match_id uuid) returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'teamId', r.team_id,
      'score', r.score,
      'success', r.success,
      'place', r.place,
      'winner', r.winner,
      'forfeit', r.forfeit,
      'card', r.card,
      'coachDuelWon', r.coach_duel_won,
      'points', r.points,
      'outcome', r.outcome,
      'goalsFor', r.goals_for,
      'goalsAgainst', r.goals_against
    ) order by r.team_id), '[]'::jsonb)
  from public.match_result_teams r
  where r.match_id = p_match_id;
$$;

-- Prénom affiché d'un auteur pour le staff : prénom de son accès staff au tournoi,
-- « Organisation » pour un chargé (aucune donnée de profil).
create function public._author_name(p_tournament_id uuid, p_user_id uuid) returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_user_id is null then null else coalesce(
    (
      select g.display_name
      from public.staff_grants g
      join public.staff_tokens k on k.id = g.token_id
      where g.user_id = p_user_id and k.tournament_id = p_tournament_id
      order by g.created_at desc
      limit 1
    ),
    'Organisation'
  ) end;
$$;

-- Forfait de journée : marque forfait l'équipe sur ses rencontres sans résultat dont
-- l'heure de début (instantané publié) n'est pas passée. Renvoie leurs identifiants
-- (déjà marquées comprises) et ceux des rencontres à deux équipes à venir déjà saisies
-- comme gagnées par cette équipe sur forfait de l'adversaire (premier forfait d'un
-- double forfait, spec § 6.12.2 : le serveur les réenregistre en double forfait), par
-- heure de début. Les autres rencontres saisies ou commencées ne sont pas touchées.
create function public._forfeit_team_matches(p_team_id uuid) returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
  v_won uuid[];
  v_inserted uuid[];
  v_tournament_id uuid;
begin
  select coalesce(array_agg(x.id order by x.starts_at, x.id), '{}') into v_ids
  from (
    select m.id, public._match_start(m.id) as starts_at
    from public.match_teams mt
    join public.matches m on m.id = mt.match_id
    where mt.team_id = p_team_id
      and not exists (select 1 from public.match_results r where r.match_id = m.id)
  ) x
  where x.starts_at > now();

  with ins as (
    insert into public.match_forfeits (match_id, team_id)
    select u.id, p_team_id from unnest(v_ids) as u(id)
    on conflict do nothing
    returning match_id
  )
  select coalesce(array_agg(ins.match_id order by ins.match_id), '{}') into v_inserted from ins;

  -- Journal seulement si des rencontres viennent d'être marquées (pas au rejeu).
  if cardinality(v_inserted) > 0 then
    select tm.tournament_id into v_tournament_id from public.teams tm where tm.id = p_team_id;
    insert into public.audit_log (actor_id, action, entity, entity_id, details)
    values (
      auth.uid(), 'team.day_forfeit', 'team', p_team_id::text,
      jsonb_build_object('tournament_id', v_tournament_id, 'match_ids', to_jsonb(v_inserted))
    );
  end if;

  select coalesce(array_agg(mine.match_id), '{}') into v_won
  from public.match_result_teams mine
  where mine.team_id = p_team_id
    and not mine.forfeit
    and (select count(*) from public.match_teams mt where mt.match_id = mine.match_id) = 2
    and exists (
      select 1 from public.match_result_teams o
      where o.match_id = mine.match_id and o.team_id <> p_team_id and o.forfeit
    )
    and public._match_start(mine.match_id) > now();

  return (
    select coalesce(array_agg(u.id order by public._match_start(u.id), u.id), '{}')
    from unnest(v_ids || v_won) as u(id)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- save_match_result : saisie et correction d'un résultat
-- ---------------------------------------------------------------------------

-- p_teams : [{ teamId, score, success, place, winner, forfeit, card, coachDuelWon,
-- points, outcome, goalsFor, goalsAgainst }], exactement les équipes de la rencontre.
-- p_expected_version : version lue (0 = aucune saisie). Renvoie la version enregistrée.
-- Rejeu d'un contenu identique : version actuelle renvoyée, rien n'est écrit.
create function public.save_match_result(
  p_match_id uuid,
  p_expected_version int,
  p_teams jsonb,
  p_reason text
) returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_m public.matches;
  v_t public.tournaments;
  v_table boolean;
  v_scorer boolean;
  v_reason text := nullif(btrim(p_reason), '');
  v_new jsonb;
  v_old jsonb;
  v_version int;
  v_deadline timestamptz;
  v_late boolean;
  v_expected uuid[];
  v_given uuid[];
  v_constraint text;
begin
  -- Rencontre inconnue et absence de droits renvoient le même code.
  if v_uid is null or p_match_id is null then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v_m from public.matches m where m.id = p_match_id;
  if not found then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  -- FOR SHARE : sérialisé avec save_schedule / publish_schedule (FOR NO KEY UPDATE sur
  -- le tournoi) ; les saisies entre elles ne se bloquent pas à ce niveau.
  select * into v_t from public.tournaments t where t.id = v_m.tournament_id for share;

  v_table := public._can_score_table(v_t.id);
  v_scorer := not v_table
    and coalesce(v_t.settings ->> 'scoringBy', 'scorers') = 'scorers'
    and exists (
      select 1
      from public.staff_grants g
      join public.staff_tokens k on k.id = g.token_id
      where g.user_id = v_uid
        and k.tournament_id = v_t.id
        and k.staff_role = 'scorer'
        and k.revoked_at is null
        and k.expires_at > now()
        and v_m.workshop_id = any (k.workshop_ids)
    );
  if not (v_table or v_scorer) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not public._results_open(v_t.id) then
    raise exception 'RESULTS_CLOSED' using errcode = 'P0001';
  end if;
  if v_reason is not null and char_length(v_reason) > 500 then
    raise exception 'INVALID_REASON' using errcode = 'P0001';
  end if;

  -- Verrou de la rencontre : les saisies d'une même rencontre se suivent.
  perform 1 from public.matches m where m.id = p_match_id for update;

  -- Forme de la saisie.
  begin
    if jsonb_typeof(p_teams) is distinct from 'array'
       or jsonb_array_length(p_teams) not between 1 and 64
       or exists (select 1 from jsonb_array_elements(p_teams) e where jsonb_typeof(e.value) <> 'object') then
      raise exception 'RESULT_INVALID' using errcode = 'P0001';
    end if;
    v_new := public._canonical_result(p_teams);
  exception
    when sqlstate 'P0001' then
      raise;
    when data_exception then
      raise exception 'RESULT_INVALID' using errcode = 'P0001';
  end;

  select coalesce(array_agg(mt.team_id order by mt.team_id), '{}') into v_expected
  from public.match_teams mt where mt.match_id = p_match_id;
  select coalesce(array_agg((e.value ->> 'teamId')::uuid order by (e.value ->> 'teamId')::uuid), '{}') into v_given
  from jsonb_array_elements(v_new) e;
  if v_given is distinct from v_expected then
    raise exception 'RESULT_TEAMS_MISMATCH' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from jsonb_array_elements(v_new) e
    where e.value ->> 'points' is null
       or (e.value ->> 'points')::int < 0
       or coalesce(e.value ->> 'outcome', '') not in ('win', 'draw', 'loss', 'none')
       or (e.value ->> 'score')::int < 0
       or (e.value ->> 'place')::int < 1
       or (e.value ->> 'goalsFor')::int < 0
       or (e.value ->> 'goalsAgainst')::int < 0
       or (e.value ->> 'card' is not null and e.value ->> 'card' not in ('cheh', 'coach_duel', 'double_point'))
       or (e.value ->> 'coachDuelWon' is not null and e.value ->> 'card' is distinct from 'coach_duel')
       or (e.value ->> 'card' is not null and coalesce((v_t.settings ->> 'coachCards')::boolean, true) = false)
  ) then
    raise exception 'RESULT_INVALID' using errcode = 'P0001';
  end if;

  -- Rejeu (double envoi) : contenu identique au résultat enregistré, quelle que soit la
  -- version annoncée.
  select r.version into v_version from public.match_results r where r.match_id = p_match_id;
  if found then
    v_old := public._stored_result(p_match_id);
    if v_old = v_new then
      return v_version;
    end if;
  end if;
  v_version := coalesce(v_version, 0);
  if p_expected_version is null or p_expected_version <> v_version then
    raise exception 'RESULT_VERSION_CONFLICT' using errcode = 'P0001';
  end if;

  -- Délai : après, le scorer ne saisit plus ; la table et le chargé saisissent librement
  -- une rencontre jamais saisie (feuille recopiée), mais corrigent avec un motif.
  v_deadline := public._result_deadline(p_match_id);
  v_late := v_deadline is null or now() >= v_deadline;
  if v_late then
    if v_scorer then
      raise exception 'RESULT_DEADLINE_PASSED' using errcode = 'P0001';
    end if;
    if v_version > 0 and v_reason is null then
      raise exception 'REASON_REQUIRED' using errcode = 'P0001';
    end if;
  end if;

  if v_version = 0 then
    insert into public.match_results (match_id, version, entered_by, entered_at, updated_at)
    values (p_match_id, 1, v_uid, now(), now());
  else
    update public.match_results
    set version = version + 1, entered_by = v_uid, updated_at = now()
    where match_id = p_match_id;
    delete from public.match_result_teams where match_id = p_match_id;
  end if;

  begin
    insert into public.match_result_teams (
      match_id, team_id, score, success, place, winner, forfeit, card, coach_duel_won,
      points, outcome, goals_for, goals_against
    )
    select p_match_id, x."teamId", x.score, x.success, x.place, x.winner, x.forfeit, x.card,
      x."coachDuelWon", x.points, x.outcome, x."goalsFor", x."goalsAgainst"
    from jsonb_to_recordset(v_new) as x(
      "teamId" uuid, score int, success boolean, place int, winner boolean, forfeit boolean,
      card text, "coachDuelWon" boolean, points int, outcome text, "goalsFor" int, "goalsAgainst" int
    );
  exception
    when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint = 'match_result_teams_card_idx' then
        raise exception 'COACH_CARD_USED' using errcode = 'P0001';
      end if;
      raise;
    when check_violation or not_null_violation then
      raise exception 'RESULT_INVALID' using errcode = 'P0001';
  end;

  -- Correction (résultat existant) : tracée avec son motif (facultatif dans le délai).
  if v_version > 0 then
    insert into public.result_corrections (match_id, author, before, after, reason)
    values (p_match_id, v_uid, v_old, v_new, v_reason);
  end if;

  update public.matches
  set result_locked = true,
      status = case
        when exists (select 1 from jsonb_array_elements(v_new) e where (e.value ->> 'forfeit')::boolean)
          then 'forfeit' else 'played' end
  where id = p_match_id;
  -- Le forfait déclaré d'avance est remplacé par le résultat saisi.
  delete from public.match_forfeits where match_id = p_match_id;

  -- Journal : identifiants seulement (ni motif, ni nom, ni prénom du staff).
  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    v_uid, 'result.saved', 'match', p_match_id::text,
    jsonb_build_object(
      'tournament_id', v_t.id, 'match_id', p_match_id, 'version', v_version + 1,
      'correction', v_version > 0, 'late', v_late, 'team_ids', to_jsonb(v_expected)
    )
  );
  return v_version + 1;
end;
$$;

-- ---------------------------------------------------------------------------
-- Rupture libre : rencontre créée à la volée par la table
-- ---------------------------------------------------------------------------

create function public.create_free_match(
  p_tournament_id uuid,
  p_break_id uuid,
  p_workshop_id uuid,
  p_team_ids uuid[]
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_n int := coalesce(cardinality(p_team_ids), 0);
  v_categories uuid[];
  v_match_id uuid;
begin
  if not public._can_score_table(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  perform 1 from public.tournaments t where t.id = p_tournament_id for share;
  if not public._results_open(p_tournament_id) then
    raise exception 'RESULTS_CLOSED' using errcode = 'P0001';
  end if;

  if not exists (
    select 1 from public.schedule_breaks sb
    where sb.id = p_break_id
      and sb.tournament_id = p_tournament_id
      and sb.kind = 'rupture'
      and sb.rupture_format = 'free'
      and sb.workshop_id = p_workshop_id
  ) then
    raise exception 'FREE_MATCH_INVALID' using errcode = 'P0001';
  end if;

  -- Équipes : distinctes, du tournoi, confirmées ou présentes, d'une seule catégorie.
  select array_agg(distinct tm.category_id) into v_categories
  from unnest(p_team_ids) as u(id)
  join public.teams tm on tm.id = u.id
  where tm.tournament_id = p_tournament_id and tm.status in ('confirmed', 'present');
  if v_n not between 1 and 64
     or (select count(distinct u.id) from unnest(p_team_ids) as u(id)) <> v_n
     or (
       select count(*) from unnest(p_team_ids) as u(id)
       join public.teams tm on tm.id = u.id
       where tm.tournament_id = p_tournament_id and tm.status in ('confirmed', 'present')
     ) <> v_n
     or cardinality(v_categories) <> 1 then
    raise exception 'FREE_MATCH_INVALID' using errcode = 'P0001';
  end if;

  insert into public.matches (tournament_id, phase, round, break_id, workshop_id, category_id)
  values (p_tournament_id, 'rupture', null, p_break_id, p_workshop_id, v_categories[1])
  returning id into v_match_id;
  insert into public.match_teams (match_id, team_id, position)
  select v_match_id, u.id, u.ord::int from unnest(p_team_ids) with ordinality as u(id, ord);

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    v_uid, 'match.free_created', 'match', v_match_id::text,
    jsonb_build_object(
      'tournament_id', p_tournament_id, 'match_id', v_match_id, 'break_id', p_break_id,
      'team_ids', to_jsonb(p_team_ids)
    )
  );
  return v_match_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 11 Story et tirage au sort (table de marque)
-- ---------------------------------------------------------------------------

create function public.save_story_result(
  p_tournament_id uuid,
  p_team_id uuid,
  p_fulfilled boolean,
  p_points int
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if not public._can_score_table(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  perform 1 from public.tournaments t where t.id = p_tournament_id for share;
  if not public._results_open(p_tournament_id) then
    raise exception 'RESULTS_CLOSED' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.teams tm
    where tm.id = p_team_id and tm.tournament_id = p_tournament_id
      and tm.status in ('confirmed', 'present', 'forfeit')
  ) then
    raise exception 'INVALID_TEAM' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.tournaments t
    where t.id = p_tournament_id and coalesce((t.settings ->> 'storyChallenge')::boolean, true)
  ) then
    raise exception 'STORY_DISABLED' using errcode = 'P0001';
  end if;
  if p_fulfilled is null or p_points is null or p_points not between 0 and 1000 then
    raise exception 'RESULT_INVALID' using errcode = 'P0001';
  end if;

  insert into public.story_results (tournament_id, team_id, fulfilled, points, entered_by, entered_at)
  values (p_tournament_id, p_team_id, p_fulfilled, p_points, v_uid, now())
  on conflict (tournament_id, team_id) do update set
    fulfilled = excluded.fulfilled,
    points = excluded.points,
    entered_by = excluded.entered_by,
    entered_at = excluded.entered_at;

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    v_uid, 'story.saved', 'team', p_team_id::text,
    jsonb_build_object('tournament_id', p_tournament_id, 'fulfilled', p_fulfilled, 'points', p_points)
  );
end;
$$;

-- Liste vide (ou null) : tirage effacé.
create function public.set_tie_draw(
  p_tournament_id uuid,
  p_category_id uuid,
  p_team_ids uuid[]
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_n int := coalesce(cardinality(p_team_ids), 0);
begin
  if not public._can_score_table(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  perform 1 from public.tournaments t where t.id = p_tournament_id for share;
  -- Tirage : aussi après la fin du tournoi (égalités finales), jamais en brouillon ni archivé.
  if not exists (
    select 1
    from public.tournaments t
    join public.schedules sc on sc.tournament_id = t.id
    where t.id = p_tournament_id
      and t.status in ('in_progress', 'finished')
      and sc.published_snapshot is not null
  ) then
    raise exception 'RESULTS_CLOSED' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.tournament_categories c where c.id = p_category_id and c.tournament_id = p_tournament_id
  ) then
    raise exception 'CATEGORY_NOT_FOUND' using errcode = 'P0001';
  end if;

  if v_n = 0 then
    delete from public.tie_draws where tournament_id = p_tournament_id and category_id = p_category_id;
  else
    if v_n > 200
       or (select count(distinct u.id) from unnest(p_team_ids) as u(id)) <> v_n
       or (
         select count(*) from unnest(p_team_ids) as u(id)
         join public.teams tm on tm.id = u.id
         where tm.tournament_id = p_tournament_id and tm.category_id = p_category_id
           and tm.status in ('confirmed', 'present', 'forfeit')
       ) <> v_n then
      raise exception 'INVALID_TEAM' using errcode = 'P0001';
    end if;
    insert into public.tie_draws (tournament_id, category_id, team_ids)
    values (p_tournament_id, p_category_id, p_team_ids)
    on conflict (tournament_id, category_id) do update set team_ids = excluded.team_ids;
  end if;

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    v_uid, 'tie_draw.set', 'tournament', p_tournament_id::text,
    jsonb_build_object(
      'tournament_id', p_tournament_id, 'category_id', p_category_id,
      'team_ids', to_jsonb(coalesce(p_team_ids, '{}'))
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Forfaits de journée
-- ---------------------------------------------------------------------------

-- Table de marque : équipe forfait (forfeit_at posé par le déclencheur), rencontres à
-- venir non saisies marquées forfait ; renvoie leurs identifiants et ceux des duels à
-- venir à réenregistrer en double forfait (_forfeit_team_matches).
create function public.declare_day_forfeit(p_team_id uuid) returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tournament_id uuid;
begin
  select tm.tournament_id into v_tournament_id from public.teams tm where tm.id = p_team_id;
  if not public._can_score_table(v_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  perform public._apply_team_status(
    p_team_id, 'forfeit', array['pending', 'confirmed', 'waitlisted', 'present'],
    jsonb_strip_nulls(jsonb_build_object('staff_name', public._staff_display_name(v_tournament_id)))
  );
  return public._forfeit_team_matches(p_team_id);
end;
$$;

-- Accueil : même effet que declare_day_forfeit, même retour (redéfinie depuis
-- 20261203000720 : arguments et droits inchangés, renvoie désormais les rencontres).
drop function public.mark_forfeit(uuid);
create function public.mark_forfeit(p_team_id uuid) returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tournament_id uuid;
begin
  select tm.tournament_id into v_tournament_id from public.teams tm where tm.id = p_team_id;
  if not public._can_receive(v_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  perform public._apply_team_status(
    p_team_id, 'forfeit', array['pending', 'confirmed', 'waitlisted', 'present'],
    jsonb_strip_nulls(jsonb_build_object('staff_name', public._staff_display_name(v_tournament_id)))
  );
  return public._forfeit_team_matches(p_team_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Lecture (public et staff)
-- ---------------------------------------------------------------------------

-- Contenu commun ; p_staff ajoute version, auteurs, détail de la saisie, corrections
-- (avec motif) et cartes restantes.
create function public._results_payload(p_tournament_id uuid, p_staff boolean) returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with brk as (
    select sb.id,
      (row_number() over (order by sb.day_index, sb.after_round, sb.sort_order, sb.id) - 1)::int as idx
    from public.schedule_breaks sb
    where sb.tournament_id = p_tournament_id
  ),
  res as (
    select m.id, m.phase, m.round, b.idx, m.workshop_id, m.category_id,
      r.version, r.entered_by, r.entered_at, r.updated_at
    from public.matches m
    join public.match_results r on r.match_id = m.id
    left join brk b on b.id = m.break_id
    where m.tournament_id = p_tournament_id
  ),
  t as (
    select tr.settings from public.tournaments tr where tr.id = p_tournament_id
  )
  select jsonb_build_object(
    'results', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'matchId', res.id,
          'phase', res.phase,
          'round', res.round,
          'breakIndex', case when res.phase = 'rupture' then res.idx end,
          'workshopId', res.workshop_id,
          'categoryId', res.category_id,
          'updatedAt', res.updated_at,
          'teams', (
            select coalesce(jsonb_agg(
              jsonb_build_object(
                'teamId', rt.team_id,
                'score', rt.score,
                'points', rt.points,
                'outcome', rt.outcome,
                'goalsFor', rt.goals_for,
                'goalsAgainst', rt.goals_against,
                'forfeit', rt.forfeit,
                'card', rt.card
              ) || case when p_staff then jsonb_build_object(
                'success', rt.success,
                'place', rt.place,
                'winner', rt.winner,
                'coachDuelWon', rt.coach_duel_won
              ) else '{}'::jsonb end
              order by mt.position, rt.team_id), '[]'::jsonb)
            from public.match_result_teams rt
            join public.match_teams mt on mt.match_id = rt.match_id and mt.team_id = rt.team_id
            where rt.match_id = res.id
          )
        ) || case when p_staff then jsonb_build_object(
          'version', res.version,
          'enteredBy', public._author_name(p_tournament_id, res.entered_by),
          'enteredAt', res.entered_at
        ) else '{}'::jsonb end
        order by res.phase, res.round, res.idx, res.id)
      from res
    ), '[]'::jsonb),
    'story', coalesce((
      select jsonb_agg(
        jsonb_build_object('teamId', s.team_id, 'points', s.points)
        || case when p_staff then jsonb_build_object('fulfilled', s.fulfilled) else '{}'::jsonb end
        order by s.team_id)
      from public.story_results s where s.tournament_id = p_tournament_id
    ), '[]'::jsonb),
    'teamStatus', coalesce((
      select jsonb_object_agg(tm.id, tm.status)
      from public.teams tm
      where tm.tournament_id = p_tournament_id and tm.status in ('confirmed', 'present', 'forfeit')
    ), '{}'::jsonb),
    'forfeitSince', coalesce((
      select jsonb_object_agg(tm.id, tm.forfeit_at)
      from public.teams tm
      where tm.tournament_id = p_tournament_id and tm.status = 'forfeit' and tm.forfeit_at is not null
    ), '{}'::jsonb),
    'draws', coalesce((
      select jsonb_object_agg(d.category_id, to_jsonb(d.team_ids))
      from public.tie_draws d where d.tournament_id = p_tournament_id
    ), '{}'::jsonb),
    'forfeits', coalesce((
      select jsonb_agg(jsonb_build_object('matchId', f.match_id, 'teamId', f.team_id) order by f.match_id, f.team_id)
      from public.match_forfeits f
      join public.matches m on m.id = f.match_id
      where m.tournament_id = p_tournament_id
    ), '[]'::jsonb),
    'classicWorkshopIds', coalesce((
      select jsonb_agg(w.id order by w.id)
      from public.workshops w
      join public.activities a on a.id = w.activity_id
      where w.tournament_id = p_tournament_id and a.family_id = 'classic'
    ), '[]'::jsonb),
    'tieBreakers', coalesce((select t.settings -> 'tieBreakers' from t), '["points"]'::jsonb)
  ) || case when p_staff then jsonb_build_object(
    -- Toutes les rencontres (saisies ou non, rencontres libres comprises) : la saisie
    -- relie l'instantané publié (sans identifiant de rencontre) aux rencontres en base.
    'matches', coalesce((
      select jsonb_agg(jsonb_build_object(
          'matchId', m.id,
          'phase', m.phase,
          'round', m.round,
          'breakIndex', case when m.phase = 'rupture' then b.idx end,
          'workshopId', m.workshop_id,
          'categoryId', m.category_id,
          'teamIds', (
            select coalesce(jsonb_agg(mt.team_id order by mt.position), '[]'::jsonb)
            from public.match_teams mt where mt.match_id = m.id
          )
        ) order by m.phase, m.round, b.idx, m.id)
      from public.matches m
      left join brk b on b.id = m.break_id
      where m.tournament_id = p_tournament_id
    ), '[]'::jsonb),
    -- Identifiants des blocs (create_free_match) : le staff ne lit pas schedule_breaks.
    'breaks', coalesce((
      select jsonb_agg(jsonb_build_object('breakId', b.id, 'breakIndex', b.idx) order by b.idx)
      from brk b
    ), '[]'::jsonb),
    'corrections', coalesce((
      select jsonb_agg(jsonb_build_object(
          'matchId', c.match_id,
          'at', c.at,
          'author', public._author_name(p_tournament_id, c.author),
          'reason', c.reason,
          'before', c.before,
          'after', c.after
        ) order by c.at, c.id)
      from public.result_corrections c
      join public.matches m on m.id = c.match_id
      where m.tournament_id = p_tournament_id
    ), '[]'::jsonb),
    'cardsLeft', coalesce((
      select jsonb_object_agg(tm.id, (
        select coalesce(jsonb_agg(k.card order by k.card), '[]'::jsonb)
        from unnest(array['cheh', 'coach_duel', 'double_point']) as k(card)
        where coalesce(((select t.settings from t) ->> 'coachCards')::boolean, true)
          and not exists (
            select 1 from public.match_result_teams rt where rt.team_id = tm.id and rt.card = k.card
          )
      ))
      from public.teams tm
      where tm.tournament_id = p_tournament_id and tm.status in ('confirmed', 'present', 'forfeit')
    ), '{}'::jsonb)
  ) else '{}'::jsonb end;
$$;

-- Public (anon) : null si tournoi brouillon ou planning non publié.
create function public.public_results(p_slug text) returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select public._results_payload(t.id, false)
  from public.tournaments t
  join public.schedules s on s.tournament_id = t.id
  where t.slug = p_slug and t.status <> 'draft' and s.published_snapshot is not null;
$$;

-- Staff du tournoi (tous rôles) ou chargé : null dans les mêmes cas.
create function public.staff_results(p_tournament_id uuid) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or p_tournament_id is null
     or not (
       public.is_tournament_staff(p_tournament_id, array['scorer', 'scorekeeper', 'reception'])
       or public.can_manage_tournament(p_tournament_id)
     ) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (
    select public._results_payload(t.id, true)
    from public.tournaments t
    join public.schedules s on s.tournament_id = t.id
    where t.id = p_tournament_id and t.status <> 'draft' and s.published_snapshot is not null
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Droits d'exécution
-- ---------------------------------------------------------------------------

revoke all on function public.teams_forfeit_at() from public, anon, authenticated, service_role;
revoke all on function public._can_score_table(uuid) from public, anon, authenticated, service_role;
revoke all on function public._break_index(uuid) from public, anon, authenticated, service_role;
revoke all on function public._match_timeline_entry(uuid) from public, anon, authenticated, service_role;
revoke all on function public._match_start(uuid) from public, anon, authenticated, service_role;
revoke all on function public._result_deadline(uuid) from public, anon, authenticated, service_role;
revoke all on function public._results_open(uuid) from public, anon, authenticated, service_role;
revoke all on function public._canonical_result(jsonb) from public, anon, authenticated, service_role;
revoke all on function public._stored_result(uuid) from public, anon, authenticated, service_role;
revoke all on function public._author_name(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public._forfeit_team_matches(uuid) from public, anon, authenticated, service_role;
revoke all on function public._results_payload(uuid, boolean) from public, anon, authenticated, service_role;
revoke all on function public.save_match_result(uuid, int, jsonb, text) from public, anon, authenticated, service_role;
revoke all on function public.create_free_match(uuid, uuid, uuid, uuid[]) from public, anon, authenticated, service_role;
revoke all on function public.save_story_result(uuid, uuid, boolean, int) from public, anon, authenticated, service_role;
revoke all on function public.set_tie_draw(uuid, uuid, uuid[]) from public, anon, authenticated, service_role;
revoke all on function public.declare_day_forfeit(uuid) from public, anon, authenticated, service_role;
revoke all on function public.mark_forfeit(uuid) from public, anon, authenticated, service_role;
revoke all on function public.public_results(text) from public, anon, authenticated, service_role;
revoke all on function public.staff_results(uuid) from public, anon, authenticated, service_role;

grant execute on function public.save_match_result(uuid, int, jsonb, text) to authenticated;
grant execute on function public.create_free_match(uuid, uuid, uuid, uuid[]) to authenticated;
grant execute on function public.save_story_result(uuid, uuid, boolean, int) to authenticated;
grant execute on function public.set_tie_draw(uuid, uuid, uuid[]) to authenticated;
grant execute on function public.declare_day_forfeit(uuid) to authenticated;
grant execute on function public.mark_forfeit(uuid) to authenticated;
grant execute on function public.public_results(text) to anon, authenticated;
grant execute on function public.staff_results(uuid) to authenticated;
