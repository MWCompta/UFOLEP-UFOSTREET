-- QPV et ZRR déterminés automatiquement depuis l'adresse des joueur·ses.
-- Périmètres officiels : quartiers prioritaires de la politique de la ville 2024
-- (ANCT) et communes « France Ruralités Revitalisation » (FRR, 2024), chargés par
-- scripts/load-priority-areas.ts (rôle de service). Pas de PostGIS : point dans
-- polygone par lancer de rayon en PL/pgSQL, sur les seuls quartiers dont le
-- rectangle englobant contient le point.
-- Remplace la déclaration manuelle teams.priority_area (colonne supprimée).

-- ---------------------------------------------------------------------------
-- Référentiels (données publiques, lecture réservée aux utilisateurs connectés)
-- ---------------------------------------------------------------------------

create table public.qpv_areas (
  code text primary key,
  name text,
  commune_insee text check (commune_insee ~ '^[0-9AB]{5}$'),
  min_lon double precision not null,
  min_lat double precision not null,
  max_lon double precision not null,
  max_lat double precision not null,
  -- Multipolygone : tableau de polygones, chacun tableau d'anneaux [[lon, lat], ...]
  -- (premier anneau extérieur, suivants = trous). WGS84.
  rings jsonb not null check (jsonb_typeof(rings) = 'array' and jsonb_array_length(rings) > 0),
  check (min_lon <= max_lon and min_lat <= max_lat)
);
create index qpv_areas_bbox_idx on public.qpv_areas (min_lon, max_lon, min_lat, max_lat);

create table public.frr_communes (
  insee_code text primary key check (insee_code ~ '^[0-9AB]{5}$'),
  name text
);

revoke all on public.qpv_areas, public.frr_communes from public, anon, authenticated;
grant select on public.qpv_areas, public.frr_communes to authenticated;
grant select, insert, update, delete on public.qpv_areas, public.frr_communes to service_role;

alter table public.qpv_areas enable row level security;
alter table public.frr_communes enable row level security;
create policy qpv_areas_select on public.qpv_areas for select to authenticated using (true);
create policy frr_communes_select on public.frr_communes for select to authenticated using (true);

-- ---------------------------------------------------------------------------
-- Localisation des joueur·ses (null = inconnu : adresse non géolocalisée)
-- ---------------------------------------------------------------------------

alter table public.players
  add column longitude double precision check (longitude between -180 and 180),
  add column latitude double precision check (latitude between -90 and 90),
  add column insee_code text check (insee_code ~ '^[0-9AB]{5}$'),
  add column in_qpv boolean,
  add column qpv_code text,
  add column in_frr boolean,
  add constraint players_coordinates_pair check ((longitude is null) = (latitude is null));

-- Lecture : droit de table existant (chargés, architecte). Mise à jour : les
-- coordonnées et le code INSEE seulement ; in_qpv / qpv_code / in_frr sont
-- toujours recalculés par la base.
grant update (longitude, latitude, insee_code) on public.players to authenticated;

-- ---------------------------------------------------------------------------
-- Point dans les périmètres
-- ---------------------------------------------------------------------------

-- Coordonnées nulles (l'une ou l'autre) → in_qpv null ; p_insee nul → in_frr null.
-- Un point est dans un polygone si une demi-droite issue du point croise ses
-- anneaux (extérieur et trous confondus) un nombre impair de fois ; dans un
-- quartier s'il est dans l'un de ses polygones.
create function public.locate_priority_areas(p_lon double precision, p_lat double precision, p_insee text)
returns table (in_qpv boolean, qpv_code text, in_frr boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_area record;
  v_polygon jsonb;
  v_ring jsonb;
  v_xs double precision[];
  v_ys double precision[];
  v_n int;
  v_j int;
  v_inside boolean;
  v_cross double precision;
begin
  in_qpv := null;
  qpv_code := null;
  in_frr := null;

  if p_lon is not null and p_lat is not null then
    in_qpv := false;
    <<areas>>
    for v_area in
      select a.code, a.rings from public.qpv_areas a
      where p_lon between a.min_lon and a.max_lon and p_lat between a.min_lat and a.max_lat
      order by a.code
    loop
      for v_polygon in select e.value from jsonb_array_elements(v_area.rings) e loop
        v_inside := false;
        for v_ring in select e.value from jsonb_array_elements(v_polygon) e loop
          select array_agg((p.value ->> 0)::double precision order by p.ord),
                 array_agg((p.value ->> 1)::double precision order by p.ord)
          into v_xs, v_ys
          from jsonb_array_elements(v_ring) with ordinality as p(value, ord);
          v_n := coalesce(array_length(v_xs, 1), 0);
          v_j := v_n;
          for v_i in 1 .. v_n loop
            -- Abscisse où l'arête croise la latitude du point ; arête horizontale : jamais
            -- de division par zéro (elle ne croise rien).
            v_cross := case
              when v_ys[v_j] = v_ys[v_i] then v_xs[v_i]
              else (v_xs[v_j] - v_xs[v_i]) * (p_lat - v_ys[v_i]) / (v_ys[v_j] - v_ys[v_i]) + v_xs[v_i]
            end;
            if (v_ys[v_i] > p_lat) <> (v_ys[v_j] > p_lat) and p_lon < v_cross then
              v_inside := not v_inside;
            end if;
            v_j := v_i;
          end loop;
        end loop;
        if v_inside then
          in_qpv := true;
          qpv_code := v_area.code;
          exit areas;
        end if;
      end loop;
    end loop;
  end if;

  if p_insee is not null then
    in_frr := exists (select 1 from public.frr_communes c where c.insee_code = p_insee);
  end if;

  return next;
end;
$$;

-- Coordonnée facultative d'un objet JSON : null si absente ou null ;
-- INVALID_PLAYER si ce n'est pas un nombre ou si |valeur| > p_max.
create function public._json_coordinate(p_obj jsonb, p_key text, p_max double precision)
returns double precision
language plpgsql
immutable
set search_path = ''
as $$
declare
  v numeric;
begin
  if p_obj -> p_key is null or jsonb_typeof(p_obj -> p_key) = 'null' then
    return null;
  end if;
  if jsonb_typeof(p_obj -> p_key) <> 'number' then
    raise exception 'INVALID_PLAYER' using errcode = 'P0001';
  end if;
  v := (p_obj ->> p_key)::numeric;
  if abs(v) > p_max then
    raise exception 'INVALID_PLAYER' using errcode = 'P0001';
  end if;
  return v::double precision;
end;
$$;

-- ---------------------------------------------------------------------------
-- Correction directe par le chargé
-- ---------------------------------------------------------------------------

-- Adresse modifiée sans nouvelles coordonnées (saisie à la main) : localisation
-- et identifiant BAN remis à inconnu. Coordonnées, code INSEE ou identifiant BAN
-- (non nul) modifiés = adresse fournie : QPV / FRR recalculés.
create function public.players_location_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_loc record;
  v_supplied boolean;
begin
  v_supplied := (new.longitude, new.latitude, new.insee_code)
                  is distinct from (old.longitude, old.latitude, old.insee_code)
                or (new.ban_id is not null and new.ban_id is distinct from old.ban_id);
  if (new.street_number, new.street, new.postal_code, new.city)
       is distinct from (old.street_number, old.street, old.postal_code, old.city)
     and not v_supplied then
    new.longitude := null;
    new.latitude := null;
    new.insee_code := null;
    new.ban_id := null;
  end if;

  if (new.longitude, new.latitude, new.insee_code)
       is distinct from (old.longitude, old.latitude, old.insee_code) then
    select * into v_loc from public.locate_priority_areas(new.longitude, new.latitude, new.insee_code);
    new.in_qpv := v_loc.in_qpv;
    new.qpv_code := v_loc.qpv_code;
    new.in_frr := v_loc.in_frr;
  end if;
  return new;
end;
$$;

create trigger players_location_guard
  before update of street_number, street, postal_code, city, ban_id, longitude, latitude, insee_code
  on public.players
  for each row execute function public.players_location_guard();

-- ---------------------------------------------------------------------------
-- Inscription : déclaration manuelle remplacée par la localisation des adresses
-- ---------------------------------------------------------------------------

alter table public.teams drop column priority_area;

-- Corps de 20261203000710 sans priority_area ; chaque joueur·se peut porter
-- longitude, latitude (les deux ou aucune) et insee_code (adresse BAN).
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
  if p_via is null or p_via not in ('online', 'onsite')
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

-- ---------------------------------------------------------------------------
-- Droits d'exécution
-- ---------------------------------------------------------------------------

revoke all on function public.locate_priority_areas(double precision, double precision, text) from public, anon, authenticated, service_role;
revoke all on function public._json_coordinate(jsonb, text, double precision) from public, anon, authenticated, service_role;
revoke all on function public.players_location_guard() from public, anon, authenticated, service_role;
revoke all on function public._register_team(uuid, uuid, jsonb, jsonb, text, text) from public, anon, authenticated, service_role;

grant execute on function public.locate_priority_areas(double precision, double precision, text) to authenticated, service_role;
