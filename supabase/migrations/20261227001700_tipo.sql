-- Titre fédéral TIPO (spec module 6b § 6.1, § 6.7) : nouvelle affiliation « tipo », sans numéro.
-- Valable pour une étape départementale ; la qualification nationale avertit seulement (navigateur).
-- TIPO satisfait le réglage « affiliation obligatoire ». Le numéro n'est enregistré que pour une
-- licence ou un UFOPASS (effacé pour TIPO et « Aucune »).

alter table public.players drop constraint players_affiliation_check;
alter table public.players add constraint players_affiliation_check
  check (affiliation in ('licence', 'ufopass', 'tipo', 'none'));

alter table public.free_agents drop constraint free_agents_affiliation_check;
alter table public.free_agents add constraint free_agents_affiliation_check
  check (affiliation in ('licence', 'ufopass', 'tipo', 'none'));

-- Corps de 20261204000820 ; seuls changent l'affiliation acceptée ('tipo' ajouté) et le numéro,
-- effacé hors licence / UFOPASS.
create or replace function public._register_team(
  p_tournament_id uuid,
  p_idempotency_key uuid,
  p_team jsonb,
  p_players jsonb,
  p_via text,
  p_status text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_t public.tournaments;
  v_reg jsonb;
  v_existing jsonb;
  v_min int;
  v_max int;
  v_req_image boolean;
  v_req_affiliation boolean;
  v_req_phone boolean;
  v_adult_born_before date;
  v_category_id uuid;
  v_name text;
  v_organization text;
  v_ref_name text;
  v_ref_email text;
  v_ref_phone text;
  v_number int;
  v_team_id uuid;
  v_count int;
  v_p jsonb;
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
  v_loc record;
  v_constraint text;
  v_rows jsonb := '[]'::jsonb;
begin
  if p_via is null or p_via not in ('online', 'onsite', 'import')
     or p_status is null or p_status not in ('pending', 'waitlisted', 'confirmed', 'present') then
    raise exception 'INVALID_REGISTRATION_MODE' using errcode = 'P0001';
  end if;

  select * into v_t from public.tournaments t where t.id = p_tournament_id for update;
  if not found then
    raise exception 'REGISTRATION_CLOSED' using errcode = 'P0001';
  end if;

  if p_idempotency_key is null then
    raise exception 'INVALID_TEAM' using errcode = 'P0001';
  end if;
  v_existing := public._registration_result(p_tournament_id, p_idempotency_key);
  if v_existing is not null then
    return v_existing;
  end if;

  v_reg := case when jsonb_typeof(v_t.settings -> 'registration') = 'object'
                then v_t.settings -> 'registration' else '{}'::jsonb end;
  v_min := greatest(coalesce(public._setting_int(v_reg, 'minPlayers'), 1), 1);
  v_max := least(coalesce(public._setting_int(v_reg, 'maxPlayers'), 30), 30);
  v_req_image := coalesce(v_reg -> 'requireImageConsent' = 'true'::jsonb, false);
  v_req_affiliation := coalesce(v_reg -> 'requireAffiliation' = 'true'::jsonb, false);
  v_req_phone := coalesce(v_reg -> 'requireReferentPhone' = 'true'::jsonb, false);
  -- Mineur·e : moins de 18 ans le premier jour du tournoi.
  v_adult_born_before := (v_t.starts_on - interval '18 years')::date;

  -- Équipe
  if jsonb_typeof(p_team) is distinct from 'object' then
    raise exception 'INVALID_TEAM' using errcode = 'P0001';
  end if;

  begin
    v_category_id := public._json_text(p_team, 'category_id', 36, 'CATEGORY_NOT_FOUND')::uuid;
  exception when invalid_text_representation then
    raise exception 'CATEGORY_NOT_FOUND' using errcode = 'P0001';
  end;
  if v_category_id is null or not exists (
    select 1 from public.tournament_categories c
    where c.id = v_category_id and c.tournament_id = p_tournament_id
  ) then
    raise exception 'CATEGORY_NOT_FOUND' using errcode = 'P0001';
  end if;

  v_name := public._json_text(p_team, 'name', 60, 'INVALID_TEAM');
  v_organization := coalesce(public._json_text(p_team, 'organization', 120, 'INVALID_TEAM'), '');
  v_ref_name := public._json_text(p_team, 'referent_name', 100, 'INVALID_TEAM');
  v_ref_email := lower(public._json_text(p_team, 'referent_email', 254, 'INVALID_TEAM'));
  v_ref_phone := public._json_text(p_team, 'referent_phone', 30, 'INVALID_TEAM');

  if v_name is null or char_length(v_name) < 2
     or v_ref_name is null
     or v_ref_email is null
     or v_ref_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
     or (v_ref_phone is null and v_req_phone)
     or (v_ref_phone is not null and v_ref_phone !~ '^\+?[0-9][0-9 .()-]{5,24}$') then
    raise exception 'INVALID_TEAM' using errcode = 'P0001';
  end if;

  -- Attestation globale d'autorisation parentale (cochée en ligne par le référent,
  -- sur place par le staff ou le chargé) : obligatoire, horodatée à l'enregistrement.
  if (p_team -> 'consent_attestation') is distinct from 'true'::jsonb then
    raise exception 'CONSENT_ATTESTATION_REQUIRED' using errcode = 'P0001';
  end if;

  -- Joueur·ses
  if jsonb_typeof(p_players) is distinct from 'array' then
    raise exception 'INVALID_PLAYER' using errcode = 'P0001';
  end if;
  v_count := jsonb_array_length(p_players);
  if v_count < v_min or v_count > v_max then
    raise exception 'PLAYER_COUNT' using errcode = 'P0001';
  end if;

  -- Validation complète avant toute écriture ; v_rows reçoit les valeurs
  -- normalisées, exactement celles qui seront enregistrées (une seule extraction).
  for v_p in select value from jsonb_array_elements(p_players) loop
    if jsonb_typeof(v_p) <> 'object' then
      raise exception 'INVALID_PLAYER' using errcode = 'P0001';
    end if;
    v_last := public._json_text(v_p, 'last_name', 100, 'INVALID_PLAYER');
    v_first := public._json_text(v_p, 'first_name', 100, 'INVALID_PLAYER');
    v_birth_text := public._json_text(v_p, 'birth_date', 10, 'INVALID_PLAYER');
    v_gender := public._json_text(v_p, 'gender', 1, 'INVALID_PLAYER');
    v_street_number := public._json_text(v_p, 'street_number', 20, 'INVALID_PLAYER');
    v_street := public._json_text(v_p, 'street', 200, 'INVALID_PLAYER');
    v_postal := public._json_text(v_p, 'postal_code', 5, 'INVALID_PLAYER');
    v_city := public._json_text(v_p, 'city', 100, 'INVALID_PLAYER');
    v_ban := public._json_text(v_p, 'ban_id', 100, 'INVALID_PLAYER');
    v_affiliation := coalesce(public._json_text(v_p, 'affiliation', 10, 'INVALID_PLAYER'), 'none');
    v_licence := public._json_text(v_p, 'licence_number', 50, 'INVALID_PLAYER');
    -- Numéro : licence ou UFOPASS seulement (TIPO et « Aucune » n'en ont pas).
    if v_affiliation not in ('licence', 'ufopass') then
      v_licence := null;
    end if;
    v_lon := public._json_coordinate(v_p, 'longitude', 180);
    v_lat := public._json_coordinate(v_p, 'latitude', 90);
    v_insee := upper(public._json_text(v_p, 'insee_code', 5, 'INVALID_PLAYER'));
    if v_insee !~ '^[0-9AB]{5}$' then
      raise exception 'INVALID_PLAYER' using errcode = 'P0001';
    end if;
    -- Coordonnées : les deux ou aucune (adresse non géolocalisée).
    if v_lon is null or v_lat is null then
      v_lon := null;
      v_lat := null;
    end if;

    if v_last is null or v_first is null or v_street is null or v_city is null
       or v_postal is null or v_postal !~ '^[0-9]{5}$'
       or (v_gender is not null and v_gender not in ('F', 'M', 'X'))
       or v_affiliation not in ('licence', 'ufopass', 'tipo', 'none')
       or (v_affiliation = 'licence' and v_licence is null)
       or jsonb_typeof(v_p -> 'parental_consent') is distinct from 'boolean'
       or jsonb_typeof(v_p -> 'image_consent') is distinct from 'boolean'
       or v_birth_text is null or v_birth_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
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

    if v_birth > v_adult_born_before and (v_p -> 'parental_consent') <> 'true'::jsonb then
      raise exception 'PARENTAL_CONSENT_REQUIRED' using errcode = 'P0001';
    end if;
    if v_req_image and (v_p -> 'image_consent') <> 'true'::jsonb then
      raise exception 'IMAGE_CONSENT_REQUIRED' using errcode = 'P0001';
    end if;
    if v_req_affiliation and v_affiliation = 'none' then
      raise exception 'AFFILIATION_REQUIRED' using errcode = 'P0001';
    end if;

    select * into v_loc from public.locate_priority_areas(v_lon, v_lat, v_insee);

    v_rows := v_rows || jsonb_build_array(jsonb_build_object(
      'last_name', v_last,
      'first_name', v_first,
      'birth_date', v_birth,
      'gender', v_gender,
      'street_number', v_street_number,
      'street', v_street,
      'postal_code', v_postal,
      'city', v_city,
      'ban_id', v_ban,
      'parental_consent', v_p -> 'parental_consent',
      'image_consent', v_p -> 'image_consent',
      'affiliation', v_affiliation,
      'licence_number', v_licence,
      'longitude', v_lon,
      'latitude', v_lat,
      'insee_code', v_insee,
      'in_qpv', v_loc.in_qpv,
      'qpv_code', v_loc.qpv_code,
      'in_frr', v_loc.in_frr
    ));
  end loop;

  if exists (
    select 1 from public.teams tm
    where tm.tournament_id = p_tournament_id and lower(tm.name) = lower(v_name)
  ) then
    raise exception 'TEAM_NAME_TAKEN' using errcode = 'P0001';
  end if;

  if p_status in ('confirmed', 'present') then
    v_number := public._next_team_number(p_tournament_id);
  end if;

  begin
    insert into public.teams (
      tournament_id, category_id, number, name, organization,
      referent_name, referent_email, referent_phone, status, registered_via, idempotency_key,
      consent_attested_at
    ) values (
      p_tournament_id, v_category_id, v_number, v_name, v_organization,
      v_ref_name, v_ref_email, v_ref_phone, p_status, p_via, p_idempotency_key,
      now()
    ) returning id into v_team_id;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'teams_tournament_name_idx' then
      raise exception 'TEAM_NAME_TAKEN' using errcode = 'P0001';
    elsif v_constraint = 'teams_idempotency_key_key' then
      -- Même clé soumise en parallèle pour un autre tournoi.
      raise exception 'IDEMPOTENCY_CONFLICT' using errcode = 'P0001';
    end if;
    raise;
  end;

  insert into public.players (
    team_id, last_name, first_name, birth_date, gender, street_number, street,
    postal_code, city, ban_id, parental_consent, image_consent, affiliation, licence_number,
    longitude, latitude, insee_code, in_qpv, qpv_code, in_frr
  )
  select
    v_team_id, r.last_name, r.first_name, r.birth_date, r.gender, r.street_number, r.street,
    r.postal_code, r.city, r.ban_id, r.parental_consent, r.image_consent, r.affiliation, r.licence_number,
    r.longitude, r.latitude, r.insee_code, r.in_qpv, r.qpv_code, r.in_frr
  from jsonb_array_elements(v_rows) with ordinality as e(value, ord)
  cross join lateral jsonb_populate_record(null::public.players, e.value) as r
  order by e.ord;

  -- Journal : identifiants, nom d'équipe, statut et effectif seulement.
  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    auth.uid(),
    'team.registered',
    'team',
    v_team_id::text,
    jsonb_build_object(
      'tournament_id', p_tournament_id,
      'category_id', v_category_id,
      'name', v_name,
      'status', p_status,
      'via', p_via,
      'number', v_number,
      'player_count', v_count
    )
  );

  return jsonb_build_object(
    'team_id', v_team_id,
    'status', p_status,
    'reference', upper(left(v_team_id::text, 8))
  );
end;
$$;

-- Corps de 20261204000830 ; seuls changent l'affiliation acceptée ('tipo' ajouté) et le numéro,
-- effacé hors licence / UFOPASS. Privilèges inchangés (create or replace les conserve).
create or replace function public.submit_free_agent(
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
  -- Numéro : licence ou UFOPASS seulement (TIPO et « Aucune » n'en ont pas).
  if v_affiliation not in ('licence', 'ufopass') then
    v_licence := null;
  end if;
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
     or v_affiliation not in ('licence', 'ufopass', 'tipo', 'none')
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
