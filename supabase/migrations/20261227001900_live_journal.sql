-- Module 6b : journal du chrono et statistiques d'organisation (spec
-- docs/superpowers/specs/2026-12-24-module-6b-statistiques-design.md, § 6.4). Les migrations
-- jusqu'à 20261226001600 sont en production : rien n'y est modifié.
--
-- Journal : une ligne par action du chrono (lancement d'un créneau du déroulé ou de périodes de
-- phase finale, pause, reprise, arrêt, retard manuel) et par changement de statut du tournoi,
-- écrite dans la même transaction que l'action ; jamais modifiée ni supprimée. Une action sans
-- effet (double clic, arrêt d'un créneau déjà terminé) ou refusée n'écrit rien. Identifiants et
-- valeurs du chrono seulement, ni auteur ni donnée personnelle. Lecture : chargé du tournoi et
-- architecte.

-- ---------------------------------------------------------------------------
-- Journal
-- ---------------------------------------------------------------------------

-- slot (launch) : { kind: 'round' | 'break' | 'final', round, breakIndex, slotSeconds } ;
-- day_index : jour du créneau (launch, delay) ou du créneau en cours (pause, resume, stop) ;
-- delay_minutes : retard manuel arrondi à la minute ; status : nouveau statut du tournoi.
create table public.live_events (
  id bigint generated always as identity primary key,
  tournament_id uuid not null references public.tournaments on delete cascade,
  at timestamptz not null default now(),
  kind text not null check (kind in ('launch', 'pause', 'resume', 'stop', 'delay', 'status')),
  day_index int,
  slot jsonb,
  delay_minutes int,
  status text
);
create index live_events_tournament_idx on public.live_events (tournament_id, at, id);

revoke all on public.live_events from public, anon, authenticated, service_role;
grant select on public.live_events to authenticated, service_role;
alter table public.live_events enable row level security;
create policy live_events_select on public.live_events
  for select to authenticated
  using ((select public.can_manage_tournament(tournament_id)));

-- Changement de statut du tournoi (la clôture : dernier passage en « finished »).
create function public._live_event_status() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    insert into public.live_events (tournament_id, kind, status) values (new.id, 'status', new.status);
  end if;
  return null;
end;
$$;

create trigger tournaments_live_event_status
  after update of status on public.tournaments
  for each row execute function public._live_event_status();

-- ---------------------------------------------------------------------------
-- Fonctions du chrono redéfinies (même signature, même comportement ; droits conservés)
-- ---------------------------------------------------------------------------

-- live_launch : dernière définition (20261223001200_finals.sql), plus la ligne du journal.
create or replace function public.live_launch(
  p_tournament_id uuid,
  p_day_index int,
  p_kind text,
  p_round int,
  p_break_index int,
  p_play_seconds int,
  p_slot_seconds int
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_state public.live_state;
  v_entry jsonb;
  v_start timestamptz;
  v_slot jsonb;
begin
  perform public._live_guard(p_tournament_id);
  v_entry := public._live_slot_entry(p_tournament_id, p_day_index, p_kind, p_round, p_break_index);
  v_start := (v_entry ->> 'start')::timestamptz;
  -- Durée du créneau = sa longueur prévue ; début prévu à 6 h au plus de maintenant (un
  -- créneau d'un autre jour lancé par erreur n'enregistre pas un retard de ±24 h).
  if v_entry is null
     or p_play_seconds is null or p_slot_seconds is null
     or p_slot_seconds < 1
     or p_slot_seconds <> round(extract(epoch from (v_entry ->> 'end')::timestamptz - v_start))
     or p_play_seconds not between 0 and p_slot_seconds
     or abs(extract(epoch from now() - v_start)) > 21600 then
    raise exception 'LIVE_INVALID_SLOT' using errcode = 'P0001';
  end if;
  v_slot := jsonb_build_object(
    'dayIndex', p_day_index, 'kind', p_kind, 'round', p_round, 'breakIndex', p_break_index
  );

  v_state := public._live_lock(p_tournament_id);
  if v_state.status = 'running'
     and v_state.day_index = p_day_index
     and v_state.slot_kind = p_kind
     and v_state.slot_round is not distinct from p_round
     and v_state.slot_break_index is not distinct from p_break_index
     and v_state.started_at > now() - interval '5 seconds' then
    return;
  end if;

  update public.live_state set
    status = 'running',
    day_index = p_day_index,
    slot_kind = p_kind,
    slot_round = p_round,
    slot_break_index = p_break_index,
    final_slots = '[]',
    started_at = now(),
    paused_at = null,
    paused_seconds = 0,
    play_seconds = p_play_seconds,
    slot_seconds = p_slot_seconds,
    launched = case when launched @> jsonb_build_array(v_slot) then launched else launched || v_slot end,
    updated_at = now()
  where tournament_id = p_tournament_id;

  insert into public.day_delays (tournament_id, day_index, seconds, from_start, updated_at)
  values (p_tournament_id, p_day_index, round(extract(epoch from now() - v_start))::int, v_start, now())
  on conflict (tournament_id, day_index) do update set
    seconds = excluded.seconds,
    from_start = excluded.from_start,
    updated_at = excluded.updated_at;
  insert into public.live_events (tournament_id, kind, day_index, slot)
  values (
    p_tournament_id, 'launch', p_day_index,
    jsonb_build_object('kind', p_kind, 'round', p_round, 'breakIndex', p_break_index, 'slotSeconds', p_slot_seconds)
  );
end;
$$;

-- live_launch_final : dernière définition (20261223001200_finals.sql), plus la ligne du journal.
create or replace function public.live_launch_final(p_tournament_id uuid, p_day_index int, p_slots jsonb) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_slots jsonb;
  v_relaunch jsonb;
  v_count int;
  v_valid int;
  v_minutes int;
  v_state public.live_state;
begin
  perform public._finals_guard(p_tournament_id, false);
  begin
    if jsonb_typeof(p_slots) is distinct from 'array'
       or jsonb_array_length(p_slots) not between 1 and 200
       or exists (
         select 1 from jsonb_array_elements(p_slots) e
         where jsonb_typeof(e.value) <> 'object'
            or jsonb_typeof(e.value -> 'matchId') is distinct from 'string'
            or jsonb_typeof(e.value -> 'idx') is distinct from 'number'
            or coalesce(jsonb_typeof(e.value -> 'relaunch'), 'boolean') <> 'boolean'
       )
       or not exists (
         select 1
         from public.schedules s
         cross join lateral jsonb_array_elements(s.published_snapshot -> 'days') d
         where s.tournament_id = p_tournament_id
           and jsonb_typeof(s.published_snapshot -> 'days') = 'array'
           and d.value ->> 'dayIndex' = p_day_index::text
       ) then
      raise exception 'LIVE_INVALID_SLOT' using errcode = 'P0001';
    end if;
    select jsonb_agg(jsonb_build_object('matchId', (e.value ->> 'matchId')::uuid, 'idx', (e.value ->> 'idx')::int)
        order by e.ord),
      jsonb_agg(coalesce((e.value ->> 'relaunch')::boolean, false) order by e.ord),
      count(*), count(distinct (e.value ->> 'matchId')::uuid)
      into v_slots, v_relaunch, v_count, v_valid
    from jsonb_array_elements(p_slots) with ordinality as e(value, ord);
  exception
    when sqlstate 'P0001' then
      raise;
    when data_exception then
      raise exception 'LIVE_INVALID_SLOT' using errcode = 'P0001';
  end;
  if v_valid <> v_count then
    raise exception 'LIVE_INVALID_SLOT' using errcode = 'P0001';
  end if;

  -- Rencontres verrouillées (ordre stable) avant de lire leurs périodes.
  perform 1 from public.final_matches fm
  where fm.tournament_id = p_tournament_id
    and fm.id in (select (e.value ->> 'matchId')::uuid from jsonb_array_elements(v_slots) e)
  order by fm.id
  for update;

  -- Créneau en cours (verrouillé par _live_lock) : périodes encore en jeu.
  select * into v_state from public.live_state ls where ls.tournament_id = p_tournament_id;

  select count(*), max(p.minutes) into v_valid, v_minutes
  from jsonb_array_elements(v_slots) with ordinality as e(value, ord)
  join public.final_matches fm on fm.id = (e.value ->> 'matchId')::uuid
  join public.final_periods p on p.match_id = fm.id and p.idx = (e.value ->> 'idx')::int
  where fm.tournament_id = p_tournament_id
    and fm.team_a is not null and fm.team_b is not null and not fm.done
    and p.entered_at is null
    and p.idx = (select min(q.idx) from public.final_periods q where q.match_id = fm.id and q.entered_at is null)
    and case when (v_relaunch ->> (e.ord - 1)::int)::boolean
      then p.launched_at is not null
        and not (
          coalesce(v_state.status, 'idle') in ('running', 'paused')
          and v_state.slot_kind = 'final'
          and v_state.final_slots @> jsonb_build_array(jsonb_build_object('matchId', fm.id, 'idx', p.idx))
          and extract(epoch from (
            case when v_state.status = 'paused' then coalesce(v_state.paused_at, now()) else now() end
            - v_state.started_at
          )) - v_state.paused_seconds < v_state.slot_seconds
        )
      else p.launched_at is null end;
  if v_valid <> v_count then
    raise exception 'LIVE_INVALID_SLOT' using errcode = 'P0001';
  end if;
  -- Une équipe ne joue qu'une rencontre à la fois (poule finale, rencontres de tours différents).
  if exists (
    select 1
    from jsonb_array_elements(v_slots) e
    join public.final_matches fm on fm.id = (e.value ->> 'matchId')::uuid
    cross join lateral (values (fm.team_a), (fm.team_b)) as t(team_id)
    group by t.team_id
    having count(*) > 1
  ) then
    raise exception 'LIVE_INVALID_SLOT' using errcode = 'P0001';
  end if;

  update public.final_periods p set launched_at = now()
  from jsonb_array_elements(v_slots) e
  where p.match_id = (e.value ->> 'matchId')::uuid and p.idx = (e.value ->> 'idx')::int;

  update public.live_state set
    status = 'running',
    day_index = p_day_index,
    slot_kind = 'final',
    slot_round = null,
    slot_break_index = null,
    final_slots = v_slots,
    started_at = now(),
    paused_at = null,
    paused_seconds = 0,
    play_seconds = v_minutes * 60,
    slot_seconds = v_minutes * 60,
    updated_at = now()
  where tournament_id = p_tournament_id;
  insert into public.live_events (tournament_id, kind, day_index, slot)
  values (
    p_tournament_id, 'launch', p_day_index,
    jsonb_build_object('kind', 'final', 'round', null, 'breakIndex', null, 'slotSeconds', v_minutes * 60)
  );
end;
$$;

-- live_pause : dernière définition (20261213001100_live.sql), plus la ligne du journal.
create or replace function public.live_pause(p_tournament_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_state public.live_state;
begin
  perform public._live_guard(p_tournament_id);
  v_state := public._live_lock(p_tournament_id);
  if v_state.status <> 'running' then
    raise exception 'LIVE_NOT_RUNNING' using errcode = 'P0001';
  end if;
  update public.live_state set status = 'paused', paused_at = now(), updated_at = now()
  where tournament_id = p_tournament_id;
  insert into public.live_events (tournament_id, kind, day_index)
  values (p_tournament_id, 'pause', v_state.day_index);
end;
$$;

-- live_resume : dernière définition (20261213001100_live.sql), plus la ligne du journal.
create or replace function public.live_resume(p_tournament_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_state public.live_state;
  v_seconds int;
  v_entry jsonb;
begin
  perform public._live_guard(p_tournament_id);
  v_state := public._live_lock(p_tournament_id);
  if v_state.status <> 'paused' then
    raise exception 'LIVE_NOT_PAUSED' using errcode = 'P0001';
  end if;
  v_seconds := greatest(0, round(extract(epoch from now() - v_state.paused_at)))::int;
  update public.live_state set
    status = 'running',
    paused_at = null,
    paused_seconds = paused_seconds + v_seconds,
    updated_at = now()
  where tournament_id = p_tournament_id;

  update public.day_delays set seconds = seconds + v_seconds, updated_at = now()
  where tournament_id = p_tournament_id and day_index = v_state.day_index;
  if not found then
    -- Retard effacé entre-temps : repart du début prévu du créneau en cours.
    v_entry := public._live_slot_entry(
      p_tournament_id, v_state.day_index, v_state.slot_kind, v_state.slot_round, v_state.slot_break_index
    );
    if v_entry is not null then
      insert into public.day_delays (tournament_id, day_index, seconds, from_start, updated_at)
      values (p_tournament_id, v_state.day_index, v_seconds, (v_entry ->> 'start')::timestamptz, now());
    end if;
  end if;
  insert into public.live_events (tournament_id, kind, day_index)
  values (p_tournament_id, 'resume', v_state.day_index);
end;
$$;

-- live_stop : dernière définition (20261213001100_live.sql), plus la ligne du journal.
create or replace function public.live_stop(p_tournament_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_state public.live_state;
begin
  perform public._live_guard(p_tournament_id);
  v_state := public._live_lock(p_tournament_id);
  if v_state.status = 'over' then
    return;
  end if;
  if v_state.status = 'idle' then
    raise exception 'LIVE_NOT_RUNNING' using errcode = 'P0001';
  end if;
  update public.live_state set status = 'over', updated_at = now()
  where tournament_id = p_tournament_id;
  insert into public.live_events (tournament_id, kind, day_index)
  values (p_tournament_id, 'stop', v_state.day_index);
end;
$$;

-- live_set_delay : dernière définition (20261213001100_live.sql), plus la ligne du journal.
create or replace function public.live_set_delay(
  p_tournament_id uuid,
  p_day_index int,
  p_seconds int,
  p_from_start timestamptz
) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public._live_guard(p_tournament_id);
  if p_seconds is null or p_seconds not between -21600 and 21600
     or p_from_start is null
     or not exists (
       select 1
       from public.schedules s
       cross join lateral jsonb_array_elements(s.published_snapshot -> 'timeline') e
       where s.tournament_id = p_tournament_id
         and e.value ->> 'dayIndex' = p_day_index::text
         and (e.value ->> 'start')::timestamptz = p_from_start
     ) then
    raise exception 'DELAY_INVALID' using errcode = 'P0001';
  end if;
  insert into public.day_delays (tournament_id, day_index, seconds, from_start, updated_at)
  values (p_tournament_id, p_day_index, p_seconds, p_from_start, now())
  on conflict (tournament_id, day_index) do update set
    seconds = excluded.seconds,
    from_start = excluded.from_start,
    updated_at = excluded.updated_at;
  insert into public.live_events (tournament_id, kind, day_index, delay_minutes)
  values (p_tournament_id, 'delay', p_day_index, round(p_seconds / 60.0)::int);
end;
$$;

-- ---------------------------------------------------------------------------
-- Statistiques d'organisation
-- ---------------------------------------------------------------------------

-- { events: [{ at, kind, dayIndex, slot, delayMinutes, status }] (ordre du journal),
--   corrections: { total, afterClose }, staffCount, resultsByWorkshop: [{ workshopId, label,
--   entered, planned }] (ordre des ateliers) }.
-- corrections : rencontres préliminaires (result_corrections) et de phase finale
-- (final_corrections) ; afterClose = celles postérieures au dernier passage en « finished » du
-- journal, null sans ce passage (tournoi terminé avant le journal, ou pas terminé).
-- staffCount : personnes distinctes ayant ouvert un accès staff du tournoi encore valable ou
-- expiré (un accès révoqué ne compte pas). resultsByWorkshop : rencontres préliminaires
-- planifiées et saisies (un résultat enregistré) par atelier.
create function public.tournament_organisation_stats(p_tournament_id uuid) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_closed_at timestamptz;
begin
  if auth.uid() is null or p_tournament_id is null or not public.can_manage_tournament(p_tournament_id)
     or not exists (select 1 from public.tournaments t where t.id = p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  select max(e.at) into v_closed_at
  from public.live_events e
  where e.tournament_id = p_tournament_id and e.kind = 'status' and e.status = 'finished';

  return jsonb_build_object(
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
          'at', e.at,
          'kind', e.kind,
          'dayIndex', e.day_index,
          'slot', e.slot,
          'delayMinutes', e.delay_minutes,
          'status', e.status
        ) order by e.at, e.id)
      from public.live_events e
      where e.tournament_id = p_tournament_id
    ), '[]'::jsonb),
    'corrections', (
      select jsonb_build_object(
          'total', count(*),
          'afterClose', case when v_closed_at is not null then count(*) filter (where c.at > v_closed_at) end
        )
      from (
        select rc.at
        from public.result_corrections rc
        join public.matches m on m.id = rc.match_id
        where m.tournament_id = p_tournament_id
        union all
        select fc.at
        from public.final_corrections fc
        join public.final_matches fm on fm.id = fc.match_id
        where fm.tournament_id = p_tournament_id
      ) c
    ),
    'staffCount', (
      select count(distinct g.user_id)
      from public.staff_tokens k
      join public.staff_grants g on g.token_id = k.id
      where k.tournament_id = p_tournament_id and k.revoked_at is null
    ),
    'resultsByWorkshop', coalesce((
      select jsonb_agg(jsonb_build_object(
          'workshopId', x.id, 'label', x.label, 'entered', x.entered, 'planned', x.planned
        ) order by x.sort_order, x.label, x.id)
      from (
        select w.id, w.label, w.sort_order,
          count(m.id) planned,
          count(m.id) filter (where exists (select 1 from public.match_results r where r.match_id = m.id)) entered
        from public.workshops w
        left join public.matches m on m.workshop_id = w.id
        where w.tournament_id = p_tournament_id
        group by w.id
      ) x
    ), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Droits d'exécution
-- ---------------------------------------------------------------------------

revoke all on function public._live_event_status() from public, anon, authenticated, service_role;
revoke all on function public.tournament_organisation_stats(uuid) from public, anon, authenticated, service_role;

grant execute on function public.tournament_organisation_stats(uuid) to authenticated;
