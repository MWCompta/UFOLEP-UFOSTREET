-- Module 6c : archivage manuel, automatique, suspendu et en lot (spec
-- docs/superpowers/specs/2026-12-24-module-6c-archivage-saison-design.md, § 6.2). Les migrations
-- jusqu'à 20261227001900 sont en production : rien n'y est modifié.
--
-- Échéance : un tournoi « Terminé » est archivé automatiquement le lendemain de
-- greatest(fin prévue, date de clôture réelle) + 30 jours (date de clôture : date à Paris du dernier
-- passage à « finished » du journal du chrono, à défaut la fin prévue). Suspension : tournoi
-- qualifiant (settings.nationalQualifier absent = qualifiant) dont une catégorie a au moins une
-- équipe éligible à la qualification nationale (même condition que confirm_national_qualification)
-- sans qualification confirmée. L'archivage manuel (chargé, architecte) et en lot (architecte)
-- passent outre la suspension. Archiver révoque les accès staff encore valides.
--
-- Lecture seule : un tournoi archivé ne se modifie plus (ARCHIVED), pas plus que ses catégories,
-- ateliers, équipes, joueur·ses et planning. Résultats, tirages et qualifications étaient déjà
-- fermés (_results_open, set_tie_draw, _qualification_check).

-- ---------------------------------------------------------------------------
-- Lecture seule
-- ---------------------------------------------------------------------------

-- Les déclencheurs « *_lock_archived » passent après les gardes existantes (ordre alphabétique) :
-- leurs codes sont conservés (changement de statut d'un tournoi archivé : INVALID_STATUS_TRANSITION ;
-- statut, bonus, catégorie d'une équipe : TOURNAMENT_FINISHED) ; toute autre écriture : ARCHIVED.
create function public.tournaments_archived_guard() returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  -- Seule exception : created_by remis à null par la clé étrangère (suppression du profil de l'auteur).
  if old.status = 'archived'
     and not (
       old.created_by is not null and new.created_by is null
       and (to_jsonb(new) - 'created_by') = (to_jsonb(old) - 'created_by')
     ) then
    raise exception 'ARCHIVED' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.tournaments_archived_guard() from public, anon, authenticated, service_role;

create trigger tournaments_lock_archived
  before update on public.tournaments
  for each row execute function public.tournaments_archived_guard();

-- Tables rattachées au tournoi par tournament_id (ou, pour players, par l'équipe) : toute
-- écriture sur un tournoi archivé est refusée. security definer : lit le statut quelle que soit
-- la RLS de l'auteur.
create function public._archived_lock_row() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
  v_tournament_id uuid;
begin
  if tg_table_name = 'players' then
    select tm.tournament_id into v_tournament_id from public.teams tm where tm.id = (v_row ->> 'team_id')::uuid;
  else
    v_tournament_id := (v_row ->> 'tournament_id')::uuid;
  end if;
  if exists (select 1 from public.tournaments t where t.id = v_tournament_id and t.status = 'archived') then
    raise exception 'ARCHIVED' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
revoke all on function public._archived_lock_row() from public, anon, authenticated, service_role;

create trigger tournament_categories_lock_archived
  before insert or update or delete on public.tournament_categories
  for each row execute function public._archived_lock_row();
create trigger workshops_lock_archived
  before insert or update or delete on public.workshops
  for each row execute function public._archived_lock_row();
create trigger teams_lock_archived
  before insert or update on public.teams
  for each row execute function public._archived_lock_row();
create trigger players_lock_archived
  before insert or update or delete on public.players
  for each row execute function public._archived_lock_row();
create trigger schedules_lock_archived
  before insert or update or delete on public.schedules
  for each row execute function public._archived_lock_row();

-- create_staff_token : dernière définition (20261204000810_staff_full_role), même signature (droits
-- conservés), plus le refus d'un tournoi archivé.
create or replace function public.create_staff_token(
  p_tournament_id uuid,
  p_token_hash text,
  p_label text,
  p_role text,
  p_workshop_ids uuid[],
  p_expires_at timestamptz,
  p_token_id uuid default null,
  p_token_ciphertext text default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_t public.tournaments;
  v_label text := btrim(p_label);
  v_workshops uuid[] := coalesce(p_workshop_ids, '{}');
  v_expires timestamptz;
  v_max_expiry timestamptz;
  v_id uuid;
  v_constraint text;
begin
  if v_uid is null or not public.can_manage_tournament(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v_t from public.tournaments t where t.id = p_tournament_id;
  if not found then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_t.status = 'archived' then
    raise exception 'ARCHIVED' using errcode = 'P0001';
  end if;

  if p_role is null or p_role not in ('scorer', 'scorekeeper', 'reception', 'full') then
    raise exception 'INVALID_ROLE' using errcode = 'P0001';
  end if;
  if v_label is null or char_length(v_label) not between 1 and 80 then
    raise exception 'INVALID_LABEL' using errcode = 'P0001';
  end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'INVALID_TOKEN_HASH' using errcode = 'P0001';
  end if;
  if p_token_ciphertext is not null and (
    p_token_id is null
    or char_length(p_token_ciphertext) > 420
    or p_token_ciphertext !~ '^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22,}$'
  ) then
    raise exception 'INVALID_TOKEN_CIPHERTEXT' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from unnest(v_workshops) as w(id)
    where w.id is null or not exists (
      select 1 from public.workshops ws where ws.id = w.id and ws.tournament_id = p_tournament_id
    )
  ) then
    raise exception 'INVALID_WORKSHOP' using errcode = 'P0001';
  end if;
  -- Sans doublon, dans l'ordre donné.
  v_workshops := array(
    select w.id from unnest(v_workshops) with ordinality as w(id, ord)
    group by w.id order by min(w.ord)
  );

  -- Par défaut : fin du dernier jour (23:59:59, Europe/Paris). Au plus tard :
  -- fin du lendemain du dernier jour.
  v_expires := coalesce(p_expires_at, (v_t.ends_on + time '23:59:59') at time zone 'Europe/Paris');
  v_max_expiry := ((v_t.ends_on + 1) + time '23:59:59') at time zone 'Europe/Paris';
  if v_expires <= now() or v_expires > v_max_expiry then
    raise exception 'INVALID_EXPIRY' using errcode = 'P0001';
  end if;

  begin
    insert into public.staff_tokens (
      id, tournament_id, token_hash, label, staff_role, workshop_ids, expires_at, created_by,
      token_ciphertext
    ) values (
      coalesce(p_token_id, gen_random_uuid()), p_tournament_id, p_token_hash, v_label, p_role,
      v_workshops, v_expires, v_uid, p_token_ciphertext
    ) returning id into v_id;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'staff_tokens_pkey' then
      raise exception 'INVALID_TOKEN_ID' using errcode = 'P0001';
    end if;
    raise exception 'INVALID_TOKEN_HASH' using errcode = 'P0001';
  end;

  -- Journal : jamais l'empreinte ni le chiffré.
  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    v_uid,
    'staff_token.created',
    'staff_token',
    v_id::text,
    jsonb_build_object(
      'tournament_id', p_tournament_id,
      'label', v_label,
      'staff_role', p_role,
      'workshop_ids', to_jsonb(v_workshops),
      'expires_at', v_expires
    )
  );
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Échéance et suspension
-- ---------------------------------------------------------------------------

-- Lecture : chargé du tournoi ou architecte ; sans session (tâche planifiée, propriétaire) : libre,
-- les rôles de l'API anon / service_role n'ayant pas le droit d'exécution.
create function public.archive_due_on(p_tournament_id uuid) returns date
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and not public.can_manage_tournament(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (
    select greatest(
      t.ends_on,
      (
        select (max(e.at) at time zone 'Europe/Paris')::date
        from public.live_events e
        where e.tournament_id = t.id and e.kind = 'status' and e.status = 'finished'
      )
    ) + 30
    from public.tournaments t
    where t.id = p_tournament_id
  );
end;
$$;

create function public.archive_suspended(p_tournament_id uuid) returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and not public.can_manage_tournament(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return exists (
    select 1
    from public.tournaments t
    join public.tournament_categories c on c.tournament_id = t.id
    where t.id = p_tournament_id
      and (t.settings ->> 'nationalQualifier') is distinct from 'false'
      and exists (
        select 1 from public.teams tm
        where tm.tournament_id = t.id
          and tm.category_id = c.id
          and tm.status in ('confirmed', 'present', 'forfeit')
      )
      and not exists (select 1 from public.national_qualifications q where q.category_id = c.id)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Archivage
-- ---------------------------------------------------------------------------

-- Révocation des accès staff non révoqués à l'archivage, quel que soit le chemin (RPC ci-dessous ou
-- changement de statut direct, onglet Infos).
create function public._archived_revoke_staff() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.staff_tokens set revoked_at = now()
  where tournament_id = new.id and revoked_at is null;
  return null;
end;
$$;
revoke all on function public._archived_revoke_staff() from public, anon, authenticated, service_role;

create trigger tournaments_archived_revoke_staff
  after update of status on public.tournaments
  for each row when (new.status = 'archived' and old.status is distinct from 'archived')
  execute function public._archived_revoke_staff();

-- Interne : « Terminé » → « Archivé » (sinon INVALID_STATUS_TRANSITION). Le journal
-- (audit_tournament_change) trace l'auteur, null pour le système.
create function public._archive_tournament(p_tournament_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  select t.status into v_status from public.tournaments t where t.id = p_tournament_id for update;
  if v_status is distinct from 'finished' then
    raise exception 'INVALID_STATUS_TRANSITION' using errcode = 'P0001';
  end if;
  update public.tournaments set status = 'archived' where id = p_tournament_id;
end;
$$;

-- Chargé du tournoi ou architecte ; même si l'archivage automatique est suspendu.
create function public.archive_tournament(p_tournament_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or p_tournament_id is null or not public.can_manage_tournament(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  perform public._archive_tournament(p_tournament_id);
end;
$$;

-- Architecte : archive ceux de la liste qui sont « Terminé » ; renvoie le nombre archivé.
create function public.archive_tournaments(p_ids uuid[]) returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_count int := 0;
begin
  if auth.uid() is null or not public.is_architect() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  for v_id in
    select t.id from public.tournaments t
    where t.id = any (coalesce(p_ids, '{}')) and t.status = 'finished'
    order by t.id
    for update
  loop
    perform public._archive_tournament(v_id);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- Architecte : tournois « Terminé », échéance passée, archivage suspendu ; filtres null = tous.
create function public.archive_suspended_list(p_committee_id uuid, p_season_id uuid) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Europe/Paris')::date;
begin
  if auth.uid() is null or not public.is_architect() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'tournamentId', x.id, 'name', x.name, 'committee', x.committee,
        'endsOn', x.ends_on, 'dueOn', x.due_on
      )
      order by x.due_on, x.name, x.id
    )
    from (
      select t.id, t.name, c.name committee, t.ends_on, public.archive_due_on(t.id) due_on
      from public.tournaments t
      join public.committees c on c.id = t.committee_id
      where t.status = 'finished'
        and (p_committee_id is null or t.committee_id = p_committee_id)
        and (p_season_id is null or t.season_id = p_season_id)
        and public.archive_suspended(t.id)
    ) x
    where x.due_on < v_today
  ), '[]'::jsonb);
end;
$$;

-- Tâche nocturne (pg_cron) : archive les tournois « Terminé » dont l'échéance est passée et dont
-- l'archivage n'est pas suspendu. Aucun droit d'exécution hors du propriétaire.
create function public.auto_archive_tournaments() returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Europe/Paris')::date;
  v_id uuid;
  v_count int := 0;
begin
  for v_id in
    select t.id from public.tournaments t
    where t.status = 'finished'
      and public.archive_due_on(t.id) < v_today
      and not public.archive_suspended(t.id)
    order by t.id
  loop
    -- Un tournoi refusé (statut changé entre-temps…) n'empêche pas d'archiver les suivants.
    begin
      perform public._archive_tournament(v_id);
      v_count := v_count + 1;
    exception when others then
      raise warning 'auto_archive_tournaments %: %', v_id, sqlerrm;
    end;
  end loop;
  return v_count;
end;
$$;

revoke all on function public.archive_due_on(uuid) from public, anon, authenticated, service_role;
revoke all on function public.archive_suspended(uuid) from public, anon, authenticated, service_role;
revoke all on function public._archive_tournament(uuid) from public, anon, authenticated, service_role;
revoke all on function public.archive_tournament(uuid) from public, anon, authenticated, service_role;
revoke all on function public.archive_tournaments(uuid[]) from public, anon, authenticated, service_role;
revoke all on function public.archive_suspended_list(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.auto_archive_tournaments() from public, anon, authenticated, service_role;

grant execute on function public.archive_due_on(uuid) to authenticated;
grant execute on function public.archive_suspended(uuid) to authenticated;
grant execute on function public.archive_tournament(uuid) to authenticated;
grant execute on function public.archive_tournaments(uuid[]) to authenticated;
grant execute on function public.archive_suspended_list(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Planification : chaque nuit à 02:00 UTC (3 h ou 4 h à Paris). cron.schedule remplace une
-- tâche du même nom (une migration en échec, annulée en entier, peut être relancée ; une
-- migration appliquée ne se rejoue pas).
-- ---------------------------------------------------------------------------

create extension if not exists pg_cron;

select cron.schedule('auto-archive-tournaments', '0 2 * * *', 'select public.auto_archive_tournaments()');
