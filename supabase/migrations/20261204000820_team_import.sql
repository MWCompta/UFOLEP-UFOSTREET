-- Import d'équipes depuis le modèle Excel : mode d'inscription « import » et RPC
-- import_teams (chargé de tournoi uniquement, tout ou rien).

alter table public.teams drop constraint teams_registered_via_check;
alter table public.teams add constraint teams_registered_via_check
  check (registered_via in ('online', 'onsite', 'import'));

-- Corps de 20261204000800 ; seul le mode accepté change ('import' ajouté).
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
       or v_affiliation not in ('licence', 'ufopass', 'none')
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

-- Sel d'import propre à chaque tournoi (aléatoire, jamais exposé) : la clé d'idempotence
-- des équipes importées n'est ainsi pas calculable à partir du seul nom. Table interne :
-- lue et écrite uniquement par import_teams (security definer) ; rôle de service pour
-- l'administration.
create table public.tournament_import_salts (
  tournament_id uuid primary key references public.tournaments (id) on delete cascade,
  salt uuid not null default gen_random_uuid()
);
revoke all on public.tournament_import_salts from public, anon, authenticated;
grant select, insert, update, delete on public.tournament_import_salts to service_role;
alter table public.tournament_import_salts enable row level security;

-- Import : p_teams = [{ "team": p_team, "players": p_players }, …] (au plus 200).
-- Chaque équipe passe par _register_team (mêmes validations que l'inscription en ligne),
-- statut « confirmed », mode « import ». Clé d'idempotence dérivée du sel du tournoi et
-- du nom en minuscules (même tournoi, même nom → même clé) : rejouer le même fichier ne crée aucun doublon (équipes déjà importées
-- ignorées). Un nom présent deux fois dans l'envoi, ou déjà pris par une équipe d'une autre
-- origine, est refusé (TEAM_NAME_TAKEN) ; une équipe déjà importée puis renommée
-- donne TEAM_RENAMED (nouveau nom en détail de l'erreur). Tout ou rien : l'exception renvoyée a pour
-- message « CODE|nom de l'équipe » et annule toute la transaction. Retourne
-- {created: nombre d'équipes créées, skipped: noms des équipes déjà importées ignorées}.
create function public.import_teams(p_tournament_id uuid, p_teams jsonb) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_t public.tournaments;
  v_item jsonb;
  v_name text;
  v_key uuid;
  v_seen text[] := '{}';
  v_created int := 0;
  v_skipped jsonb := '[]'::jsonb;
  v_msg text;
  v_state text;
  v_detail text;
  v_salt uuid;
  v_current text;
begin
  if not public.can_manage_tournament(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  select * into v_t from public.tournaments t where t.id = p_tournament_id for update;
  if not found then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_t.status in ('draft', 'finished', 'archived') then
    raise exception 'REGISTRATION_CLOSED' using errcode = 'P0001';
  end if;

  insert into public.tournament_import_salts (tournament_id) values (p_tournament_id)
    on conflict (tournament_id) do nothing;
  select s.salt into v_salt from public.tournament_import_salts s where s.tournament_id = p_tournament_id;

  if jsonb_typeof(p_teams) is distinct from 'array' then
    raise exception 'INVALID_TEAM' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_teams) > 200 then
    raise exception 'TOO_MANY_TEAMS' using errcode = 'P0001';
  end if;

  for v_item in select value from jsonb_array_elements(p_teams) loop
    v_name := null;
    begin
      if jsonb_typeof(v_item) <> 'object' or jsonb_typeof(v_item -> 'team') <> 'object' then
        raise exception 'INVALID_TEAM' using errcode = 'P0001';
      end if;
      v_name := public._json_text(v_item -> 'team', 'name', 60, 'INVALID_TEAM');
      if v_name is null then
        raise exception 'INVALID_TEAM' using errcode = 'P0001';
      end if;
      if lower(v_name) = any (v_seen) then
        raise exception 'TEAM_NAME_TAKEN' using errcode = 'P0001';
      end if;
      v_seen := v_seen || lower(v_name);

      v_key := md5('import:' || v_salt::text || ':' || lower(v_name))::uuid;
      if exists (select 1 from public.teams tm where tm.idempotency_key = v_key) then
        -- Rejeu : ignorée seulement si c'est bien la même équipe importée (même tournoi,
        -- mode « import », même nom) ; sinon la clé est occupée par une autre équipe.
        select tm.name into v_current from public.teams tm
        where tm.idempotency_key = v_key and tm.tournament_id = p_tournament_id
          and tm.registered_via = 'import';
        if not found then
          raise exception 'TEAM_NAME_TAKEN' using errcode = 'P0001';
        end if;
        if lower(v_current) <> lower(v_name) then
          -- Importée sous ce nom puis renommée : ni ignorée ni recréée.
          raise exception 'TEAM_RENAMED' using errcode = 'P0001', detail = v_current;
        end if;
        v_skipped := v_skipped || to_jsonb(v_name);
      else
        perform public._register_team(
          p_tournament_id, v_key, v_item -> 'team', v_item -> 'players', 'import', 'confirmed'
        );
        v_created := v_created + 1;
      end if;
    exception when others then
      get stacked diagnostics v_msg = message_text, v_state = returned_sqlstate, v_detail = pg_exception_detail;
      if v_state = 'P0001' then
        raise exception '%|%', v_msg, coalesce(v_name, '') using errcode = 'P0001', detail = v_detail;
      end if;
      raise;
    end;
  end loop;

  return jsonb_build_object('created', v_created, 'skipped', v_skipped);
end;
$$;

revoke all on function public.import_teams(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.import_teams(uuid, jsonb) to authenticated;
