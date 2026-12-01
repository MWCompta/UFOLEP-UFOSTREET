-- Demandes d'accès (chargé·e de tournoi), décision et gestion des rôles.
-- Aucune écriture directe : tout passe par les RPC security definer ci-dessous,
-- qui lèvent des codes d'erreur stables (message = code, errcode P0001) que
-- l'application traduit.

create type public.access_request_status as enum ('pending', 'approved', 'rejected');

create table public.access_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  committee_id uuid not null references public.committees,
  function_title text not null
    check (char_length(btrim(function_title)) between 1 and 120),
  message text check (char_length(message) <= 2000),
  status public.access_request_status not null default 'pending',
  decided_by uuid references public.profiles on delete set null,
  decided_at timestamptz,
  decision_note text check (char_length(decision_note) <= 2000),
  created_at timestamptz default now()
);

-- Une seule demande en attente par personne (tous comités confondus).
create unique index access_requests_one_pending_idx
  on public.access_requests (user_id) where status = 'pending';
create index access_requests_committee_idx on public.access_requests (committee_id);

-- ---------------------------------------------------------------------------
-- Privilèges et RLS
-- ---------------------------------------------------------------------------

revoke insert, update, delete, truncate, references, trigger
  on public.access_requests from anon, authenticated;

alter table public.access_requests enable row level security;

create policy access_requests_select on public.access_requests
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.can_manage_committee_access(committee_id)
  );

-- ---------------------------------------------------------------------------
-- RPC
-- ---------------------------------------------------------------------------

create function public.submit_access_request(
  p_committee_id uuid,
  p_function_title text,
  p_message text
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_title text := btrim(p_function_title);
  v_message text := nullif(btrim(p_message), '');
  v_id uuid;
begin
  -- Compte e-mail confirmé obligatoire : exclut les sessions anonymes (staff).
  if v_uid is null or not exists (
    select 1 from auth.users u
    where u.id = v_uid
      and u.email is not null
      and u.email_confirmed_at is not null
      and not coalesce(u.is_anonymous, false)
  ) then
    raise exception 'EMAIL_NOT_CONFIRMED' using errcode = 'P0001';
  end if;

  if v_title is null or char_length(v_title) not between 1 and 120 then
    raise exception 'INVALID_FUNCTION_TITLE' using errcode = 'P0001';
  end if;

  if char_length(v_message) > 2000 then
    raise exception 'TEXT_TOO_LONG' using errcode = 'P0001';
  end if;

  if not exists (
    select 1 from public.committees c
    where c.id = p_committee_id and c.is_active is not false
  ) then
    raise exception 'COMMITTEE_NOT_FOUND' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.role_assignments ra
    where ra.user_id = v_uid
      and ra.role = 'tournament_manager'
      and ra.committee_id = p_committee_id
  ) then
    raise exception 'ALREADY_GRANTED' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.access_requests ar
    where ar.user_id = v_uid and ar.status = 'pending'
  ) then
    raise exception 'REQUEST_ALREADY_PENDING' using errcode = 'P0001';
  end if;

  begin
    insert into public.access_requests (user_id, committee_id, function_title, message)
    values (v_uid, p_committee_id, v_title, v_message)
    returning id into v_id;
  exception when unique_violation then
    -- Soumission concurrente : l'index partiel tranche.
    raise exception 'REQUEST_ALREADY_PENDING' using errcode = 'P0001';
  end;

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    v_uid,
    'access_request.submitted',
    'access_request',
    v_id::text,
    jsonb_build_object('committee_id', p_committee_id, 'function_title', v_title)
  );

  return v_id;
end;
$$;

create function public.decide_access_request(
  p_request_id uuid,
  p_approve boolean,
  p_note text default null
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_committee_id uuid;
  v_note text := nullif(btrim(p_note), '');
  v_req public.access_requests;
begin
  if p_approve is null then
    raise exception 'INVALID_DECISION' using errcode = 'P0001';
  end if;

  if char_length(v_note) > 2000 then
    raise exception 'TEXT_TOO_LONG' using errcode = 'P0001';
  end if;

  -- Droits vérifiés avant tout verrou (committee_id n'est jamais modifié).
  -- Demande inconnue et absence de droits renvoient le même code.
  select ar.committee_id into v_committee_id
  from public.access_requests ar where ar.id = p_request_id;
  if v_uid is null or v_committee_id is null
     or not public.can_manage_committee_access(v_committee_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  select * into v_req from public.access_requests ar
  where ar.id = p_request_id
  for update;

  if not found then
    -- Supprimée entre-temps (suppression du compte demandeur).
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  -- Personne ne décide de sa propre demande, architecte compris.
  if v_req.user_id = v_uid then
    raise exception 'CANNOT_DECIDE_OWN_REQUEST' using errcode = 'P0001';
  end if;

  if v_req.status <> 'pending' then
    raise exception 'REQUEST_ALREADY_DECIDED' using errcode = 'P0001';
  end if;

  if p_approve and not exists (
    select 1 from public.committees c
    where c.id = v_req.committee_id and c.is_active is not false
  ) then
    raise exception 'COMMITTEE_NOT_FOUND' using errcode = 'P0001';
  end if;

  if p_approve then
    insert into public.role_assignments (user_id, role, committee_id, granted_by)
    values (v_req.user_id, 'tournament_manager', v_req.committee_id, v_uid)
    on conflict do nothing;
  end if;

  update public.access_requests
  set status = case when p_approve then 'approved' else 'rejected' end::public.access_request_status,
      decided_by = v_uid,
      decided_at = now(),
      decision_note = v_note
  where id = p_request_id;

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    v_uid,
    case when p_approve then 'access_request.approved' else 'access_request.rejected' end,
    'access_request',
    p_request_id::text,
    jsonb_build_object(
      'user_id', v_req.user_id,
      'committee_id', v_req.committee_id,
      'note', v_note
    )
  );
end;
$$;

-- Droit d'attribuer / retirer un rôle donné sur un périmètre donné.
-- architect, committee_manager : architecte seulement.
-- tournament_manager : architecte ou gestionnaire des accès du comité.
-- staff : jamais ici (module 2).
create function public.can_manage_role(p_role public.app_role, p_committee_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case p_role
    when 'architect' then public.is_architect()
    when 'committee_manager' then public.is_architect()
    when 'tournament_manager' then
      p_committee_id is not null and public.can_manage_committee_access(p_committee_id)
    else false
  end;
$$;

create function public.grant_role(
  p_user_id uuid,
  p_role public.app_role,
  p_committee_id uuid default null,
  p_tournament_id uuid default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  if p_role = 'staff' then
    raise exception 'USE_TOURNAMENT_STAFF_FLOW' using errcode = 'P0001';
  end if;

  if p_role is null
     or p_tournament_id is not null
     or (p_role = 'architect' and p_committee_id is not null)
     or (p_role in ('committee_manager', 'tournament_manager') and p_committee_id is null) then
    raise exception 'INVALID_SCOPE' using errcode = 'P0001';
  end if;

  if v_uid is null or not public.can_manage_role(p_role, p_committee_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  -- Hors architecte, personne ne modifie ses propres rôles.
  if p_user_id = v_uid and not public.is_architect() then
    raise exception 'CANNOT_MODIFY_OWN_ROLES' using errcode = 'P0001';
  end if;

  -- Cible : compte e-mail confirmé (mêmes règles que submit_access_request) ;
  -- jamais de rôle de gestion pour une session anonyme.
  if not exists (
    select 1 from auth.users u
    join public.profiles p on p.id = u.id
    where u.id = p_user_id
      and u.email is not null
      and u.email_confirmed_at is not null
      and not coalesce(u.is_anonymous, false)
  ) then
    raise exception 'INVALID_TARGET' using errcode = 'P0001';
  end if;

  if p_committee_id is not null and not exists (
    select 1 from public.committees c
    where c.id = p_committee_id and c.is_active is not false
  ) then
    raise exception 'COMMITTEE_NOT_FOUND' using errcode = 'P0001';
  end if;

  insert into public.role_assignments (user_id, role, committee_id, granted_by)
  values (p_user_id, p_role, p_committee_id, v_uid)
  on conflict do nothing
  returning id into v_id;

  if v_id is null then
    -- Déjà attribué : idempotent, rien à journaliser.
    select ra.id into v_id from public.role_assignments ra
    where ra.user_id = p_user_id
      and ra.role = p_role
      and ra.committee_id is not distinct from p_committee_id
      and ra.tournament_id is null;
    return v_id;
  end if;

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    v_uid,
    'role.granted',
    'role_assignment',
    v_id::text,
    jsonb_build_object('user_id', p_user_id, 'role', p_role, 'committee_id', p_committee_id)
  );

  return v_id;
end;
$$;

create function public.revoke_role(p_assignment_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_ra public.role_assignments;
begin
  select * into v_ra from public.role_assignments ra where ra.id = p_assignment_id;

  -- Attribution inconnue et absence de droits renvoient le même code
  -- (aucun indice sur l'existence ni le type de l'attribution).
  if v_uid is null or not found
     or not (
       case when v_ra.role = 'staff' then public.is_architect()
            else public.can_manage_role(v_ra.role, v_ra.committee_id) end
     ) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  if v_ra.role = 'staff' then
    raise exception 'USE_TOURNAMENT_STAFF_FLOW' using errcode = 'P0001';
  end if;

  -- Hors architecte, personne ne modifie ses propres rôles.
  if v_ra.user_id = v_uid and not public.is_architect() then
    raise exception 'CANNOT_MODIFY_OWN_ROLES' using errcode = 'P0001';
  end if;

  if v_ra.role = 'architect' then
    -- Verrouille toutes les lignes architect : deux retraits concurrents sont
    -- sérialisés, le second recompte après la validation du premier.
    perform 1 from public.role_assignments ra
    where ra.role = 'architect'
    for update;
    if (select count(*) from public.role_assignments ra where ra.role = 'architect') <= 1 then
      raise exception 'LAST_ARCHITECT' using errcode = 'P0001';
    end if;
  end if;

  delete from public.role_assignments ra where ra.id = p_assignment_id;
  if not found then
    -- Retirée entre-temps par une autre transaction.
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    v_uid,
    'role.revoked',
    'role_assignment',
    p_assignment_id::text,
    jsonb_build_object(
      'user_id', v_ra.user_id,
      'role', v_ra.role,
      'committee_id', v_ra.committee_id
    )
  );
end;
$$;

revoke all on function public.can_manage_role(public.app_role, uuid) from public, anon, authenticated, service_role;
revoke all on function public.submit_access_request(uuid, text, text) from public, anon, authenticated, service_role;
revoke all on function public.decide_access_request(uuid, boolean, text) from public, anon, authenticated, service_role;
revoke all on function public.grant_role(uuid, public.app_role, uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.revoke_role(uuid) from public, anon, authenticated, service_role;
grant execute on function public.submit_access_request(uuid, text, text) to authenticated;
grant execute on function public.decide_access_request(uuid, boolean, text) to authenticated;
grant execute on function public.grant_role(uuid, public.app_role, uuid, uuid) to authenticated;
grant execute on function public.revoke_role(uuid) to authenticated;
