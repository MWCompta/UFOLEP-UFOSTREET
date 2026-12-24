-- Module 6a : clôture du tournoi (spec docs/superpowers/specs/2026-12-23-module-6a-cloture-design.md,
-- § 5.0, 5.3, 5.4).
-- Les migrations jusqu'à 20261225001500 sont en production : rien n'y est modifié, la
-- fonction à changer (_results_open) est redéfinie ici avec la même signature (droits conservés).
--
-- Gel : un tournoi « Terminé » (finished) ou « Archivé » (archived) ne change plus de
-- classement. 11 Story, cartes coachs et saisie des rencontres sont déjà fermés par
-- _results_open (tournoi en cours seulement) ; le déclencheur ci-dessous ferme les équipes
-- (statut, bonus, catégorie, suppression). Restent permis : tirages d'égalité (set_tie_draw,
-- module 4a) et coordonnées des joueur·ses.
--
-- Correction avec motif (§ 5.4) : seules les fonctions correct_closed_* rouvrent la saisie,
-- pour le chargé du tournoi ou l'architecte, sur un tournoi « Terminé », motif obligatoire.
-- Elles posent le réglage local à la transaction ufostreet.closed_correction = <id du tournoi> le temps
-- d'appeler la fonction de saisie habituelle (mêmes contrôles et verrous qu'en cours de
-- tournoi, CATEGORY_QUALIFIED compris), puis le remettent à 'off'. Le réglage n'est jamais
-- réglable par un client : chaque appel RPC (PostgREST) est sa propre transaction et
-- set_config n'est pas exposé ; une erreur annule la transaction (ou le sous-bloc) et le
-- réglage avec.
--
-- Qualification nationale (§ 5.3) : une équipe par catégorie, confirmée (proposée) ou
-- désignée avec motif ; lisible par le chargé seulement, nom d'équipe public via
-- public_national_qualifications une fois le tournoi terminé.

-- ---------------------------------------------------------------------------
-- Gel des équipes
-- ---------------------------------------------------------------------------

-- teams (WHEN du déclencheur) : statut, bonus, changement de catégorie, suppression.
-- Même modèle que _finals_lock_team_row (20261223001200).
create function public._closed_lock_team() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.tournaments t
    where t.id = old.tournament_id and t.status in ('finished', 'archived')
  ) then
    raise exception 'TOURNAMENT_FINISHED' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create trigger teams_closed_lock
  before update on public.teams
  for each row when (
    old.bonus_points is distinct from new.bonus_points
    or old.status is distinct from new.status
    or old.category_id is distinct from new.category_id
  )
  execute function public._closed_lock_team();
create trigger teams_closed_lock_delete
  before delete on public.teams
  for each row execute function public._closed_lock_team();

-- ---------------------------------------------------------------------------
-- Saisie ouverte : redéfinie depuis 20261210001000
-- ---------------------------------------------------------------------------

-- Saisie ouverte : tournoi en cours et planning publié à jour ; ou tournoi terminé pendant
-- une correction avec motif de ce tournoi (réglage posé par correct_closed_* à l'identifiant du
-- tournoi corrigé, local à la transaction).
create or replace function public._results_open(p_tournament_id uuid) returns boolean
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
      and (
        t.status = 'in_progress'
        or (
          t.status = 'finished'
          and coalesce(current_setting('ufostreet.closed_correction', true), '') = t.id::text
        )
      )
      and s.status = 'published'
      and s.published_snapshot is not null
  );
$$;

-- ---------------------------------------------------------------------------
-- Correction avec motif après la clôture
-- ---------------------------------------------------------------------------

-- Contrôles communs : chargé ou architecte (FORBIDDEN), tournoi « Terminé »
-- (CORRECTION_NOT_FINISHED, tournoi pris FOR SHARE : sérialisé avec l'archivage), motif
-- non vide (CORRECTION_REASON_REQUIRED).
create function public._closed_correction_check(p_tournament_id uuid, p_reason text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  if auth.uid() is null or p_tournament_id is null or not public.can_manage_tournament(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select t.status into v_status from public.tournaments t where t.id = p_tournament_id for share;
  if v_status is distinct from 'finished' then
    raise exception 'CORRECTION_NOT_FINISHED' using errcode = 'P0001';
  end if;
  if nullif(btrim(p_reason), '') is null then
    raise exception 'CORRECTION_REASON_REQUIRED' using errcode = 'P0001';
  end if;
end;
$$;

-- Rencontre préliminaire : save_match_result avec le motif. Cartes coachs (et issue du duel
-- des coachs) identiques à celles enregistrées, sinon CORRECTION_CARDS_LOCKED. Une première
-- saisie (aucun résultat enregistré) est aussi tracée dans result_corrections (avant null).
create function public.correct_closed_match_result(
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
  v_tournament_id uuid;
  v_had_result boolean;
  v_version int;
begin
  select m.tournament_id into v_tournament_id from public.matches m where m.id = p_match_id;
  perform public._closed_correction_check(v_tournament_id, p_reason);

  if jsonb_typeof(p_teams) = 'array' and exists (
    select 1
    from jsonb_array_elements(p_teams) e
    left join public.match_result_teams r
      on r.match_id = p_match_id and r.team_id::text = e.value ->> 'teamId'
    where jsonb_typeof(e.value) = 'object'
      and (
        r.card is distinct from e.value ->> 'card'
        or r.coach_duel_won::text is distinct from e.value ->> 'coachDuelWon'
      )
  ) then
    raise exception 'CORRECTION_CARDS_LOCKED' using errcode = 'P0001';
  end if;

  v_had_result := exists (select 1 from public.match_results r where r.match_id = p_match_id);
  perform set_config('ufostreet.closed_correction', v_tournament_id::text, true);
  v_version := public.save_match_result(p_match_id, p_expected_version, p_teams, p_reason);
  perform set_config('ufostreet.closed_correction', 'off', true);

  if not v_had_result then
    insert into public.result_corrections (match_id, author, before, after, reason)
    values (p_match_id, auth.uid(), null, public._stored_result(p_match_id), btrim(p_reason));
  end if;
  return v_version;
end;
$$;

-- Période de phase finale : final_save_period avec le motif ; une rencontre terminée doit le rester
-- (CORRECTION_FINAL_UNDECIDED sinon).
create function public.correct_closed_final_period(
  p_match_id uuid,
  p_idx int,
  p_score_a int,
  p_score_b int,
  p_winner_side text,
  p_reason text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tournament_id uuid;
  v_was_done boolean;
begin
  select fm.tournament_id into v_tournament_id from public.final_matches fm where fm.id = p_match_id;
  perform public._closed_correction_check(v_tournament_id, p_reason);
  -- État avant la correction. Lu sans verrou : final_save_period verrouille la rencontre après le
  -- déroulé (_live_lock) ; la prendre ici inverserait l'ordre des verrous. Une rencontre terminée ne
  -- redevient jamais « à terminer » hors de cette fonction après la fin du tournoi.
  select fm.done into v_was_done from public.final_matches fm where fm.id = p_match_id;
  perform set_config('ufostreet.closed_correction', v_tournament_id::text, true);
  perform public.final_save_period(p_match_id, p_idx, p_score_a, p_score_b, p_winner_side, p_reason);
  perform set_config('ufostreet.closed_correction', 'off', true);
  -- Plus de vainqueur (égalité que la règle ne tranche plus) : la rencontre ne pourrait plus être
  -- terminée après la fin du tournoi (final_finish n'est pas ouverte) ; correction annulée.
  if v_was_done and not (select fm.done from public.final_matches fm where fm.id = p_match_id) then
    raise exception 'CORRECTION_FINAL_UNDECIDED' using errcode = 'P0001';
  end if;
end;
$$;

-- Forfait en phase finale : final_forfeit avec le motif.
create function public.correct_closed_final_forfeit(
  p_match_id uuid,
  p_team_id uuid,
  p_reason text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tournament_id uuid;
begin
  select fm.tournament_id into v_tournament_id from public.final_matches fm where fm.id = p_match_id;
  perform public._closed_correction_check(v_tournament_id, p_reason);
  perform set_config('ufostreet.closed_correction', v_tournament_id::text, true);
  perform public.final_forfeit(p_match_id, p_team_id, p_reason);
  perform set_config('ufostreet.closed_correction', 'off', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- Qualification nationale
-- ---------------------------------------------------------------------------

-- Une ligne par catégorie : équipe qualifiée, proposée par l'outil (designated false) ou
-- désignée par le chargé (designated true, motif exigé par la RPC).
create table public.national_qualifications (
  tournament_id uuid not null references public.tournaments on delete cascade,
  category_id uuid primary key references public.tournament_categories on delete cascade,
  team_id uuid not null references public.teams on delete cascade,
  designated boolean not null,
  reason text check (char_length(reason) <= 500),
  decided_by uuid references auth.users on delete set null,
  decided_at timestamptz default now()
);
create index national_qualifications_tournament_idx on public.national_qualifications (tournament_id);

revoke all on public.national_qualifications from public, anon, authenticated, service_role;
grant select on public.national_qualifications to authenticated, service_role;
alter table public.national_qualifications enable row level security;
create policy national_qualifications_select on public.national_qualifications
  for select to authenticated
  using ((select public.can_manage_tournament(tournament_id)));

-- Contrôles communs : chargé ou architecte (FORBIDDEN), tournoi « Terminé » non archivé
-- (QUALIFICATION_CLOSED, tournoi pris FOR SHARE : sérialisé avec l'archivage).
create function public._qualification_check(p_tournament_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  if auth.uid() is null or p_tournament_id is null or not public.can_manage_tournament(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select t.status into v_status from public.tournaments t where t.id = p_tournament_id for share;
  if v_status is distinct from 'finished' then
    raise exception 'QUALIFICATION_CLOSED' using errcode = 'P0001';
  end if;
end;
$$;

-- Confirme (ou remplace) la qualifiée de la catégorie : équipe du tournoi et de la catégorie
-- ayant pris part au tournoi (QUALIFICATION_INVALID_TEAM) ; équipe désignée : motif exigé
-- (QUALIFICATION_REASON_REQUIRED).
create function public.confirm_national_qualification(
  p_tournament_id uuid,
  p_category_id uuid,
  p_team_id uuid,
  p_designated boolean,
  p_reason text default null
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_reason text := nullif(btrim(p_reason), '');
begin
  perform public._qualification_check(p_tournament_id);
  if not exists (
    select 1 from public.teams tm
    where tm.id = p_team_id
      and tm.tournament_id = p_tournament_id
      and tm.category_id = p_category_id
      and tm.status in ('confirmed', 'present', 'forfeit')
  ) then
    raise exception 'QUALIFICATION_INVALID_TEAM' using errcode = 'P0001';
  end if;
  if p_designated is null then
    raise exception 'INVALID_FORM' using errcode = 'P0001';
  end if;
  if p_designated and v_reason is null then
    raise exception 'QUALIFICATION_REASON_REQUIRED' using errcode = 'P0001';
  end if;
  if char_length(v_reason) > 500 then
    raise exception 'INVALID_REASON' using errcode = 'P0001';
  end if;

  insert into public.national_qualifications as q
    (tournament_id, category_id, team_id, designated, reason, decided_by, decided_at)
  values (p_tournament_id, p_category_id, p_team_id, p_designated, v_reason, v_uid, now())
  on conflict (category_id) do update set
    team_id = excluded.team_id,
    designated = excluded.designated,
    reason = excluded.reason,
    decided_by = excluded.decided_by,
    decided_at = excluded.decided_at;

  -- Journal : identifiants seulement (ni motif, ni nom d'équipe).
  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    v_uid, 'national_qualification_confirmed', 'tournament_category', p_category_id::text,
    jsonb_build_object(
      'tournament_id', p_tournament_id, 'category_id', p_category_id, 'team_id', p_team_id,
      'designated', p_designated
    )
  );
end;
$$;

-- Annule la qualifiée de la catégorie (aucune ligne : sans effet, pas de journal).
create function public.cancel_national_qualification(
  p_tournament_id uuid,
  p_category_id uuid
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_team_id uuid;
begin
  perform public._qualification_check(p_tournament_id);
  delete from public.national_qualifications q
  where q.tournament_id = p_tournament_id and q.category_id = p_category_id
  returning q.team_id into v_team_id;
  if v_team_id is null then
    return;
  end if;
  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    auth.uid(), 'national_qualification_cancelled', 'tournament_category', p_category_id::text,
    jsonb_build_object('tournament_id', p_tournament_id, 'category_id', p_category_id, 'team_id', v_team_id)
  );
end;
$$;

-- Lecture publique : [{ categoryId, teamId, teamName }] (ordre des catégories), vide si le
-- tournoi n'est ni terminé ni archivé (ou introuvable).
create function public.public_national_qualifications(p_slug text) returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select jsonb_agg(jsonb_build_object(
        'categoryId', q.category_id, 'teamId', q.team_id, 'teamName', tm.name
      ) order by c.sort_order, c.label, c.id)
    from public.tournaments t
    join public.national_qualifications q on q.tournament_id = t.id
    join public.tournament_categories c on c.id = q.category_id
    join public.teams tm on tm.id = q.team_id
    where t.slug = p_slug and t.status in ('finished', 'archived')
  ), '[]'::jsonb);
$$;

-- ---------------------------------------------------------------------------
-- Droits d'exécution (_results_open redéfinie garde les siens)
-- ---------------------------------------------------------------------------

revoke all on function public._closed_lock_team() from public, anon, authenticated, service_role;
revoke all on function public._closed_correction_check(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public._qualification_check(uuid) from public, anon, authenticated, service_role;
revoke all on function public.correct_closed_match_result(uuid, int, jsonb, text)
  from public, anon, authenticated, service_role;
revoke all on function public.correct_closed_final_period(uuid, int, int, int, text, text)
  from public, anon, authenticated, service_role;
revoke all on function public.correct_closed_final_forfeit(uuid, uuid, text)
  from public, anon, authenticated, service_role;
revoke all on function public.confirm_national_qualification(uuid, uuid, uuid, boolean, text)
  from public, anon, authenticated, service_role;
revoke all on function public.cancel_national_qualification(uuid, uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.public_national_qualifications(text) from public, anon, authenticated, service_role;

grant execute on function public.correct_closed_match_result(uuid, int, jsonb, text) to authenticated;
grant execute on function public.correct_closed_final_period(uuid, int, int, int, text, text) to authenticated;
grant execute on function public.correct_closed_final_forfeit(uuid, uuid, text) to authenticated;
grant execute on function public.confirm_national_qualification(uuid, uuid, uuid, boolean, text) to authenticated;
grant execute on function public.cancel_national_qualification(uuid, uuid) to authenticated;
grant execute on function public.public_national_qualifications(text) to anon, authenticated;
