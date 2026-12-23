-- Recalcul de la suite du planning : enregistrement des tours pas encore commencés avec la
-- liste d'équipes à jour (ajouts sur place, forfaits), avant comme pendant le tournoi.
-- Les migrations jusqu'à 20261223001200 sont en production : rien n'y est modifié, aucune
-- fonction existante n'est redéfinie.
--
-- Ce qui est figé (même règle que firstRecalculableRound / frozenBreakIndexes,
-- src/domain/schedule/rest.ts) :
-- - premier tour recalculable F = plus petit tour tel que ni lui ni aucun tour suivant n'a
--   été lancé au chrono (live_state.launched, tous jours confondus, même arrêté depuis) ni
--   n'a de rencontre de rotation avec un résultat (matches.result_locked) ;
-- - bloc figé : lancé, avec une rencontre qui a un résultat, au format « libre » (ses
--   rencontres sont créées par la table, create_free_match : jamais supprimées), ou avec
--   une rencontre d'une catégorie qualifiée (final_brackets : jamais modifiée).
--
-- Premier tour d'une équipe ajoutée (teams.schedule_from_round) : le classement ne lui
-- compte aucun repos avant ce tour. Écrit seulement par save_schedule_rest ; lisible par
-- le chargé comme le reste de teams (droit select de table), jamais modifiable en direct
-- (update accordé colonne par colonne, cette colonne n'en fait pas partie). Le navigateur
-- le recopie dans l'instantané publié (teams[].fromRound).
--
-- Absences d'une équipe partie (teams.schedule_absences) : liste de [début, fin] (début
-- inclus, fin exclue, fin null = absence en cours). Le classement ne lui compte aucun repos
-- pendant une absence : une équipe forfait qui revient ne gagne pas de points pour les tours
-- qu'elle n'a pas joués. Mêmes droits que schedule_from_round ; recopiée dans l'instantané
-- (teams[].absentRounds).

-- ---------------------------------------------------------------------------
-- Colonne
-- ---------------------------------------------------------------------------

alter table public.teams
  add column schedule_from_round int check (schedule_from_round >= 1),
  add column schedule_absences jsonb not null default '[]'
    check (jsonb_typeof(schedule_absences) = 'array');

-- ---------------------------------------------------------------------------
-- Aides internes
-- ---------------------------------------------------------------------------

-- Premier tour recalculable, null si tous les tours sont figés (1 si rien ne l'est).
create function public._first_recalculable_round(p_tournament_id uuid) returns int
language sql
stable
security definer
set search_path = ''
as $$
  with total as (
    select coalesce(sum(sd.round_count), 0)::int as n
    from public.schedule_days sd where sd.tournament_id = p_tournament_id
  ),
  frozen as (
    select greatest(
      0,
      coalesce((
        select max(m.round) from public.matches m
        where m.tournament_id = p_tournament_id and m.phase = 'rotation' and m.result_locked
      ), 0),
      coalesce((
        select max((e.value ->> 'round')::int)
        from public.live_state ls
        cross join lateral jsonb_array_elements(ls.launched) e
        where ls.tournament_id = p_tournament_id
          and e.value ->> 'kind' = 'round'
          and jsonb_typeof(e.value -> 'round') = 'number'
      ), 0)
    ) as last_round
  )
  select case when frozen.last_round >= total.n then null else frozen.last_round + 1 end
  from total, frozen;
$$;

-- Blocs du déroulé dans l'ordre de l'instantané (breakIndex, base 0) : même ordre que
-- _break_index et toScheduleDraft (jour, tour, ordre d'affichage, identifiant).
create function public._schedule_break_order(p_tournament_id uuid)
returns table (break_id uuid, break_index int, kind text, workshop_id uuid, rupture_format text)
language sql
stable
security definer
set search_path = ''
as $$
  select sb.id,
    (row_number() over (order by sb.day_index, sb.after_round, sb.sort_order, sb.id) - 1)::int,
    sb.kind, sb.workshop_id, sb.rupture_format
  from public.schedule_breaks sb
  where sb.tournament_id = p_tournament_id;
$$;

-- Indices des blocs figés (triés) : lancés, avec un résultat, au format libre, ou avec une
-- rencontre d'une catégorie qualifiée (le navigateur fige aussi ces blocs : la catégorie ne
-- change pas).
create function public._frozen_break_indexes(p_tournament_id uuid) returns int[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(b.break_index order by b.break_index), '{}')
  from public._schedule_break_order(p_tournament_id) b
  where b.rupture_format = 'free'
     or exists (
       select 1 from public.matches m
       where m.break_id = b.break_id
         and (m.result_locked or public._category_qualified(p_tournament_id, m.category_id))
     )
     or exists (
       select 1
       from public.live_state ls
       cross join lateral jsonb_array_elements(ls.launched) e
       where ls.tournament_id = p_tournament_id
         and e.value ->> 'kind' = 'break'
         and e.value ->> 'breakIndex' = b.break_index::text
     );
$$;

-- Contrôles de publish_schedule sur un instantané (recopiés, publish_schedule inchangé) :
-- objet de 2 Mo au plus, clés de premier niveau connues, toute équipe référencée
-- (« teamId » / « teamIds », à toute profondeur) confirmée, présente ou forfait du tournoi,
-- ou présente dans une rencontre enregistrée du tournoi. Appelé après l'écriture des
-- rencontres : celles qui restent sont les rencontres figées (gardées telles quelles) et les
-- nouvelles (équipes confirmées ou présentes seulement). Une équipe refusée, en attente ou
-- en liste d'attente après avoir joué un tour figé reste donc publiable.
create function public._check_schedule_snapshot(p_tournament_id uuid, p_snapshot jsonb) returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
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
           and (
             t.status in ('confirmed', 'present', 'forfeit')
             or exists (
               select 1 from public.match_teams mt
               join public.matches ma on ma.id = mt.match_id
               where mt.team_id = t.id and ma.tournament_id = p_tournament_id
             )
           )
       )
  ) then
    raise exception 'SCHEDULE_INVALID' using errcode = 'P0001';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- save_schedule_rest : remplace la suite du planning, tout ou rien
-- ---------------------------------------------------------------------------

-- p_schedule : même forme que pour save_schedule. Jours, blocs et réglages enregistrés ne
-- changent pas : seules ses rencontres comptent, et elles ne peuvent appartenir qu'aux
-- tours ≥ p_from_round ou aux blocs de rupture non figés (breakIndex dans l'ordre de
-- l'instantané). Une rencontre d'un tour < p_from_round ou d'un bloc figé est refusée.
-- Les rencontres enregistrées de ces tours et blocs sont remplacées (forfaits déclarés
-- d'avance compris) ; celles des tours et blocs figés restent identiques.
--
-- p_snapshot : pendant le tournoi, instantané construit par le navigateur, publié dans la
-- même transaction (le statut reste « published » : la table de marque n'est jamais
-- bloquée). Avant le tournoi : null, le planning repasse en brouillon ; refusé
-- (SCHEDULE_ROUND_STARTED) dès qu'un créneau a été lancé ou un résultat saisi.
--
-- Équipe ajoutée : équipe d'une rencontre remplacée absente de la liste précédente
-- (équipes de l'instantané publié et de toute rencontre enregistrée hors blocs libres, où
-- la table peut placer une équipe jamais planifiée). Son premier tour vaut p_from_round ;
-- un premier tour plus petit déjà enregistré est gardé. p_from_round = 1 (tout recalculé) :
-- plus aucun premier tour ni aucune absence.
--
-- Absences (même règle que teamAbsences, src/domain/schedule/rest.ts) : une équipe de la
-- liste précédente qui n'est plus confirmée ni présente (elle ne peut donc avoir aucune
-- rencontre fournie) est absente à partir de p_from_round, sauf absence déjà en cours ; une
-- équipe confirmée ou présente dont l'absence est en cours et qui rejoue dans les rencontres
-- fournies revient à p_from_round (absence fermée, supprimée si elle commençait à ce tour).
create function public.save_schedule_rest(
  p_tournament_id uuid,
  p_expected_revision int,
  p_from_round int,
  p_schedule jsonb,
  p_snapshot jsonb default null
) returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_t public.tournaments;
  v_revision int;
  v_rounds int;
  v_first int;
  v_frozen int[];
  v_open_breaks uuid[];
  v_prev_teams uuid[];
  v_deleted uuid[];
  v_forfeits int;
  v_inserted int := 0;
  v_added int := 0;
  v_version int;
  v_new_teams uuid[] := '{}';
  v_match_id uuid;
  v_break_id uuid;
  v_break_idx int;
  v_ws_id uuid;
  v_ws_tournament uuid;
  v_ws_in_rotation boolean;
  v_ws_rule text;
  v_ws_family text;
  v_ws_closed timestamptz;
  v_phase text;
  v_round int;
  v_category uuid;
  v_n_teams int;
  v_team_status text;
  v_team_category uuid;
  v_team_tournament uuid;
  v_team_id uuid;
  v_constraint text;
  m record;
  tm record;
begin
  -- Tournoi inconnu et absence de droits renvoient le même code.
  if v_uid is null or p_tournament_id is null or not public.can_manage_tournament(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  -- Même verrou que save_schedule et publish_schedule. Il attend aussi les saisies, le
  -- chrono et les rencontres libres en cours (FOR SHARE) : un tour lancé ou un résultat
  -- saisi pendant le calcul est vu ci-dessous.
  select * into v_t from public.tournaments t where t.id = p_tournament_id for no key update;
  if not found then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_t.status in ('finished', 'archived') then
    raise exception 'SCHEDULE_TOURNAMENT_CLOSED' using errcode = 'P0001';
  end if;

  -- 1. Révision
  select s.revision into v_revision from public.schedules s where s.tournament_id = p_tournament_id;
  if p_expected_revision is null or p_expected_revision <> coalesce(v_revision, 0) then
    raise exception 'SCHEDULE_STALE' using errcode = 'P0001';
  end if;
  if v_revision is null then
    raise exception 'SCHEDULE_EMPTY' using errcode = 'P0001';
  end if;

  -- 2. Premier tour recalculable côté serveur
  select coalesce(sum(sd.round_count), 0)::int into v_rounds
  from public.schedule_days sd where sd.tournament_id = p_tournament_id;
  v_first := public._first_recalculable_round(p_tournament_id);
  if v_first is null then
    raise exception 'SCHEDULE_NOTHING_TO_RECALCULATE' using errcode = 'P0001';
  end if;
  if p_from_round is null or p_from_round < 1 or p_from_round > v_rounds then
    raise exception 'SCHEDULE_INVALID' using errcode = 'P0001';
  end if;
  if p_from_round < v_first then
    raise exception 'SCHEDULE_ROUND_STARTED' using errcode = 'P0001';
  end if;

  if jsonb_typeof(p_schedule) is distinct from 'object'
     or coalesce(jsonb_typeof(p_schedule -> 'matches'), 'array') <> 'array'
     or jsonb_array_length(coalesce(p_schedule -> 'matches', '[]')) > 3000 then
    raise exception 'SCHEDULE_INVALID' using errcode = 'P0001';
  end if;
  if p_snapshot is not null and v_t.status = 'draft' then
    raise exception 'SCHEDULE_TOURNAMENT_DRAFT' using errcode = 'P0001';
  end if;
  -- Sans instantané le planning repasse en brouillon, ce qui fermerait la table : refusé dès
  -- que le jeu a commencé (le navigateur a calculé avant le lancement ou la saisie).
  if p_snapshot is null and (
    exists (
      select 1 from public.live_state ls
      where ls.tournament_id = p_tournament_id
        and jsonb_typeof(ls.launched) = 'array' and jsonb_array_length(ls.launched) > 0
    )
    or exists (select 1 from public.matches ma where ma.tournament_id = p_tournament_id and ma.result_locked)
  ) then
    raise exception 'SCHEDULE_ROUND_STARTED' using errcode = 'P0001';
  end if;

  -- 3. Ce qui est remplacé : rencontres des tours ≥ p_from_round et des blocs de rupture
  -- non figés. Une catégorie qualifiée n'y perd aucune rencontre.
  v_frozen := public._frozen_break_indexes(p_tournament_id);
  select coalesce(array_agg(b.break_id), '{}') into v_open_breaks
  from public._schedule_break_order(p_tournament_id) b
  where b.kind = 'rupture' and b.break_index <> all (v_frozen);

  select coalesce(array_agg(ma.id), '{}') into v_deleted
  from public.matches ma
  where ma.tournament_id = p_tournament_id
    and ((ma.phase = 'rotation' and ma.round >= p_from_round)
         or (ma.phase = 'rupture' and ma.break_id = any (v_open_breaks)));
  if exists (
    select 1 from public.matches ma
    where ma.id = any (v_deleted) and public._category_qualified(p_tournament_id, ma.category_id)
  ) then
    raise exception 'CATEGORY_QUALIFIED' using errcode = 'P0001';
  end if;

  -- Liste précédente, avant l'écriture : instantané publié et rencontres enregistrées, sauf
  -- celles des blocs libres (la table peut y placer une équipe jamais planifiée).
  select coalesce(array_agg(distinct x.team_id), '{}') into v_prev_teams
  from (
    select (e.value ->> 'teamId')::uuid as team_id
    from public.schedules s
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(s.published_snapshot -> 'teams') = 'array'
        then s.published_snapshot -> 'teams' else '[]'::jsonb end) e
    where s.tournament_id = p_tournament_id
      and jsonb_typeof(e.value -> 'teamId') = 'string'
    union
    select mt.team_id
    from public.match_teams mt
    join public.matches ma on ma.id = mt.match_id
    left join public.schedule_breaks sb on sb.id = ma.break_id
    where ma.tournament_id = p_tournament_id
      and sb.rupture_format is distinct from 'free'
  ) x;

  select count(*)::int into v_forfeits from public.match_forfeits mf where mf.match_id = any (v_deleted);

  -- 4 et 5. Contrôle et écriture des rencontres. Tout défaut de forme (classes SQLSTATE 22 :
  -- données, 23 : intégrité) devient SCHEDULE_INVALID ; les codes métier passent tels quels.
  begin
    delete from public.matches where id = any (v_deleted);

    for m in select e.value from jsonb_array_elements(coalesce(p_schedule -> 'matches', '[]')) as e(value) loop
      v_phase := m.value ->> 'phase';
      if v_phase is null or v_phase not in ('rotation', 'rupture')
         or jsonb_typeof(m.value -> 'teams') is distinct from 'array' then
        raise exception 'SCHEDULE_INVALID' using errcode = 'P0001';
      end if;
      v_n_teams := jsonb_array_length(m.value -> 'teams');
      if v_n_teams < 1 or v_n_teams > 64 then
        raise exception 'SCHEDULE_TEAM_INVALID' using errcode = 'P0001';
      end if;

      v_category := (m.value ->> 'categoryId')::uuid;
      if not exists (
        select 1 from public.tournament_categories tc
        where tc.id = v_category and tc.tournament_id = p_tournament_id
      ) then
        raise exception 'SCHEDULE_INVALID' using errcode = 'P0001';
      end if;
      if public._category_qualified(p_tournament_id, v_category) then
        raise exception 'CATEGORY_QUALIFIED' using errcode = 'P0001';
      end if;

      v_ws_id := (m.value ->> 'workshopId')::uuid;
      select w.tournament_id, w.in_rotation, w.rule ->> 'type', a.family_id, w.closed_at
        into v_ws_tournament, v_ws_in_rotation, v_ws_rule, v_ws_family, v_ws_closed
      from public.workshops w
      join public.activities a on a.id = w.activity_id
      where w.id = v_ws_id;
      if not found or v_ws_tournament <> p_tournament_id then
        raise exception 'SCHEDULE_WORKSHOP_INVALID' using errcode = 'P0001';
      end if;
      -- Atelier fermé : la rencontre serait neutralisée au classement.
      if v_ws_closed is not null then
        raise exception 'SCHEDULE_INVALID' using errcode = 'P0001';
      end if;

      v_round := null;
      v_break_id := null;
      if v_phase = 'rotation' then
        if not v_ws_in_rotation then
          raise exception 'SCHEDULE_WORKSHOP_INVALID' using errcode = 'P0001';
        end if;
        v_round := (m.value ->> 'round')::int;
        if v_round is null or v_round > v_rounds then
          raise exception 'SCHEDULE_ROUND_OUT_OF_RANGE' using errcode = 'P0001';
        end if;
        -- Tour figé : rien n'y est fourni.
        if v_round < p_from_round then
          raise exception 'SCHEDULE_INVALID' using errcode = 'P0001';
        end if;
        if v_n_teams not between 2 and 3 then
          raise exception 'SCHEDULE_TEAM_INVALID' using errcode = 'P0001';
        end if;
        if v_n_teams = 3 and v_ws_rule = 'versus' then
          raise exception 'SCHEDULE_TRIO_NOT_ALLOWED' using errcode = 'P0001';
        end if;
      else
        v_break_idx := (m.value ->> 'breakIndex')::int;
        select b.break_id into v_break_id
        from public._schedule_break_order(p_tournament_id) b
        where b.break_index = v_break_idx and b.break_id = any (v_open_breaks);
        if v_break_id is null then
          -- Bloc de rupture figé seulement parce qu'il a été lancé ou qu'une rencontre y a un
          -- résultat (pendant le calcul) : à recalculer.
          if exists (
            select 1 from public._schedule_break_order(p_tournament_id) b
            where b.break_index = v_break_idx
              and b.kind = 'rupture'
              and b.rupture_format is distinct from 'free'
              and not exists (
                select 1 from public.matches ma
                where ma.break_id = b.break_id and public._category_qualified(p_tournament_id, ma.category_id)
              )
              and (
                exists (select 1 from public.matches ma where ma.break_id = b.break_id and ma.result_locked)
                or exists (
                  select 1
                  from public.live_state ls
                  cross join lateral jsonb_array_elements(ls.launched) e
                  where ls.tournament_id = p_tournament_id
                    and e.value ->> 'kind' = 'break'
                    and e.value ->> 'breakIndex' = b.break_index::text
                )
              )
          ) then
            raise exception 'SCHEDULE_ROUND_STARTED' using errcode = 'P0001';
          end if;
          -- Bloc inconnu, qui n'est pas une rupture, au format libre ou d'une catégorie qualifiée.
          raise exception 'SCHEDULE_INVALID' using errcode = 'P0001';
        end if;
        if v_ws_family <> 'rupture' or not exists (
          select 1 from public.schedule_breaks sb where sb.id = v_break_id and sb.workshop_id = v_ws_id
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
      v_inserted := v_inserted + 1;

      for tm in
        select e.value, e.ordinality
        from jsonb_array_elements(m.value -> 'teams') with ordinality as e(value, ordinality)
      loop
        v_team_id := (tm.value ->> 'teamId')::uuid;
        select t.status, t.category_id, t.tournament_id
          into v_team_status, v_team_category, v_team_tournament
        from public.teams t where t.id = v_team_id;
        -- Équipes du calcul seulement : une équipe forfait garde ses rencontres figées.
        if not found or v_team_tournament <> p_tournament_id
           or v_team_status not in ('confirmed', 'present') then
          raise exception 'SCHEDULE_INVALID' using errcode = 'P0001';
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
        v_new_teams := array_append(v_new_teams, v_team_id);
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

    -- Catégories du jour (même règle que save_schedule).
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

  -- Premier tour des équipes ajoutées, absences des équipes parties.
  if p_from_round = 1 then
    update public.teams set schedule_from_round = null, schedule_absences = '[]'
    where tournament_id = p_tournament_id
      and (schedule_from_round is not null or schedule_absences <> '[]'::jsonb);
  else
    update public.teams t
    set schedule_from_round = least(coalesce(t.schedule_from_round, p_from_round), p_from_round)
    where t.id = any (v_new_teams)
      and (
        (t.schedule_from_round is null and t.id <> all (v_prev_teams))
        or t.schedule_from_round > p_from_round
      );
    select count(*)::int into v_added
    from public.teams t
    where t.id = any (v_new_teams) and t.schedule_from_round = p_from_round and t.id <> all (v_prev_teams);

    -- Départ : absence ouverte à p_from_round.
    update public.teams t
    set schedule_absences = t.schedule_absences || jsonb_build_array(jsonb_build_array(p_from_round, null))
    where t.tournament_id = p_tournament_id
      and t.id = any (v_prev_teams)
      and t.status not in ('confirmed', 'present')
      and t.id <> all (v_new_teams)
      and not exists (
        select 1 from jsonb_array_elements(t.schedule_absences) a(value) where a.value -> 1 = 'null'::jsonb
      );
    -- Retour : absence en cours fermée à p_from_round.
    update public.teams t
    set schedule_absences = (
      select coalesce(
        jsonb_agg(
          case when a.value -> 1 = 'null'::jsonb then jsonb_build_array(a.value -> 0, p_from_round) else a.value end
          order by a.ordinality
        ),
        '[]'::jsonb
      )
      from jsonb_array_elements(t.schedule_absences) with ordinality a(value, ordinality)
      where not (a.value -> 1 = 'null'::jsonb and (a.value ->> 0)::int >= p_from_round)
    )
    where t.tournament_id = p_tournament_id
      and t.status in ('confirmed', 'present')
      and t.id = any (v_new_teams)
      and exists (
        select 1 from jsonb_array_elements(t.schedule_absences) a(value) where a.value -> 1 = 'null'::jsonb
      );
  end if;

  -- Révision ; pendant le tournoi, publication dans la même transaction.
  if p_snapshot is not null then
    perform public._check_schedule_snapshot(p_tournament_id, p_snapshot);
    update public.schedules
    set revision = revision + 1,
        updated_at = now(),
        published_version = published_version + 1,
        published_revision = revision + 1,
        published_at = now(),
        published_snapshot = p_snapshot,
        status = 'published'
    where tournament_id = p_tournament_id
    returning revision, published_version into v_revision, v_version;
  else
    update public.schedules
    set revision = revision + 1, updated_at = now(), status = 'draft'
    where tournament_id = p_tournament_id
    returning revision into v_revision;
  end if;

  -- 6. Journal : identifiants et compteurs seulement.
  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    v_uid, 'schedule.rest_saved', 'schedule', p_tournament_id::text,
    jsonb_build_object(
      'tournament_id', p_tournament_id, 'revision', v_revision, 'from_round', p_from_round,
      'deleted', cardinality(v_deleted), 'inserted', v_inserted, 'forfeits_dropped', v_forfeits,
      'added_teams', v_added
    ) || case when v_version is null then '{}'::jsonb else jsonb_build_object('published_version', v_version) end
  );
  return v_revision;
end;
$$;

-- ---------------------------------------------------------------------------
-- Droits d'exécution
-- ---------------------------------------------------------------------------

revoke all on function public._first_recalculable_round(uuid) from public, anon, authenticated, service_role;
revoke all on function public._schedule_break_order(uuid) from public, anon, authenticated, service_role;
revoke all on function public._frozen_break_indexes(uuid) from public, anon, authenticated, service_role;
revoke all on function public._check_schedule_snapshot(uuid, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.save_schedule_rest(uuid, int, int, jsonb, jsonb)
  from public, anon, authenticated, service_role;

grant execute on function public.save_schedule_rest(uuid, int, int, jsonb, jsonb) to authenticated;
