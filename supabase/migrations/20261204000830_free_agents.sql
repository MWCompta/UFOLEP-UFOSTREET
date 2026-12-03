-- Inscription individuelle : joueur·ses seul·es (sans équipe) d'un tournoi.
-- Données personnelles, lisibles et corrigeables uniquement par l'architecte et les
-- chargés du comité du tournoi (jamais anon). Aucun insert direct : l'inscription passe
-- par submit_free_agent (service_role, appelée par la server action publique).
-- Un·e joueur·se seul·e ne compte pas dans le plafond maxTeams.

create table public.free_agents (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments on delete cascade,
  category_id uuid not null references public.tournament_categories on delete restrict,
  last_name text not null,
  first_name text not null,
  birth_date date not null,
  gender text check (gender in ('F', 'M', 'X')),
  street_number text,
  street text not null,
  postal_code text not null check (postal_code ~ '^[0-9]{5}$'),
  city text not null,
  ban_id text,
  longitude double precision check (longitude between -180 and 180),
  latitude double precision check (latitude between -90 and 90),
  insee_code text check (insee_code ~ '^[0-9AB]{5}$'),
  in_qpv boolean,
  qpv_code text,
  in_frr boolean,
  parental_consent boolean not null,
  image_consent boolean not null,
  affiliation text not null default 'none' check (affiliation in ('licence', 'ufopass', 'none')),
  licence_number text,
  -- Contact : responsable légal si mineur·e, sinon la personne elle-même.
  contact_name text not null,
  contact_email text not null,
  contact_phone text,
  -- Attestation d'autorisation parentale (mineur·es), horodatée par la RPC.
  consent_attested_at timestamptz,
  status text not null default 'available' check (status in ('available', 'assigned', 'withdrawn')),
  team_id uuid references public.teams on delete set null,
  idempotency_key uuid not null unique,
  created_at timestamptz not null default now(),
  constraint free_agents_coordinates_pair check ((longitude is null) = (latitude is null)),
  -- Placé·e dans une équipe ⇔ statut « assigned ».
  constraint free_agents_assigned_team check ((status = 'assigned') = (team_id is not null))
);
create index free_agents_tournament_idx on public.free_agents (tournament_id, status);
create index free_agents_category_idx on public.free_agents (category_id);
create index free_agents_team_idx on public.free_agents (team_id);

-- Privilèges explicites : aucun droit anon, aucun insert direct pour les connecté·es.
-- Équipe, tournoi, adresse et résultat QPV/ZRR ne se modifient que par RPC ; le statut
-- seulement vers « available » / « withdrawn » (le placement passe par une RPC).
revoke all on public.free_agents from public, anon, authenticated;
grant select, delete on public.free_agents to authenticated;
grant update (
  category_id, last_name, first_name, birth_date, gender, affiliation, licence_number,
  parental_consent, image_consent, contact_name, contact_email, contact_phone, status
) on public.free_agents to authenticated;
grant select, insert, update, delete on public.free_agents to service_role;

alter table public.free_agents enable row level security;

create policy free_agents_select on public.free_agents
  for select to authenticated
  using ((select public.can_manage_tournament(tournament_id)));
create policy free_agents_update on public.free_agents
  for update to authenticated
  using ((select public.can_manage_tournament(tournament_id)))
  with check ((select public.can_manage_tournament(tournament_id)));
create policy free_agents_delete on public.free_agents
  for delete to authenticated
  using ((select public.can_manage_tournament(tournament_id)));

-- La catégorie corrigée par le chargé appartient au tournoi.
create function public.free_agents_category_guard() returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.tournament_categories c
    where c.id = new.category_id and c.tournament_id = new.tournament_id
  ) then
    raise exception 'CATEGORY_NOT_FOUND' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke execute on function public.free_agents_category_guard() from public, anon, authenticated;

create trigger free_agents_category_guard
  before insert or update of category_id, tournament_id on public.free_agents
  for each row execute function public.free_agents_category_guard();

-- Statut : un·e utilisateur·rice connecté·e ne peut jamais poser « assigned » ni changer
-- le statut d'une personne déjà placée (la retirer passe par la suppression de l'équipe,
-- qui la libère). Seuls « available » ↔ « withdrawn » sont permis. (Les RPC security
-- definer et le trigger de libération, dont le rôle courant est le propriétaire, placent
-- et libèrent librement.)
create function public.free_agents_status_guard() returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    if current_user in ('authenticated', 'anon') and (new.status = 'assigned' or old.status = 'assigned') then
      raise exception 'FORBIDDEN' using errcode = 'P0001';
    end if;
    if new.status <> 'assigned' then
      new.team_id := null;
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function public.free_agents_status_guard() from public, anon, authenticated;

create trigger free_agents_status_guard
  before update of status on public.free_agents
  for each row execute function public.free_agents_status_guard();

-- Équipe supprimée : les joueur·ses placé·es redeviennent disponibles.
create function public.free_agents_release_on_team_delete() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Suppression en cascade du tournoi : les inscriptions partent avec lui, rien à libérer.
  if exists (select 1 from public.tournaments t where t.id = old.tournament_id) then
    update public.free_agents set status = 'available', team_id = null where team_id = old.id;
  end if;
  return old;
end;
$$;
revoke execute on function public.free_agents_release_on_team_delete() from public, anon, authenticated, service_role;

create trigger free_agents_release_on_team_delete
  before delete on public.teams
  for each row execute function public.free_agents_release_on_team_delete();

-- ---------------------------------------------------------------------------
-- Inscription publique d'un·e joueur·se seul·e
-- ---------------------------------------------------------------------------

-- p_agent : category_id, joueur·se (mêmes champs que p_players de l'inscription d'équipe),
-- contact_name / contact_email / contact_phone, consent_attestation. Mêmes règles que
-- l'inscription d'équipe : fenêtre d'inscription, catégorie, consentements, droit à
-- l'image / affiliation / téléphone selon les réglages. Mineur·e (moins de 18 ans le
-- premier jour) : autorisation parentale et attestation obligatoires. Idempotente par
-- clé. Journal : identifiants et statut seulement.
create function public.submit_free_agent(
  p_tournament_slug text,
  p_idempotency_key uuid,
  p_agent jsonb
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_t public.tournaments;
  v_reg jsonb;
  v_existing public.free_agents;
  v_closes timestamptz;
  v_req_image boolean;
  v_req_affiliation boolean;
  v_req_phone boolean;
  v_adult_born_before date;
  v_category_id uuid;
  v_last text;
  v_first text;
  v_birth_text text;
  v_birth date;
  v_gender text;
  v_street_number text;
  v_street text;
  v_postal text;
  v_city text;
  v_ban text;
  v_affiliation text;
  v_licence text;
  v_lon double precision;
  v_lat double precision;
  v_insee text;
  v_contact_name text;
  v_contact_email text;
  v_contact_phone text;
  v_loc record;
  v_id uuid;
begin
  -- Verrou du tournoi (comme l'inscription d'équipe). Tournoi inconnu et brouillon
  -- renvoient le même code.
  select * into v_t from public.tournaments t where t.slug = p_tournament_slug for update;
  if not found or v_t.status = 'draft' then
    raise exception 'REGISTRATION_CLOSED' using errcode = 'P0001';
  end if;

  if p_idempotency_key is null then
    raise exception 'INVALID_PLAYER' using errcode = 'P0001';
  end if;
  select * into v_existing from public.free_agents a where a.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.tournament_id <> v_t.id then
      raise exception 'IDEMPOTENCY_CONFLICT' using errcode = 'P0001';
    end if;
    return jsonb_build_object(
      'free_agent_id', v_existing.id,
      'status', v_existing.status,
      'reference', upper(left(v_existing.id::text, 8))
    );
  end if;

  v_reg := case when jsonb_typeof(v_t.settings -> 'registration') = 'object'
                then v_t.settings -> 'registration' else '{}'::jsonb end;

  if v_t.status <> 'registration_open'
     or (v_reg -> 'online') is distinct from 'true'::jsonb then
    raise exception 'REGISTRATION_CLOSED' using errcode = 'P0001';
  end if;
  if jsonb_typeof(v_reg -> 'closesAt') = 'string' then
    begin
      v_closes := (v_reg ->> 'closesAt')::timestamptz;
    exception when others then
      raise exception 'REGISTRATION_CLOSED' using errcode = 'P0001';
    end;
    if v_closes <= now() then
      raise exception 'REGISTRATION_CLOSED' using errcode = 'P0001';
    end if;
  end if;

  v_req_image := coalesce(v_reg -> 'requireImageConsent' = 'true'::jsonb, false);
  v_req_affiliation := coalesce(v_reg -> 'requireAffiliation' = 'true'::jsonb, false);
  v_req_phone := coalesce(v_reg -> 'requireReferentPhone' = 'true'::jsonb, false);
  v_adult_born_before := (v_t.starts_on - interval '18 years')::date;

  if jsonb_typeof(p_agent) is distinct from 'object' then
    raise exception 'INVALID_PLAYER' using errcode = 'P0001';
  end if;

  begin
    v_category_id := public._json_text(p_agent, 'category_id', 36, 'CATEGORY_NOT_FOUND')::uuid;
  exception when invalid_text_representation then
    raise exception 'CATEGORY_NOT_FOUND' using errcode = 'P0001';
  end;
  if v_category_id is null or not exists (
    select 1 from public.tournament_categories c
    where c.id = v_category_id and c.tournament_id = v_t.id
  ) then
    raise exception 'CATEGORY_NOT_FOUND' using errcode = 'P0001';
  end if;

  v_last := public._json_text(p_agent, 'last_name', 100, 'INVALID_PLAYER');
  v_first := public._json_text(p_agent, 'first_name', 100, 'INVALID_PLAYER');
  v_birth_text := public._json_text(p_agent, 'birth_date', 10, 'INVALID_PLAYER');
  v_gender := public._json_text(p_agent, 'gender', 1, 'INVALID_PLAYER');
  v_street_number := public._json_text(p_agent, 'street_number', 20, 'INVALID_PLAYER');
  v_street := public._json_text(p_agent, 'street', 200, 'INVALID_PLAYER');
  v_postal := public._json_text(p_agent, 'postal_code', 5, 'INVALID_PLAYER');
  v_city := public._json_text(p_agent, 'city', 100, 'INVALID_PLAYER');
  v_ban := public._json_text(p_agent, 'ban_id', 100, 'INVALID_PLAYER');
  v_affiliation := coalesce(public._json_text(p_agent, 'affiliation', 10, 'INVALID_PLAYER'), 'none');
  v_licence := public._json_text(p_agent, 'licence_number', 50, 'INVALID_PLAYER');
  v_lon := public._json_coordinate(p_agent, 'longitude', 180);
  v_lat := public._json_coordinate(p_agent, 'latitude', 90);
  v_insee := upper(public._json_text(p_agent, 'insee_code', 5, 'INVALID_PLAYER'));
  if v_insee !~ '^[0-9AB]{5}$' then
    raise exception 'INVALID_PLAYER' using errcode = 'P0001';
  end if;
  if v_lon is null or v_lat is null then
    v_lon := null;
    v_lat := null;
  end if;
  v_contact_name := public._json_text(p_agent, 'contact_name', 100, 'INVALID_PLAYER');
  v_contact_email := lower(public._json_text(p_agent, 'contact_email', 254, 'INVALID_PLAYER'));
  v_contact_phone := public._json_text(p_agent, 'contact_phone', 30, 'INVALID_PLAYER');

  if v_last is null or v_first is null or v_street is null or v_city is null
     or v_postal is null or v_postal !~ '^[0-9]{5}$'
     or (v_gender is not null and v_gender not in ('F', 'M', 'X'))
     or v_affiliation not in ('licence', 'ufopass', 'none')
     or (v_affiliation = 'licence' and v_licence is null)
     or jsonb_typeof(p_agent -> 'parental_consent') is distinct from 'boolean'
     or jsonb_typeof(p_agent -> 'image_consent') is distinct from 'boolean'
     or v_birth_text is null or v_birth_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
     or v_contact_name is null
     or v_contact_email is null
     or v_contact_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
     or (v_contact_phone is null and v_req_phone)
     or (v_contact_phone is not null and v_contact_phone !~ '^\+?[0-9][0-9 .()-]{5,24}$') then
    raise exception 'INVALID_PLAYER' using errcode = 'P0001';
  end if;

  begin
    v_birth := v_birth_text::date;
  exception when others then
    raise exception 'INVALID_PLAYER' using errcode = 'P0001';
  end;
  if v_birth < date '1900-01-01' or v_birth > current_date then
    raise exception 'INVALID_PLAYER' using errcode = 'P0001';
  end if;

  if v_birth > v_adult_born_before then
    if (p_agent -> 'parental_consent') <> 'true'::jsonb then
      raise exception 'PARENTAL_CONSENT_REQUIRED' using errcode = 'P0001';
    end if;
    if (p_agent -> 'consent_attestation') is distinct from 'true'::jsonb then
      raise exception 'CONSENT_ATTESTATION_REQUIRED' using errcode = 'P0001';
    end if;
  end if;
  if v_req_image and (p_agent -> 'image_consent') <> 'true'::jsonb then
    raise exception 'IMAGE_CONSENT_REQUIRED' using errcode = 'P0001';
  end if;
  if v_req_affiliation and v_affiliation = 'none' then
    raise exception 'AFFILIATION_REQUIRED' using errcode = 'P0001';
  end if;

  select * into v_loc from public.locate_priority_areas(v_lon, v_lat, v_insee);

  insert into public.free_agents (
    tournament_id, category_id, last_name, first_name, birth_date, gender,
    street_number, street, postal_code, city, ban_id,
    longitude, latitude, insee_code, in_qpv, qpv_code, in_frr,
    parental_consent, image_consent, affiliation, licence_number,
    contact_name, contact_email, contact_phone, consent_attested_at, idempotency_key
  ) values (
    v_t.id, v_category_id, v_last, v_first, v_birth, v_gender,
    v_street_number, v_street, v_postal, v_city, v_ban,
    v_lon, v_lat, v_insee, v_loc.in_qpv, v_loc.qpv_code, v_loc.in_frr,
    (p_agent -> 'parental_consent') = 'true'::jsonb, (p_agent -> 'image_consent') = 'true'::jsonb,
    v_affiliation, v_licence,
    v_contact_name, v_contact_email, v_contact_phone,
    case when (p_agent -> 'consent_attestation') = 'true'::jsonb then now() end,
    p_idempotency_key
  ) returning id into v_id;

  -- Journal : identifiants et statut seulement.
  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    auth.uid(),
    'free_agent.registered',
    'free_agent',
    v_id::text,
    jsonb_build_object('tournament_id', v_t.id, 'category_id', v_category_id, 'status', 'available')
  );

  return jsonb_build_object(
    'free_agent_id', v_id,
    'status', 'available',
    'reference', upper(left(v_id::text, 8))
  );
end;
$$;

revoke all on function public.submit_free_agent(text, uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.submit_free_agent(text, uuid, jsonb) to service_role;
