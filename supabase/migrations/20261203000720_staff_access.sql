-- Accès staff sans compte (jeton → session anonyme Supabase) et accueil sur place.
-- Seule l'empreinte SHA-256 (hex) du jeton est stockée, identique à hashStaffToken
-- (src/domain/staff/token.ts). Le staff n'a jamais accès direct aux tables teams /
-- players (can_manage_tournament l'exclut) : il agit par RPC security definer et
-- ne relit aucune donnée personnelle. Les droits staff sont réévalués à chaque
-- appel (révocation et expiration immédiates). La restriction par ateliers
-- (workshop_ids) est stockée ici et appliquée au module 4 ; l'accueil l'ignore.
-- pgcrypto : schéma extensions (Supabase ; créé par le stub en test). Déclarée ici
-- pour que l'absence de l'extension fasse échouer la migration et non le premier
-- échange de jeton (plpgsql ne vérifie extensions.digest qu'à l'exécution).

create extension if not exists pgcrypto with schema extensions;

create table public.staff_tokens (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments on delete cascade,
  token_hash text unique not null,
  label text not null,
  staff_role text not null check (staff_role in ('scorer', 'scorekeeper', 'reception')),
  workshop_ids uuid[] not null default '{}',
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_by uuid references public.profiles on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index staff_tokens_tournament_idx on public.staff_tokens (tournament_id);

create table public.staff_grants (
  id uuid primary key default gen_random_uuid(),
  token_id uuid not null references public.staff_tokens on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 40),
  created_at timestamptz not null default now(),
  unique (token_id, user_id)
);
create index staff_grants_user_idx on public.staff_grants (user_id);

-- ---------------------------------------------------------------------------
-- Privilèges de table : lecture seule pour authenticated (filtrée par la RLS),
-- aucune écriture directe (create / redeem / revoke par RPC), rien pour anon.
-- ---------------------------------------------------------------------------

revoke all on public.staff_tokens, public.staff_grants from anon, authenticated;
grant select on public.staff_tokens, public.staff_grants to authenticated;
grant select, insert, update, delete on public.staff_tokens, public.staff_grants to service_role;

alter table public.staff_tokens enable row level security;
alter table public.staff_grants enable row level security;

-- Jetons (et leur empreinte) : chargés du tournoi uniquement.
create policy staff_tokens_select on public.staff_tokens
  for select to authenticated
  using ((select public.can_manage_tournament(tournament_id)));

-- Accès ouverts : le chargé du tournoi, et la personne concernée.
create policy staff_grants_select on public.staff_grants
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.staff_tokens k
      where k.id = token_id and (select public.can_manage_tournament(k.tournament_id))
    )
  );

-- ---------------------------------------------------------------------------
-- Fonctions d'accès
-- ---------------------------------------------------------------------------

-- Vrai si la session courante a ouvert un accès staff actif (non révoqué, non
-- expiré) de ce tournoi, pour l'un de ces rôles. Évalué à chaque appel.
create function public.is_tournament_staff(p_tournament_id uuid, p_roles text[]) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.staff_grants g
    join public.staff_tokens k on k.id = g.token_id
    where g.user_id = auth.uid()
      and k.tournament_id = p_tournament_id
      and k.staff_role = any (p_roles)
      and k.revoked_at is null
      and k.expires_at > now()
  );
$$;

-- Prénom du staff (accès actif le plus récent de ce tournoi) ; null pour un chargé.
create function public._staff_display_name(p_tournament_id uuid) returns text
language sql
stable
security definer
set search_path = ''
as $$
  select g.display_name
  from public.staff_grants g
  join public.staff_tokens k on k.id = g.token_id
  where g.user_id = auth.uid()
    and k.tournament_id = p_tournament_id
    and k.revoked_at is null
    and k.expires_at > now()
  order by g.created_at desc
  limit 1;
$$;

-- Accueil : chargé du tournoi ou staff « reception » actif.
create function public._can_receive(p_tournament_id uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
    and p_tournament_id is not null
    and (
      public.can_manage_tournament(p_tournament_id)
      or public.is_tournament_staff(p_tournament_id, array['reception'])
    );
$$;

-- ---------------------------------------------------------------------------
-- Changement de statut d'équipe : logique unique (verrous, numéro, journal),
-- partagée par set_team_status, check_in_team et mark_forfeit. L'appelant
-- vérifie les droits et la validité du statut. p_allowed_from : statuts de
-- départ admis (null = tous) sinon INVALID_STATUS_TRANSITION. Même statut :
-- sans effet. p_details : complément du journal (ex. prénom du staff).
-- ---------------------------------------------------------------------------

create function public._apply_team_status(
  p_team_id uuid,
  p_status text,
  p_allowed_from text[],
  p_details jsonb
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tournament_id uuid;
  v_team public.teams;
  v_number int;
begin
  select tm.tournament_id into v_tournament_id from public.teams tm where tm.id = p_team_id;
  -- Verrou du tournoi puis de l'équipe (même ordre que les inscriptions).
  perform 1 from public.tournaments t where t.id = v_tournament_id for update;
  select * into v_team from public.teams tm where tm.id = p_team_id for update;
  if not found then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  if v_team.status = p_status then
    return;
  end if;
  if p_allowed_from is not null and not (v_team.status = any (p_allowed_from)) then
    raise exception 'INVALID_STATUS_TRANSITION' using errcode = 'P0001';
  end if;

  v_number := v_team.number;
  if v_number is null and p_status in ('confirmed', 'present') then
    v_number := public._next_team_number(v_team.tournament_id);
  end if;

  update public.teams set status = p_status, number = v_number where id = p_team_id;

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    auth.uid(),
    'team.status_changed',
    'team',
    p_team_id::text,
    jsonb_build_object(
      'tournament_id', v_team.tournament_id,
      'name', v_team.name,
      'from', v_team.status,
      'to', p_status,
      'number', v_number
    ) || coalesce(p_details, '{}'::jsonb)
  );
end;
$$;

-- set_team_status (chargé) : même comportement, logique désormais partagée.
create or replace function public.set_team_status(
  p_team_id uuid,
  p_status text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tournament_id uuid;
begin
  -- Équipe inconnue et absence de droits renvoient le même code.
  select tm.tournament_id into v_tournament_id from public.teams tm where tm.id = p_team_id;
  if auth.uid() is null or v_tournament_id is null
     or not public.can_manage_tournament(v_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  if p_status is null
     or p_status not in ('pending', 'confirmed', 'waitlisted', 'rejected', 'present', 'forfeit') then
    raise exception 'INVALID_STATUS' using errcode = 'P0001';
  end if;

  perform public._apply_team_status(p_team_id, p_status, null, '{}'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- Jetons : création, révocation (chargé)
-- ---------------------------------------------------------------------------

create function public.create_staff_token(
  p_tournament_id uuid,
  p_token_hash text,
  p_label text,
  p_role text,
  p_workshop_ids uuid[],
  p_expires_at timestamptz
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
begin
  if v_uid is null or not public.can_manage_tournament(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v_t from public.tournaments t where t.id = p_tournament_id;
  if not found then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  if p_role is null or p_role not in ('scorer', 'scorekeeper', 'reception') then
    raise exception 'INVALID_ROLE' using errcode = 'P0001';
  end if;
  if v_label is null or char_length(v_label) not between 1 and 80 then
    raise exception 'INVALID_LABEL' using errcode = 'P0001';
  end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'INVALID_TOKEN_HASH' using errcode = 'P0001';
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
      tournament_id, token_hash, label, staff_role, workshop_ids, expires_at, created_by
    ) values (
      p_tournament_id, p_token_hash, v_label, p_role, v_workshops, v_expires, v_uid
    ) returning id into v_id;
  exception when unique_violation then
    raise exception 'INVALID_TOKEN_HASH' using errcode = 'P0001';
  end;

  -- Journal : jamais l'empreinte.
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

create function public.revoke_staff_token(p_token_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_tok public.staff_tokens;
begin
  -- Jeton inconnu et absence de droits renvoient le même code.
  select * into v_tok from public.staff_tokens k where k.id = p_token_id;
  if v_uid is null or not found or not public.can_manage_tournament(v_tok.tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  update public.staff_tokens set revoked_at = now()
  where id = p_token_id and revoked_at is null;
  if not found then
    return; -- déjà révoqué
  end if;

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    v_uid,
    'staff_token.revoked',
    'staff_token',
    p_token_id::text,
    jsonb_build_object(
      'tournament_id', v_tok.tournament_id,
      'label', v_tok.label,
      'staff_role', v_tok.staff_role
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Échange d'un jeton par une session anonyme
-- ---------------------------------------------------------------------------

create function public.redeem_staff_token(p_token text, p_display_name text) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := btrim(p_display_name);
  v_hash text;
  v_tok record;
  v_changed int;
begin
  if v_uid is null or coalesce(auth.jwt() ->> 'is_anonymous', '') <> 'true' then
    raise exception 'ANONYMOUS_SESSION_REQUIRED' using errcode = 'P0001';
  end if;
  if v_name is null or char_length(v_name) not between 1 and 40 or v_name ~ '[[:cntrl:]]' then
    raise exception 'INVALID_DISPLAY_NAME' using errcode = 'P0001';
  end if;
  -- Jeton inconnu, révoqué ou expiré : même code (aucun indice).
  if p_token is null or char_length(p_token) not between 1 and 200 then
    raise exception 'INVALID_TOKEN' using errcode = 'P0001';
  end if;
  v_hash := encode(extensions.digest(convert_to(p_token, 'UTF8'), 'sha256'), 'hex');

  select k.id, k.tournament_id, k.staff_role, k.workshop_ids, t.name as tournament_name
  into v_tok
  from public.staff_tokens k
  join public.tournaments t on t.id = k.tournament_id
  where k.token_hash = v_hash
    and k.revoked_at is null
    and k.expires_at > now();
  if not found then
    raise exception 'INVALID_TOKEN' using errcode = 'P0001';
  end if;

  insert into public.staff_grants (token_id, user_id, display_name)
  values (v_tok.id, v_uid, v_name)
  on conflict (token_id, user_id) do update set display_name = excluded.display_name
    where public.staff_grants.display_name is distinct from excluded.display_name;
  get diagnostics v_changed = row_count;

  -- Journal (accès créé ou prénom modifié) : prénom seulement, jamais le jeton
  -- ni son empreinte.
  if v_changed > 0 then
    insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    v_uid,
    'staff_token.redeemed',
    'staff_token',
    v_tok.id::text,
    jsonb_build_object('tournament_id', v_tok.tournament_id, 'display_name', v_name)
    );
  end if;

  return jsonb_build_object(
    'tournament_id', v_tok.tournament_id,
    'tournament_name', v_tok.tournament_name,
    'staff_role', v_tok.staff_role,
    'workshop_ids', to_jsonb(v_tok.workshop_ids)
  );
end;
$$;

-- Accès staff actifs de la session courante (tableau), ou null.
create function public.staff_context() returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_agg(
    jsonb_build_object(
      'tournament_id', t.id,
      'tournament_name', t.name,
      'tournament_slug', t.slug,
      'staff_role', k.staff_role,
      'workshop_ids', to_jsonb(k.workshop_ids),
      'display_name', g.display_name,
      'expires_at', k.expires_at
    )
    order by k.expires_at, k.id
  )
  from public.staff_grants g
  join public.staff_tokens k on k.id = g.token_id
  join public.tournaments t on t.id = k.tournament_id
  where g.user_id = auth.uid()
    and k.revoked_at is null
    and k.expires_at > now();
$$;

-- ---------------------------------------------------------------------------
-- Accueil (chargé ou staff « reception »)
-- ---------------------------------------------------------------------------

-- Inscription sur place : validations de _register_team (communes avec
-- l'inscription en ligne) ; ni fenêtre en ligne (ouvert, fermé ou en cours) ni
-- plafond maxTeams (propre aux inscriptions en ligne). Statut direct « present »,
-- numéro attribué. Journal : prénom du staff s'il s'agit d'un staff.
create function public.add_onsite_team(
  p_tournament_id uuid,
  p_idempotency_key uuid,
  p_team jsonb,
  p_players jsonb
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_t public.tournaments;
  v_existing jsonb;
  v_result jsonb;
  v_staff_name text;
begin
  if not public._can_receive(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  select * into v_t from public.tournaments t where t.id = p_tournament_id for update;
  if not found then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  if p_idempotency_key is null then
    raise exception 'INVALID_TEAM' using errcode = 'P0001';
  end if;
  v_existing := public._registration_result(v_t.id, p_idempotency_key);
  if v_existing is not null then
    return v_existing;
  end if;

  if v_t.status not in ('registration_open', 'registration_closed', 'in_progress') then
    raise exception 'REGISTRATION_CLOSED' using errcode = 'P0001';
  end if;

  v_result := public._register_team(v_t.id, p_idempotency_key, p_team, p_players, 'onsite', 'present');

  -- Nouvelle équipe (le rejeu est renvoyé plus haut) : prénom du staff au journal.
  v_staff_name := public._staff_display_name(v_t.id);
  if v_staff_name is not null then
    update public.audit_log a
    set details = a.details || jsonb_build_object('staff_name', v_staff_name)
    where a.action = 'team.registered' and a.entity_id = v_result ->> 'team_id';
  end if;
  return v_result;
end;
$$;

-- Pointage : en attente / confirmée → présente.
create function public.check_in_team(p_team_id uuid) returns void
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
    p_team_id, 'present', array['pending', 'confirmed'],
    jsonb_strip_nulls(jsonb_build_object('staff_name', public._staff_display_name(v_tournament_id)))
  );
end;
$$;

-- Forfait : toute équipe non refusée.
create function public.mark_forfeit(p_team_id uuid) returns void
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
end;
$$;

-- Liste d'accueil : aucune donnée personnelle (ni joueur·se ni référent).
create function public.staff_team_list(p_tournament_id uuid)
returns table (id uuid, number int, name text, category_label text, status text, player_count int)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public._can_receive(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return query
    select
      tm.id,
      tm.number,
      tm.name,
      c.label,
      tm.status,
      (select count(*)::int from public.players p where p.team_id = tm.id)
    from public.teams tm
    join public.tournament_categories c on c.id = tm.category_id
    where tm.tournament_id = p_tournament_id
    order by tm.number nulls last, lower(tm.name), tm.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Droits d'exécution
-- ---------------------------------------------------------------------------

revoke all on function public.is_tournament_staff(uuid, text[]) from public, anon, authenticated, service_role;
revoke all on function public._staff_display_name(uuid) from public, anon, authenticated, service_role;
revoke all on function public._can_receive(uuid) from public, anon, authenticated, service_role;
revoke all on function public._apply_team_status(uuid, text, text[], jsonb) from public, anon, authenticated, service_role;
revoke all on function public.create_staff_token(uuid, text, text, text, uuid[], timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.revoke_staff_token(uuid) from public, anon, authenticated, service_role;
revoke all on function public.redeem_staff_token(text, text) from public, anon, authenticated, service_role;
revoke all on function public.staff_context() from public, anon, authenticated, service_role;
revoke all on function public.add_onsite_team(uuid, uuid, jsonb, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.check_in_team(uuid) from public, anon, authenticated, service_role;
revoke all on function public.mark_forfeit(uuid) from public, anon, authenticated, service_role;
revoke all on function public.staff_team_list(uuid) from public, anon, authenticated, service_role;

grant execute on function public.is_tournament_staff(uuid, text[]) to authenticated, service_role;
grant execute on function public.create_staff_token(uuid, text, text, text, uuid[], timestamptz) to authenticated;
grant execute on function public.revoke_staff_token(uuid) to authenticated;
grant execute on function public.redeem_staff_token(text, text) to authenticated;
grant execute on function public.staff_context() to authenticated;
grant execute on function public.add_onsite_team(uuid, uuid, jsonb, jsonb) to authenticated;
grant execute on function public.check_in_team(uuid) to authenticated;
grant execute on function public.mark_forfeit(uuid) to authenticated;
grant execute on function public.staff_team_list(uuid) to authenticated;
