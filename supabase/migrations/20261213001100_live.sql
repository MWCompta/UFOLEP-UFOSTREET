-- Module 4b : déroulé en direct (chrono piloté par la table), retards par jour,
-- ateliers fermés, écran géant, signal temps réel.
-- Les migrations jusqu'à 20261210001000 sont en production : rien n'y est modifié,
-- les fonctions à changer (_match_start, _result_deadline, create_free_match) sont
-- redéfinies ici, avec la même signature (_match_start décalé du retard du jour : le
-- forfait de journée suit les heures réelles).
--
-- Retard : décalage en secondes par jour (day_delays), appliqué à la lecture. Règle
-- (identique à shiftInstant / shiftSnapshot, src/domain/live/shift.ts) : une entrée du
-- déroulé (début et fin) est décalée si son début PRÉVU est ≥ from_start du même jour ;
-- un instant isolé est décalé selon sa propre valeur. Le planning publié n'est jamais
-- modifié.
--
-- Pilotage (live_*, set_workshop_closed, set_screen) : table de marque (_can_score_table),
-- tournoi en cours et planning publié à jour (_results_open) ; set_screen aussi une fois
-- le tournoi terminé (podium).
--
-- Lecture publique : public_live (anon), sans motif de fermeture, auteur ni version.
-- Signal : _notify_live envoie un message Realtime broadcast sans contenu sur le canal
-- public « tournament:<id> » ; il n'échoue jamais (base sans Realtime, erreur d'envoi).

-- ---------------------------------------------------------------------------
-- Tables et colonnes
-- ---------------------------------------------------------------------------

-- État du déroulé, un par tournoi. Durées (secondes) figées au lancement.
-- launched : créneaux déjà lancés ([{ dayIndex, kind, round, breakIndex }], sans doublon).
create table public.live_state (
  tournament_id uuid primary key references public.tournaments on delete cascade,
  status text not null default 'idle' check (status in ('idle', 'running', 'paused', 'over')),
  day_index int,
  slot_kind text check (slot_kind in ('round', 'break')),
  slot_round int,
  slot_break_index int,
  started_at timestamptz,
  paused_at timestamptz,
  paused_seconds int not null default 0 check (paused_seconds >= 0),
  play_seconds int check (play_seconds >= 0),
  slot_seconds int check (slot_seconds > 0),
  launched jsonb not null default '[]' check (jsonb_typeof(launched) = 'array'),
  screen_mode text not null default 'rotation' check (screen_mode in ('rotation', 'announcement', 'podium')),
  announcement text check (char_length(announcement) <= 280),
  updated_at timestamptz not null default now(),
  -- En pause : instant de la pause connu (le chrono se fige dessus).
  constraint live_state_paused_check check (status <> 'paused' or paused_at is not null),
  constraint live_state_slot_check check (status = 'idle' or (day_index is not null and slot_kind is not null
    and started_at is not null and play_seconds is not null and slot_seconds is not null))
);

-- Retard d'un jour : seconds (positif ou négatif) à partir de from_start (début prévu
-- d'une entrée du déroulé de ce jour).
create table public.day_delays (
  tournament_id uuid not null references public.tournaments on delete cascade,
  day_index int not null,
  seconds int not null,
  from_start timestamptz not null,
  updated_at timestamptz not null default now(),
  primary key (tournament_id, day_index)
);

-- Atelier fermé : rencontres neutralisées au classement, saisie refusée. Motif interne.
alter table public.workshops add column closed_at timestamptz;
alter table public.workshops add column closed_reason text check (char_length(closed_reason) <= 500);

-- Droits colonne par colonne pour authenticated (RLS inchangée : écriture par le chargé) :
-- - lecture : tout sauf closed_reason (motif lisible seulement par les RPC et le rôle de
--   service ; les sessions anonymes du staff sont aussi « authenticated ») ;
-- - écriture : tout sauf closed_at / closed_reason (fermeture par set_workshop_closed
--   seulement : motif exigé, journal).
-- Une colonne ajoutée plus tard à workshops doit être ajoutée ici (tests/db/grants.test.ts).
revoke select, insert, update on public.workshops from authenticated;
grant select (
  id, tournament_id, activity_id, label, location_label, educators, rule, duration_minutes,
  sort_order, in_rotation, plan_x, plan_y, closed_at
) on public.workshops to authenticated;
grant insert (
  id, tournament_id, activity_id, label, location_label, educators, rule, duration_minutes,
  sort_order, in_rotation, plan_x, plan_y
) on public.workshops to authenticated;
grant update (
  id, tournament_id, activity_id, label, location_label, educators, rule, duration_minutes,
  sort_order, in_rotation, plan_x, plan_y
) on public.workshops to authenticated;

-- ---------------------------------------------------------------------------
-- Droits et RLS : lecture directe par le chargé uniquement, aucune écriture directe
-- ---------------------------------------------------------------------------

revoke all on public.live_state, public.day_delays from public, anon, authenticated, service_role;
grant select on public.live_state, public.day_delays to authenticated, service_role;

alter table public.live_state enable row level security;
alter table public.day_delays enable row level security;

create policy live_state_select on public.live_state
  for select to authenticated
  using ((select public.can_manage_tournament(tournament_id)));
create policy day_delays_select on public.day_delays
  for select to authenticated
  using ((select public.can_manage_tournament(tournament_id)));

-- ---------------------------------------------------------------------------
-- Retard : _shift et _result_deadline
-- ---------------------------------------------------------------------------

-- Instant décalé par le retard du jour s'il est ≥ from_start (shiftInstant).
create function public._shift(p_tournament_id uuid, p_day_index int, p_ts timestamptz) returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select p_ts + coalesce((
    select make_interval(secs => d.seconds)
    from public.day_delays d
    where d.tournament_id = p_tournament_id and d.day_index = p_day_index and p_ts >= d.from_start
  ), interval '0');
$$;

-- Redéfinie depuis 20261210001000 : même règle que editDeadline appliquée au planning
-- décalé (shiftSnapshot) :
-- - rotation, tour R du jour D : début (décalé) du plus petit tour R' > R du même jour ;
-- - sinon (dernier tour du jour, rupture) : fin du créneau + 15 min, la fin suivant le
--   décalage du début PRÉVU du créneau (entrée décalée en entier ou pas du tout).
create or replace function public._result_deadline(p_match_id uuid) returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_m public.matches;
  v_entry jsonb;
  v_next text;
  v_day int;
  v_start timestamptz;
begin
  select * into v_m from public.matches m where m.id = p_match_id;
  if not found then
    return null;
  end if;
  v_entry := public._match_timeline_entry(p_match_id);
  if v_entry is null then
    return null;
  end if;
  v_day := (v_entry ->> 'dayIndex')::int;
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
      return public._shift(v_m.tournament_id, v_day, v_next::timestamptz);
    end if;
  end if;
  v_start := (v_entry ->> 'start')::timestamptz;
  return (v_entry ->> 'end')::timestamptz
    + (public._shift(v_m.tournament_id, v_day, v_start) - v_start)
    + interval '15 minutes';
end;
$$;

-- Redéfinie depuis 20261210001000 : début décalé par le retard du jour (le début d'une
-- entrée est décalé selon lui-même) ; sert au forfait de journée (rencontres à venir).
create or replace function public._match_start(p_match_id uuid) returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select public._shift(m.tournament_id, (e.entry ->> 'dayIndex')::int, (e.entry ->> 'start')::timestamptz)
  from public.matches m
  cross join lateral (select public._match_timeline_entry(m.id) as entry) e
  where m.id = p_match_id;
$$;

-- ---------------------------------------------------------------------------
-- Signal temps réel
-- ---------------------------------------------------------------------------

-- Signal « changed » sans contenu (hors l'heure) sur le canal public du tournoi ; un
-- seul par transaction et par tournoi. Sans Realtime (base de test) ou en cas d'erreur
-- d'envoi : rien, l'écriture n'échoue jamais (les écrans relisent périodiquement).
create function public._notify_live(p_tournament_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_done text;
begin
  if p_tournament_id is null then
    return;
  end if;
  v_done := coalesce(current_setting('ufolep.live_notified', true), '');
  if strpos(v_done, p_tournament_id::text) > 0 then
    return;
  end if;
  begin
    if to_regprocedure('realtime.send(jsonb,text,text,boolean)') is not null then
      execute 'select realtime.send($1, $2, $3, $4)'
        using jsonb_build_object('at', now()), 'changed', 'tournament:' || p_tournament_id::text, false;
    end if;
    perform set_config('ufolep.live_notified', v_done || ',' || p_tournament_id::text, true);
  exception
    when others then
      null;
  end;
end;
$$;

-- Déclencheurs par instruction : tournois touchés lus dans la table de transition.
create function public._live_signal_by_match() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public._notify_live(x.tournament_id)
  from (
    select distinct m.tournament_id
    from changed_rows c
    join public.matches m on m.id = c.match_id
  ) x;
  return null;
end;
$$;

create function public._live_signal_by_tournament() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public._notify_live(x.tournament_id)
  from (select distinct c.tournament_id from changed_rows c) x;
  return null;
end;
$$;

-- Par ligne, filtré par WHEN (fermeture d'atelier, forfait d'équipe) : rare, et une
-- liste de colonnes ne verrait pas forfeit_at posé par le déclencheur BEFORE.
create function public._live_signal_row() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public._notify_live(new.tournament_id);
  return null;
end;
$$;

-- Une table de transition n'est permise que pour un seul évènement par déclencheur.
do $$
declare
  v_table text;
  v_fn text;
begin
  foreach v_table in array array[
    'match_results', 'match_result_teams', 'match_forfeits',
    'story_results', 'tie_draws', 'live_state', 'day_delays'
  ] loop
    v_fn := case when v_table in ('match_results', 'match_result_teams', 'match_forfeits')
      then 'public._live_signal_by_match()' else 'public._live_signal_by_tournament()' end;
    execute format(
      'create trigger %I after insert on public.%I referencing new table as changed_rows
         for each statement execute function %s',
      v_table || '_live_ins', v_table, v_fn);
    execute format(
      'create trigger %I after update on public.%I referencing new table as changed_rows
         for each statement execute function %s',
      v_table || '_live_upd', v_table, v_fn);
    execute format(
      'create trigger %I after delete on public.%I referencing old table as changed_rows
         for each statement execute function %s',
      v_table || '_live_del', v_table, v_fn);
  end loop;
end;
$$;

create trigger workshops_live
  after update on public.workshops
  for each row when (old.closed_at is distinct from new.closed_at)
  execute function public._live_signal_row();

create trigger teams_live
  after update on public.teams
  for each row when (old.forfeit_at is distinct from new.forfeit_at)
  execute function public._live_signal_row();

-- ---------------------------------------------------------------------------
-- Atelier fermé : saisie refusée
-- ---------------------------------------------------------------------------

create function public._workshop_closed_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1
    from public.matches m
    join public.workshops w on w.id = m.workshop_id
    where m.id = new.match_id and w.closed_at is not null
  ) then
    raise exception 'WORKSHOP_CLOSED' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger match_results_workshop_closed
  before insert or update on public.match_results
  for each row execute function public._workshop_closed_guard();

-- Redéfinie depuis 20261210001000 : refus sur un atelier fermé (WORKSHOP_CLOSED), le reste
-- à l'identique.
create or replace function public.create_free_match(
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
  if exists (select 1 from public.workshops w where w.id = p_workshop_id and w.closed_at is not null) then
    raise exception 'WORKSHOP_CLOSED' using errcode = 'P0001';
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
-- Pilotage du déroulé (table de marque)
-- ---------------------------------------------------------------------------

-- Droits, verrou du tournoi (FOR SHARE, comme la saisie) et saisie ouverte.
create function public._live_guard(p_tournament_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public._can_score_table(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  perform 1 from public.tournaments t where t.id = p_tournament_id for share;
  if not public._results_open(p_tournament_id) then
    raise exception 'RESULTS_CLOSED' using errcode = 'P0001';
  end if;
end;
$$;

-- Ligne d'état du tournoi, créée au besoin et verrouillée (pilotages successifs sérialisés).
create function public._live_lock(p_tournament_id uuid) returns public.live_state
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_state public.live_state;
begin
  insert into public.live_state (tournament_id) values (p_tournament_id) on conflict do nothing;
  select * into v_state from public.live_state where tournament_id = p_tournament_id for update;
  return v_state;
end;
$$;

-- Entrée du déroulé publié d'un créneau (null si absente).
create function public._live_slot_entry(
  p_tournament_id uuid,
  p_day_index int,
  p_kind text,
  p_round int,
  p_break_index int
) returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select e.value
  from public.schedules s
  cross join lateral jsonb_array_elements(s.published_snapshot -> 'timeline') e
  where s.tournament_id = p_tournament_id
    and jsonb_typeof(s.published_snapshot -> 'timeline') = 'array'
    and e.value ->> 'dayIndex' = p_day_index::text
    and (
      (p_kind = 'round' and p_round is not null and p_break_index is null
        and e.value ->> 'kind' = 'round' and e.value ->> 'round' = p_round::text)
      or (p_kind = 'break' and p_break_index is not null and p_round is null
        and e.value ->> 'kind' <> 'round' and e.value ->> 'breakIndex' = p_break_index::text)
    )
  limit 1;
$$;

-- Lance un créneau du déroulé publié : chrono à zéro maintenant, créneau ajouté aux
-- créneaux lancés, retard du jour := maintenant − début prévu du créneau (à partir de
-- ce début). Relancer le créneau en cours dans les 5 s (double clic) : rien ne change.
create function public.live_launch(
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
end;
$$;

create function public.live_pause(p_tournament_id uuid) returns void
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
end;
$$;

-- Reprise : la durée de la pause s'ajoute à la pause cumulée et au retard du jour.
create function public.live_resume(p_tournament_id uuid) returns void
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
end;
$$;

-- Arrêt : créneau terminé tout de suite ; sans effet s'il l'est déjà.
create function public.live_stop(p_tournament_id uuid) returns void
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
end;
$$;

-- Retard manuel du jour : |p_seconds| ≤ 6 h, à partir du début prévu d'une entrée du
-- déroulé publié de ce jour. Remplace le retard du jour.
create function public.live_set_delay(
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
end;
$$;

-- Fermeture (motif exigé : CLOSE_REASON_REQUIRED, ≤ 500 caractères) ou réouverture d'un atelier. Journal sans
-- motif, seulement au changement d'état ; refermer un atelier fermé change son motif.
create function public.set_workshop_closed(p_workshop_id uuid, p_closed boolean, p_reason text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_w public.workshops;
  v_reason text := nullif(btrim(p_reason), '');
begin
  select * into v_w from public.workshops w where w.id = p_workshop_id;
  if not found or p_closed is null then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  perform public._live_guard(v_w.tournament_id);
  select * into v_w from public.workshops w where w.id = p_workshop_id for update;

  if p_closed then
    if v_reason is null then
      raise exception 'CLOSE_REASON_REQUIRED' using errcode = 'P0001';
    end if;
    if char_length(v_reason) > 500 then
      raise exception 'INVALID_REASON' using errcode = 'P0001';
    end if;
    update public.workshops set closed_at = coalesce(closed_at, now()), closed_reason = v_reason
    where id = p_workshop_id;
    if v_w.closed_at is not null then
      return;
    end if;
  else
    if v_w.closed_at is null then
      return;
    end if;
    update public.workshops set closed_at = null, closed_reason = null where id = p_workshop_id;
  end if;

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    auth.uid(), case when p_closed then 'workshop.closed' else 'workshop.reopened' end,
    'workshop', p_workshop_id::text,
    jsonb_build_object('tournament_id', v_w.tournament_id, 'workshop_id', p_workshop_id)
  );
end;
$$;

-- Écran géant : défilement, annonce (texte exigé, ≤ 280 caractères) ou podium. Aussi
-- une fois le tournoi terminé.
create function public.set_screen(p_tournament_id uuid, p_mode text, p_announcement text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_text text := nullif(btrim(p_announcement), '');
begin
  if not public._can_score_table(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  perform 1 from public.tournaments t where t.id = p_tournament_id for share;
  if not exists (
    select 1
    from public.tournaments t
    join public.schedules s on s.tournament_id = t.id
    where t.id = p_tournament_id
      and t.status in ('in_progress', 'finished')
      and s.status = 'published'
      and s.published_snapshot is not null
  ) then
    raise exception 'RESULTS_CLOSED' using errcode = 'P0001';
  end if;
  if p_mode is null or p_mode not in ('rotation', 'announcement', 'podium')
     or (p_mode = 'announcement' and (v_text is null or char_length(v_text) > 280)) then
    raise exception 'SCREEN_INVALID' using errcode = 'P0001';
  end if;
  perform public._live_lock(p_tournament_id);
  update public.live_state set
    screen_mode = p_mode,
    announcement = case when p_mode = 'announcement' then v_text end,
    updated_at = now()
  where tournament_id = p_tournament_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Lecture publique
-- ---------------------------------------------------------------------------

-- { tournamentId, serverNow, state, launched, delays, closedWorkshopIds, screen } ;
-- null si tournoi brouillon ou planning non publié. Ni motif, ni auteur, ni version.
create function public.public_live(p_slug text) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_state public.live_state;
begin
  select t.id into v_id
  from public.tournaments t
  join public.schedules s on s.tournament_id = t.id
  where t.slug = p_slug and t.status <> 'draft' and s.published_snapshot is not null;
  if v_id is null then
    return null;
  end if;
  select * into v_state from public.live_state where tournament_id = v_id;
  return jsonb_build_object(
    'tournamentId', v_id,
    'serverNow', now(),
    'state', jsonb_build_object(
      'status', coalesce(v_state.status, 'idle'),
      'slot', case when v_state.slot_kind is not null then jsonb_build_object(
        'dayIndex', v_state.day_index,
        'kind', v_state.slot_kind,
        'round', v_state.slot_round,
        'breakIndex', v_state.slot_break_index
      ) end,
      'startedAt', v_state.started_at,
      'pausedAt', v_state.paused_at,
      'pausedSeconds', coalesce(v_state.paused_seconds, 0),
      'playSeconds', coalesce(v_state.play_seconds, 0),
      'slotSeconds', coalesce(v_state.slot_seconds, 0)
    ),
    'launched', coalesce(v_state.launched, '[]'::jsonb),
    'delays', coalesce((
      select jsonb_agg(jsonb_build_object(
          'dayIndex', d.day_index, 'seconds', d.seconds, 'fromStart', d.from_start
        ) order by d.day_index)
      from public.day_delays d where d.tournament_id = v_id
    ), '[]'::jsonb),
    'closedWorkshopIds', coalesce((
      select jsonb_agg(w.id order by w.id)
      from public.workshops w where w.tournament_id = v_id and w.closed_at is not null
    ), '[]'::jsonb),
    'screen', jsonb_build_object(
      'mode', coalesce(v_state.screen_mode, 'rotation'),
      'announcement', v_state.announcement
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Droits d'exécution
-- ---------------------------------------------------------------------------

revoke all on function public._shift(uuid, int, timestamptz) from public, anon, authenticated, service_role;
revoke all on function public._notify_live(uuid) from public, anon, authenticated, service_role;
revoke all on function public._live_signal_by_match() from public, anon, authenticated, service_role;
revoke all on function public._live_signal_by_tournament() from public, anon, authenticated, service_role;
revoke all on function public._live_signal_row() from public, anon, authenticated, service_role;
revoke all on function public._workshop_closed_guard() from public, anon, authenticated, service_role;
revoke all on function public._live_guard(uuid) from public, anon, authenticated, service_role;
revoke all on function public._live_lock(uuid) from public, anon, authenticated, service_role;
revoke all on function public._live_slot_entry(uuid, int, text, int, int) from public, anon, authenticated, service_role;
revoke all on function public.live_launch(uuid, int, text, int, int, int, int) from public, anon, authenticated, service_role;
revoke all on function public.live_pause(uuid) from public, anon, authenticated, service_role;
revoke all on function public.live_resume(uuid) from public, anon, authenticated, service_role;
revoke all on function public.live_stop(uuid) from public, anon, authenticated, service_role;
revoke all on function public.live_set_delay(uuid, int, int, timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.set_workshop_closed(uuid, boolean, text) from public, anon, authenticated, service_role;
revoke all on function public.set_screen(uuid, text, text) from public, anon, authenticated, service_role;
revoke all on function public.public_live(text) from public, anon, authenticated, service_role;

grant execute on function public.live_launch(uuid, int, text, int, int, int, int) to authenticated;
grant execute on function public.live_pause(uuid) to authenticated;
grant execute on function public.live_resume(uuid) to authenticated;
grant execute on function public.live_stop(uuid) to authenticated;
grant execute on function public.live_set_delay(uuid, int, int, timestamptz) to authenticated;
grant execute on function public.set_workshop_closed(uuid, boolean, text) to authenticated;
grant execute on function public.set_screen(uuid, text, text) to authenticated;
grant execute on function public.public_live(text) to anon, authenticated;
