-- Module 8 : gamification (spec docs/superpowers/specs/2026-12-26-module-8-gamification-design.md,
-- § 4, § 6.1, § 8, § 11). Les défis sont calculés dans le navigateur à partir des lectures
-- publiques existantes ; la base ajoute seulement ce qui ne peut pas s'en déduire :
--   - figement 24 h de la liste des équipes retenues (tâche planifiée horaire) ;
--   - au lancement de chaque tour : retard du jour relevé (round_launch_delays) et, au premier
--     tour de chaque jour, contrôle de présence des équipes figées (presence_checks) ;
--   - trophées enregistrés à la clôture par le serveur (rôle de service) ;
--   - une lecture publique unique, public_gamification.
-- Le figement n'est qu'une photo servant à juger « Tous présents » : il ne bloque, ne retarde
-- ni ne signale aucune modification des inscriptions, des équipes ou des statuts (décision du
-- porteur, 2026-12-26). Aucun contrôle, déclencheur ou politique existant n'est modifié.
-- Tables lues seulement par public_gamification : RLS sans politique, aucun droit anon ni
-- authenticated (lecture service_role).

-- ---------------------------------------------------------------------------
-- Historique des joueur·ses (badges de fidélité)
-- ---------------------------------------------------------------------------

-- Corps de tournament_player_badges (20261228002300_duplicates_badges.sql), sans contrôle de
-- droits : partagé par la lecture du chargé et la lecture publique. Pour chaque joueur·se des
-- équipes du tournoi (tous statuts) : previous = nombre de tournois distincts du même dispositif,
-- terminés ou archivés, finis avant le début du tournoi, où la même personne était dans une
-- équipe présente ; other_committee = au moins un de ces tournois d'un autre comité.
create function public._player_history(p_tournament_id uuid)
returns table (player_id uuid, team_id uuid, previous int, other_committee boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with recursive
  cur as (
    select t.id, t.committee_id, t.program_id, t.starts_on from public.tournaments t where t.id = p_tournament_id
  ),
  roster as materialized (
    select p.id player_id, p.team_id, public._person_key(p.last_name, p.first_name, p.birth_date) k
    from cur
    join public.teams tm on tm.tournament_id = cur.id
    join public.players p on p.team_id = tm.id
  ),
  linked as (
    select public._person_key(pa.last_name, pa.first_name, pa.birth_date) a,
      public._person_key(pb.last_name, pb.first_name, pb.birth_date) b
    from public.person_links l
    join public.players pa on pa.id = l.player_a
    join public.players pb on pb.id = l.player_b
    where l.same
  ),
  edges as (
    select a, b from linked where a <> b
    union
    select b, a from linked where a <> b
  ),
  -- Même parcours que public._person_ids (20261228002200_season.sql), départ limité aux clés du
  -- tournoi : toute modification de la règle « même personne » se reporte dans les deux.
  walk (start, k) as (
    select distinct r.k, r.k from roster r
    union
    select w.start, e.b from walk w join edges e on e.a = w.k
  ),
  past as (
    select w.start, count(distinct t.id)::int previous, bool_or(t.committee_id <> cur.committee_id) other
    from walk w
    cross join cur
    join public.players p on public._person_key(p.last_name, p.first_name, p.birth_date) = w.k
    join public.teams tm on tm.id = p.team_id and tm.status = 'present'
    join public.tournaments t on t.id = tm.tournament_id
    where t.id <> cur.id
      and t.program_id = cur.program_id
      and t.status in ('finished', 'archived')
      and t.ends_on < cur.starts_on
    group by w.start
  )
  select r.player_id, r.team_id, coalesce(x.previous, 0), coalesce(x.other, false)
  from roster r
  left join past x on x.start = r.k;
$$;

-- Même sortie et mêmes droits qu'avant : [{ playerId, previous, otherCommittee }], réservé à
-- ceux qui gèrent le tournoi.
create or replace function public.tournament_player_badges(p_tournament_id uuid) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if auth.uid() is null or p_tournament_id is null or not public.can_manage_tournament(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.tournaments t where t.id = p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
      'playerId', h.player_id,
      'previous', h.previous,
      'otherCommittee', h.other_committee
    ) order by h.player_id), '[]'::jsonb)
  into v_result
  from public._player_history(p_tournament_id) h;

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

-- Figement : équipes retenues (confirmed ou present) 24 h avant le premier tour. Un seul par
-- tournoi, jamais réécrit.
create table public.presence_freezes (
  tournament_id uuid primary key references public.tournaments on delete cascade,
  team_ids uuid[] not null,
  frozen_at timestamptz not null default now()
);

-- Contrôle de présence d'un jour, fait au lancement de son premier tour.
create table public.presence_checks (
  tournament_id uuid references public.tournaments on delete cascade,
  day_index int not null,
  ok boolean not null,
  checked_at timestamptz not null default now(),
  primary key (tournament_id, day_index)
);

-- Retard du jour (day_delays.seconds) au premier lancement de chaque tour : day_delays n'a
-- qu'une ligne par jour, réécrite à chaque lancement (« Dans les temps », spec § 6).
create table public.round_launch_delays (
  tournament_id uuid references public.tournaments on delete cascade,
  day_index int not null,
  round int not null,
  seconds int not null,
  primary key (tournament_id, day_index, round)
);

-- Trophées d'équipe : défis d'équipe acquis à la clôture (atelier pour Meilleure attaque).
create table public.team_trophies (
  tournament_id uuid not null references public.tournaments on delete cascade,
  team_id uuid not null references public.teams on delete cascade,
  code text not null check (code in (
    'serie', 'invaincus', 'equilibristes', 'meilleure_attaque', 'remontada', 'muraille',
    'rebond', 'finisseurs', 'briseurs', 'tir_groupe', 'demarrage'
  )),
  workshop_id uuid references public.workshops on delete cascade,
  unique nulls not distinct (tournament_id, team_id, code, workshop_id)
);

-- État final des défis collectifs, enregistré à la clôture.
create table public.tournament_challenges (
  tournament_id uuid references public.tournaments on delete cascade,
  code text not null check (code in ('personne_banc', 'zero_forfait', 'dans_les_temps', 'tous_presents', 'suspense')),
  state text not null check (state in ('won', 'failed', 'not_offered')),
  primary key (tournament_id, code)
);

revoke all on public.presence_freezes, public.presence_checks, public.round_launch_delays,
  public.team_trophies, public.tournament_challenges from public, anon, authenticated, service_role;
grant select on public.presence_freezes, public.presence_checks, public.round_launch_delays,
  public.team_trophies, public.tournament_challenges to service_role;

alter table public.presence_freezes enable row level security;
alter table public.presence_checks enable row level security;
alter table public.round_launch_delays enable row level security;
alter table public.team_trophies enable row level security;
alter table public.tournament_challenges enable row level security;

-- ---------------------------------------------------------------------------
-- Figement 24 h
-- ---------------------------------------------------------------------------

-- Tournois ni brouillon, ni terminés, ni archivés, au planning publié, pas encore figés, dont le
-- premier tour (T, plus petit début des entrées « round » du déroulé publié) est dans moins de
-- 24 h et pas encore commencé (ni lancé en avance : aucun tour dans live_state.launched), et dont
-- le planning a été publié au moins 24 h avant T : fige les équipes confirmed ou present. Renvoie
-- le nombre de tournois figés. Un instantané illisible (début invalide…) n'empêche pas le figement
-- des autres tournois : il est sauté, avec un avertissement dans le journal.
create function public.freeze_tournament_presence() returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int := 0;
  v_candidate record;
  v_first_start timestamptz;
begin
  for v_candidate in
    select t.id, s.published_at, s.published_snapshot
    from public.tournaments t
    join public.schedules s on s.tournament_id = t.id
    where t.status not in ('draft', 'finished', 'archived')
      and s.published_snapshot is not null
      and s.published_at is not null
      and not exists (select 1 from public.presence_freezes z where z.tournament_id = t.id)
      -- Lancé avant l'horaire prévu : le tournoi a commencé, trop tard pour figer.
      and not exists (
        select 1 from public.live_state l, jsonb_array_elements(l.launched) e
        where l.tournament_id = t.id and e.value ->> 'kind' = 'round'
      )
  loop
    begin
      select min((e.value ->> 'start')::timestamptz) into v_first_start
      from jsonb_array_elements(
        case when jsonb_typeof(v_candidate.published_snapshot -> 'timeline') = 'array'
          then v_candidate.published_snapshot -> 'timeline' else '[]'::jsonb end
      ) e
      where jsonb_typeof(e.value) = 'object' and e.value ->> 'kind' = 'round';

      if v_first_start is not null
         and now() >= v_first_start - interval '24 hours'
         and now() < v_first_start
         and v_candidate.published_at <= v_first_start - interval '24 hours' then
        insert into public.presence_freezes (tournament_id, team_ids)
        values (
          v_candidate.id,
          coalesce(
            (select array_agg(tm.id order by tm.id) from public.teams tm
              where tm.tournament_id = v_candidate.id and tm.status in ('confirmed', 'present')),
            '{}'::uuid[]
          )
        )
        on conflict (tournament_id) do nothing;
        if found then
          v_count := v_count + 1;
        end if;
      end if;
    exception when others then
      raise warning 'freeze_tournament_presence: tournoi % sauté (%: %)', v_candidate.id, sqlstate, sqlerrm;
    end;
  end loop;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- Lancement d'un tour : retard relevé et contrôle de présence
-- ---------------------------------------------------------------------------

-- Déclencheur différé (à la validation, donc après l'écriture de day_delays par live_launch) :
-- - chaque tour nouvellement lancé (élément « round » ajouté à launched) enregistre le retard
--   courant de son jour (0 sans ligne day_delays), sans écraser un relevé existant ;
-- - si le tournoi est figé, chaque jour lancé sans contrôle reçoit le sien : ok = toutes les
--   équipes figées qui jouent ce jour-là (catégories du jour dans l'instantané publié ; null,
--   absent ou autre chose qu'un tableau = toutes ; [] = aucune ; identifiants non uuid ignorés)
--   sont au statut present. Une équipe figée supprimée depuis compte comme absente.
-- Il ne fait jamais échouer le lancement : toute erreur (instantané illisible…) est rattrapée,
-- signalée par un avertissement, et le relevé concerné est simplement absent.
create function public._live_launch_gamification() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_team_ids uuid[];
  v_snapshot jsonb;
begin
  begin
    insert into public.round_launch_delays (tournament_id, day_index, round, seconds)
    select new.tournament_id, (e.value ->> 'dayIndex')::int, (e.value ->> 'round')::int,
      coalesce((
        select d.seconds from public.day_delays d
        where d.tournament_id = new.tournament_id and d.day_index = (e.value ->> 'dayIndex')::int
      ), 0)
    from jsonb_array_elements(new.launched) e
    where e.value ->> 'kind' = 'round'
      and e.value ->> 'dayIndex' is not null
      and e.value ->> 'round' is not null
      and not coalesce(old.launched, '[]'::jsonb) @> jsonb_build_array(e.value)
    on conflict do nothing;
  exception when others then
    raise warning '_live_launch_gamification: retard non relevé, tournoi % (%: %)', new.tournament_id, sqlstate, sqlerrm;
  end;

  begin
    select z.team_ids into v_team_ids from public.presence_freezes z where z.tournament_id = new.tournament_id;
    if not found then
      return null;
    end if;
    select s.published_snapshot into v_snapshot from public.schedules s where s.tournament_id = new.tournament_id;

    insert into public.presence_checks (tournament_id, day_index, ok)
    select new.tournament_id, l.day_index, not exists (
      select 1
      from unnest(v_team_ids) ft (id)
      left join public.teams tm on tm.id = ft.id
      where tm.id is null
        or (
          tm.status <> 'present'
          and (c.category_ids is null or tm.category_id = any (c.category_ids))
        )
    )
    from (
      select distinct (e.value ->> 'dayIndex')::int day_index
      from jsonb_array_elements(new.launched) e
      where e.value ->> 'kind' = 'round' and e.value ->> 'dayIndex' is not null
    ) l
    left join lateral (
      select array(
        select x.id::uuid
        from jsonb_array_elements_text(d.value -> 'categoryIds') x (id)
        where x.id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      ) category_ids
      from jsonb_array_elements(
        case when jsonb_typeof(v_snapshot -> 'days') = 'array' then v_snapshot -> 'days' else '[]'::jsonb end
      ) d
      where jsonb_typeof(d.value) = 'object'
        and d.value ->> 'dayIndex' = l.day_index::text
        and jsonb_typeof(d.value -> 'categoryIds') = 'array'
      limit 1
    ) c on true
    where not exists (
      select 1 from public.presence_checks pc
      where pc.tournament_id = new.tournament_id and pc.day_index = l.day_index
    )
    on conflict do nothing;
  exception when others then
    raise warning '_live_launch_gamification: contrôle de présence non fait, tournoi % (%: %)', new.tournament_id, sqlstate, sqlerrm;
  end;

  return null;
end;
$$;

create constraint trigger live_state_gamification
after insert or update of launched on public.live_state
deferrable initially deferred
for each row execute function public._live_launch_gamification();

-- ---------------------------------------------------------------------------
-- Trophées (écrits par le serveur à la clôture)
-- ---------------------------------------------------------------------------

-- Remplace les trophées du tournoi. p_teams : [{ teamId, code, workshopId | null }] ;
-- p_collective : [{ code, state }]. Équipe ou atelier d'un autre tournoi : TROPHY_TEAM_INVALID ;
-- tournoi archivé : TROPHY_ARCHIVED (rien n'est remplacé). Le statut n'est pas vérifié : après un
-- échec du passage en « terminé », des lignes peuvent exister pour un tournoi en cours ;
-- public_gamification ne les montre pas et la clôture suivante les remplace.
create function public.store_tournament_trophies(p_tournament_id uuid, p_teams jsonb, p_collective jsonb) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  if p_tournament_id is null
     or jsonb_typeof(p_teams) is distinct from 'array'
     or jsonb_typeof(p_collective) is distinct from 'array' then
    raise exception 'TROPHY_INVALID' using errcode = 'P0001';
  end if;
  -- Écritures successives du même tournoi sérialisées.
  select t.status into v_status from public.tournaments t where t.id = p_tournament_id for no key update;
  if not found then
    raise exception 'TROPHY_INVALID' using errcode = 'P0001';
  end if;
  -- Un tournoi archivé garde ses trophées tels qu'enregistrés (spec § 8).
  if v_status = 'archived' then
    raise exception 'TROPHY_ARCHIVED' using errcode = 'P0001';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_teams) e
    where not exists (
        select 1 from public.teams tm
        where tm.id = (e.value ->> 'teamId')::uuid and tm.tournament_id = p_tournament_id
      )
      or (
        e.value ->> 'workshopId' is not null
        and not exists (
          select 1 from public.workshops w
          where w.id = (e.value ->> 'workshopId')::uuid and w.tournament_id = p_tournament_id
        )
      )
  ) then
    raise exception 'TROPHY_TEAM_INVALID' using errcode = 'P0001';
  end if;

  delete from public.team_trophies where tournament_id = p_tournament_id;
  delete from public.tournament_challenges where tournament_id = p_tournament_id;

  insert into public.team_trophies (tournament_id, team_id, code, workshop_id)
  select distinct p_tournament_id, (e.value ->> 'teamId')::uuid, e.value ->> 'code', (e.value ->> 'workshopId')::uuid
  from jsonb_array_elements(p_teams) e;

  insert into public.tournament_challenges (tournament_id, code, state)
  select p_tournament_id, e.value ->> 'code', e.value ->> 'state'
  from jsonb_array_elements(p_collective) e;
end;
$$;

-- ---------------------------------------------------------------------------
-- Lecture publique
-- ---------------------------------------------------------------------------

-- null si le tournoi est brouillon ou introuvable ; sinon :
-- { badges: [{ teamId, previous: [10, 3, 1] }], scoredWorkshopIds, freeze: { teamIds } | null,
--   checks: [{ dayIndex, ok }], launchDelays: [{ dayIndex, round, seconds }],
--   trophies: null | { teams: [{ teamId, code, workshopId }], collective: [{ code, state }],
--                      rarity: { scope: 'tournament' | 'season', teams, counts: { code: n } } } }.
-- badges : équipes confirmed, present ou forfeit, paliers ≥ 1 de leurs joueur·ses, du plus haut
-- au plus bas ; jamais de nom ni de présence dans un autre comité. trophies : tournoi terminé ou
-- archivé seulement. Rareté sur la saison dès 3 tournois terminés ou archivés du même comité, de
-- la même saison et du même dispositif ayant des défis collectifs enregistrés ; sinon sur le
-- tournoi. teams = équipes confirmed, present ou forfeit du périmètre ; counts = équipes
-- distinctes ayant le trophée (Meilleure attaque comptée une fois par équipe).
create function public.public_gamification(p_slug text) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_t public.tournaments;
  v_trophies jsonb;
  v_scope uuid[];
  v_scope_name text;
  v_badges jsonb;
begin
  select * into v_t from public.tournaments t where t.slug = p_slug and t.status <> 'draft';
  if not found then
    return null;
  end if;

  -- Historique calculé une fois pour tout le tournoi.
  with history as materialized (
    select h.team_id, h.previous from public._player_history(v_t.id) h where h.previous >= 1
  )
  select coalesce(jsonb_agg(jsonb_build_object('teamId', tm.id, 'previous', coalesce(p.tiers, '[]'::jsonb))
      order by tm.number, tm.id), '[]'::jsonb)
  into v_badges
  from public.teams tm
  left join lateral (
    select jsonb_agg(x.previous order by x.previous desc) tiers from history x where x.team_id = tm.id
  ) p on true
  where tm.tournament_id = v_t.id and tm.status in ('confirmed', 'present', 'forfeit');

  if v_t.status in ('finished', 'archived') then
    select coalesce(array_agg(t.id), '{}') into v_scope
    from public.tournaments t
    where t.committee_id = v_t.committee_id
      and t.season_id = v_t.season_id
      and t.program_id = v_t.program_id
      and t.status in ('finished', 'archived')
      and exists (select 1 from public.tournament_challenges c where c.tournament_id = t.id);
    if cardinality(v_scope) >= 3 then
      v_scope_name := 'season';
    else
      v_scope_name := 'tournament';
      v_scope := array[v_t.id];
    end if;

    v_trophies := jsonb_build_object(
      'teams', coalesce((
        select jsonb_agg(jsonb_build_object('teamId', x.team_id, 'code', x.code, 'workshopId', x.workshop_id)
          order by tm.number, x.team_id, x.code, x.workshop_id)
        from public.team_trophies x
        join public.teams tm on tm.id = x.team_id
        where x.tournament_id = v_t.id
      ), '[]'::jsonb),
      'collective', coalesce((
        select jsonb_agg(jsonb_build_object('code', c.code, 'state', c.state) order by c.code)
        from public.tournament_challenges c
        where c.tournament_id = v_t.id
      ), '[]'::jsonb),
      'rarity', jsonb_build_object(
        'scope', v_scope_name,
        'teams', (
          select count(*)::int from public.teams tm
          where tm.tournament_id = any (v_scope) and tm.status in ('confirmed', 'present', 'forfeit')
        ),
        'counts', coalesce((
          select jsonb_object_agg(n.code, n.teams)
          from (
            select x.code, count(distinct x.team_id)::int teams
            from public.team_trophies x
            where x.tournament_id = any (v_scope)
            group by x.code
          ) n
        ), '{}'::jsonb)
      )
    );
  end if;

  return jsonb_build_object(
    'badges', v_badges,
    'scoredWorkshopIds', coalesce((
      select jsonb_agg(w.id order by w.id)
      from public.workshops w
      where w.tournament_id = v_t.id and w.rule ->> 'type' = 'versus'
    ), '[]'::jsonb),
    'freeze', (
      select jsonb_build_object('teamIds', to_jsonb(z.team_ids))
      from public.presence_freezes z where z.tournament_id = v_t.id
    ),
    'checks', coalesce((
      select jsonb_agg(jsonb_build_object('dayIndex', c.day_index, 'ok', c.ok) order by c.day_index)
      from public.presence_checks c where c.tournament_id = v_t.id
    ), '[]'::jsonb),
    'launchDelays', coalesce((
      select jsonb_agg(jsonb_build_object('dayIndex', d.day_index, 'round', d.round, 'seconds', d.seconds)
        order by d.day_index, d.round)
      from public.round_launch_delays d where d.tournament_id = v_t.id
    ), '[]'::jsonb),
    'trophies', v_trophies
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Droits d'exécution
-- ---------------------------------------------------------------------------

revoke all on function public._player_history(uuid) from public, anon, authenticated, service_role;
revoke all on function public.tournament_player_badges(uuid) from public, anon, authenticated, service_role;
revoke all on function public.freeze_tournament_presence() from public, anon, authenticated, service_role;
revoke all on function public._live_launch_gamification() from public, anon, authenticated, service_role;
revoke all on function public.store_tournament_trophies(uuid, jsonb, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.public_gamification(text) from public, anon, authenticated, service_role;

grant execute on function public.tournament_player_badges(uuid) to authenticated;
grant execute on function public.store_tournament_trophies(uuid, jsonb, jsonb) to service_role;
grant execute on function public.public_gamification(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Planification : chaque heure à la 7e minute (cron.schedule remplace une tâche du même nom).
-- ---------------------------------------------------------------------------

create extension if not exists pg_cron;

select cron.schedule('freeze-tournament-presence', '7 * * * *', 'select public.freeze_tournament_presence()');
