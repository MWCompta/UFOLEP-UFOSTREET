-- Équipes, joueur·ses et inscriptions.
-- Données personnelles (joueur·ses mineur·es, référent) : lisibles uniquement par
-- l'architecte et les chargés du comité du tournoi. Aucune écriture directe par
-- insert : les inscriptions passent par les RPC security definer ci-dessous
-- (message = code, errcode P0001). Le public ne voit que la vue public_teams.

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments on delete cascade,
  category_id uuid not null references public.tournament_categories on delete restrict,
  number int,
  name text not null check (char_length(name) between 2 and 60),
  organization text not null default '',
  priority_area text not null default 'unknown'
    check (priority_area in ('qpv', 'zrr', 'none', 'unknown')),
  referent_name text not null,
  referent_email text not null,
  referent_phone text,
  status text not null default 'pending'
    check (status in ('pending', 'confirmed', 'waitlisted', 'rejected', 'present', 'forfeit')),
  registered_via text not null check (registered_via in ('online', 'onsite')),
  bonus_points int not null default 0 check (bonus_points between 0 and 100),
  idempotency_key uuid unique,
  -- Attestation globale horodatée (spec §11) : la personne qui inscrit l'équipe atteste
  -- détenir l'autorisation écrite du responsable légal de chaque joueur·se mineur·e.
  -- Posée par les RPC d'inscription (en ligne et sur place), jamais modifiable ensuite.
  consent_attested_at timestamptz,
  created_at timestamptz not null default now(),
  unique (tournament_id, number)
);
create unique index teams_tournament_name_idx on public.teams (tournament_id, lower(name));
create index teams_category_idx on public.teams (category_id);

create table public.players (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams on delete cascade,
  last_name text not null,
  first_name text not null,
  birth_date date not null,
  gender text check (gender in ('F', 'M', 'X')),
  street_number text,
  street text not null,
  postal_code text not null check (postal_code ~ '^[0-9]{5}$'),
  city text not null,
  ban_id text,
  parental_consent boolean not null,
  image_consent boolean not null,
  affiliation text not null default 'none' check (affiliation in ('licence', 'ufopass', 'none')),
  licence_number text,
  eligibility_waiver text,
  created_at timestamptz not null default now()
);
create index players_team_idx on public.players (team_id);

-- La catégorie d'une équipe appartient toujours à son tournoi (insert et
-- correction directe par le chargé).
create function public.teams_category_guard() returns trigger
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
revoke execute on function public.teams_category_guard() from public, anon, authenticated;

create trigger teams_category_guard
  before insert or update of category_id, tournament_id on public.teams
  for each row execute function public.teams_category_guard();

-- ---------------------------------------------------------------------------
-- Privilèges de table (explicites). Aucun droit anon ; aucun insert direct.
-- Statut, numéro, tournoi, clé d'idempotence, canal, attestation et dérogation
-- ne se modifient que par RPC : update accordé colonne par colonne.
-- ---------------------------------------------------------------------------

revoke all on public.teams, public.players from anon, authenticated;

grant select, delete on public.teams, public.players to authenticated;
grant update (
  category_id, name, organization, priority_area,
  referent_name, referent_email, referent_phone, bonus_points
) on public.teams to authenticated;
grant update (
  last_name, first_name, birth_date, gender, street_number, street, postal_code, city,
  ban_id, parental_consent, image_consent, affiliation, licence_number
) on public.players to authenticated;
grant select, insert, update, delete on public.teams, public.players to service_role;

-- ---------------------------------------------------------------------------
-- RLS : architecte et chargés du comité du tournoi uniquement
-- ---------------------------------------------------------------------------

alter table public.teams enable row level security;
alter table public.players enable row level security;

create policy teams_select on public.teams
  for select to authenticated
  using ((select public.can_manage_tournament(tournament_id)));
create policy teams_update on public.teams
  for update to authenticated
  using ((select public.can_manage_tournament(tournament_id)))
  with check ((select public.can_manage_tournament(tournament_id)));
create policy teams_delete on public.teams
  for delete to authenticated
  using ((select public.can_manage_tournament(tournament_id)));

create policy players_select on public.players
  for select to authenticated
  using (exists (
    select 1 from public.teams t
    where t.id = team_id and (select public.can_manage_tournament(t.tournament_id))
  ));
create policy players_update on public.players
  for update to authenticated
  using (exists (
    select 1 from public.teams t
    where t.id = team_id and (select public.can_manage_tournament(t.tournament_id))
  ))
  with check (exists (
    select 1 from public.teams t
    where t.id = team_id and (select public.can_manage_tournament(t.tournament_id))
  ));
create policy players_delete on public.players
  for delete to authenticated
  using (exists (
    select 1 from public.teams t
    where t.id = team_id and (select public.can_manage_tournament(t.tournament_id))
  ));

-- ---------------------------------------------------------------------------
-- Vue publique : équipes retenues des tournois publiés, sans contact ni joueur·se.
-- Propriétaire postgres, sans security_invoker : lit teams hors RLS, filtrée
-- par sa propre clause WHERE. security_barrier : les filtres de l'appelant ne
-- sont évalués qu'après ceux de la vue (pas de fuite par fonction « bavarde »).
-- ---------------------------------------------------------------------------

create view public.public_teams
with (security_invoker = false, security_barrier = true)
as
  select tm.id, tm.tournament_id, tm.category_id, tm.number, tm.name, tm.status
  from public.teams tm
  join public.tournaments t on t.id = tm.tournament_id
  where t.status <> 'draft'
    and tm.status in ('confirmed', 'present', 'forfeit');
alter view public.public_teams owner to postgres;
revoke all on public.public_teams from public, anon, authenticated;
grant select on public.public_teams to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Fonctions internes (aucun droit d'exécution hors fonctions security definer)
-- ---------------------------------------------------------------------------

-- Texte facultatif d'un objet JSON : null si absent, null ou vide ; p_error si
-- le type n'est pas une chaîne ou si la longueur dépasse p_max.
create function public._json_text(p_obj jsonb, p_key text, p_max int, p_error text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text;
begin
  if p_obj -> p_key is null or jsonb_typeof(p_obj -> p_key) = 'null' then
    return null;
  end if;
  if jsonb_typeof(p_obj -> p_key) <> 'string' then
    raise exception '%', p_error using errcode = 'P0001';
  end if;
  v := nullif(btrim(p_obj ->> p_key), '');
  if char_length(v) > p_max then
    raise exception '%', p_error using errcode = 'P0001';
  end if;
  return v;
end;
$$;

-- Entier d'un réglage d'inscription : null si absent ou null ; INVALID_SETTINGS
-- si ce n'est pas un entier entre 0 et 100000 (texte, décimal, 1e20...).
create function public._setting_int(p_reg jsonb, p_key text) returns int
language plpgsql
immutable
set search_path = ''
as $$
declare
  v numeric;
begin
  if p_reg -> p_key is null or jsonb_typeof(p_reg -> p_key) = 'null' then
    return null;
  end if;
  if jsonb_typeof(p_reg -> p_key) <> 'number' then
    raise exception 'INVALID_SETTINGS' using errcode = 'P0001';
  end if;
  v := (p_reg ->> p_key)::numeric;
  if v <> trunc(v) or v < 0 or v > 100000 then
    raise exception 'INVALID_SETTINGS' using errcode = 'P0001';
  end if;
  return v::int;
end;
$$;

-- Résultat d'une inscription déjà enregistrée avec cette clé ; null si aucune.
-- Clé utilisée pour un autre tournoi : IDEMPOTENCY_CONFLICT.
create function public._registration_result(p_tournament_id uuid, p_idempotency_key uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_team public.teams;
begin
  select * into v_team from public.teams tm where tm.idempotency_key = p_idempotency_key;
  if not found then
    return null;
  end if;
  if v_team.tournament_id <> p_tournament_id then
    raise exception 'IDEMPOTENCY_CONFLICT' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'team_id', v_team.id,
    'status', v_team.status,
    'reference', upper(left(v_team.id::text, 8))
  );
end;
$$;

-- Prochain numéro d'équipe du tournoi (l'appelant tient le verrou du tournoi).
create function public._next_team_number(p_tournament_id uuid) returns int
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(max(tm.number), 0) + 1 from public.teams tm where tm.tournament_id = p_tournament_id;
$$;

-- Validation et enregistrement d'une équipe et de ses joueur·ses, partagés par
-- submit_team_registration (en ligne) et add_onsite_team (sur place). Ne vérifie
-- ni la fenêtre d'inscription ni la capacité ni les droits : c'est l'appelant.
-- Verrouille la ligne du tournoi (numérotation et unicité du nom sérialisées).
create function public._register_team(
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
  v_priority text;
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
  v_priority := coalesce(public._json_text(p_team, 'priority_area', 10, 'INVALID_TEAM'), 'unknown');
  v_ref_name := public._json_text(p_team, 'referent_name', 100, 'INVALID_TEAM');
  v_ref_email := lower(public._json_text(p_team, 'referent_email', 254, 'INVALID_TEAM'));
  v_ref_phone := public._json_text(p_team, 'referent_phone', 30, 'INVALID_TEAM');

  if v_name is null or char_length(v_name) < 2
     or v_priority not in ('qpv', 'zrr', 'none', 'unknown')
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
      'licence_number', v_licence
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
      tournament_id, category_id, number, name, organization, priority_area,
      referent_name, referent_email, referent_phone, status, registered_via, idempotency_key,
      consent_attested_at
    ) values (
      p_tournament_id, v_category_id, v_number, v_name, v_organization, v_priority,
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
    postal_code, city, ban_id, parental_consent, image_consent, affiliation, licence_number
  )
  select
    v_team_id, r.last_name, r.first_name, r.birth_date, r.gender, r.street_number, r.street,
    r.postal_code, r.city, r.ban_id, r.parental_consent, r.image_consent, r.affiliation, r.licence_number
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
-- RPC publiques
-- ---------------------------------------------------------------------------

create function public.submit_team_registration(
  p_tournament_slug text,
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
  v_reg jsonb;
  v_existing jsonb;
  v_closes timestamptz;
  v_max_teams int;
  v_active int;
  v_status text := 'pending';
begin
  -- Verrou du tournoi : les inscriptions concurrentes sont sérialisées, la
  -- seconde recompte après la validation de la première.
  select * into v_t from public.tournaments t where t.slug = p_tournament_slug for update;
  -- Tournoi inconnu et brouillon renvoient le même code (aucun indice d'existence).
  if not found or v_t.status = 'draft' then
    raise exception 'REGISTRATION_CLOSED' using errcode = 'P0001';
  end if;

  if p_idempotency_key is null then
    raise exception 'INVALID_TEAM' using errcode = 'P0001';
  end if;
  -- Nouvelle tentative d'une inscription réussie : même résultat, même après fermeture.
  v_existing := public._registration_result(v_t.id, p_idempotency_key);
  if v_existing is not null then
    return v_existing;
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
      -- Date limite illisible : on ferme plutôt que d'ouvrir.
      raise exception 'REGISTRATION_CLOSED' using errcode = 'P0001';
    end;
    if v_closes <= now() then
      raise exception 'REGISTRATION_CLOSED' using errcode = 'P0001';
    end if;
  end if;

  v_max_teams := public._setting_int(v_reg, 'maxTeams');
  if v_max_teams is not null then
    select count(*) into v_active from public.teams tm
    where tm.tournament_id = v_t.id and tm.status in ('pending', 'confirmed', 'present');
    if v_active >= v_max_teams then
      if (v_reg -> 'waitlist') = 'true'::jsonb then
        v_status := 'waitlisted';
      else
        raise exception 'REGISTRATION_FULL' using errcode = 'P0001';
      end if;
    end if;
  end if;

  return public._register_team(v_t.id, p_idempotency_key, p_team, p_players, 'online', v_status);
end;
$$;

create function public.set_team_status(
  p_team_id uuid,
  p_status text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_tournament_id uuid;
  v_team public.teams;
  v_number int;
begin
  -- Équipe inconnue et absence de droits renvoient le même code.
  select tm.tournament_id into v_tournament_id from public.teams tm where tm.id = p_team_id;
  if v_uid is null or v_tournament_id is null
     or not public.can_manage_tournament(v_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  if p_status is null
     or p_status not in ('pending', 'confirmed', 'waitlisted', 'rejected', 'present', 'forfeit') then
    raise exception 'INVALID_STATUS' using errcode = 'P0001';
  end if;

  -- Verrou du tournoi puis de l'équipe (même ordre que les inscriptions).
  perform 1 from public.tournaments t where t.id = v_tournament_id for update;
  select * into v_team from public.teams tm where tm.id = p_team_id for update;
  if not found then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  if v_team.status = p_status then
    return;
  end if;

  v_number := v_team.number;
  if v_number is null and p_status in ('confirmed', 'present') then
    v_number := public._next_team_number(v_tournament_id);
  end if;

  update public.teams set status = p_status, number = v_number where id = p_team_id;

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    v_uid,
    'team.status_changed',
    'team',
    p_team_id::text,
    jsonb_build_object(
      'tournament_id', v_tournament_id,
      'name', v_team.name,
      'from', v_team.status,
      'to', p_status,
      'number', v_number
    )
  );
end;
$$;

create function public.promote_waitlist(p_tournament_id uuid) returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_t public.tournaments;
  v_max_teams int;
  v_free int;
  v_team record;
  v_number int;
  v_promoted int := 0;
begin
  if v_uid is null or not public.can_manage_tournament(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  select * into v_t from public.tournaments t where t.id = p_tournament_id for update;
  if not found then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  v_max_teams := public._setting_int(
    case when jsonb_typeof(v_t.settings -> 'registration') = 'object'
         then v_t.settings -> 'registration' else '{}'::jsonb end,
    'maxTeams');
  if v_max_teams is not null then
    select v_max_teams - count(*) into v_free from public.teams tm
    where tm.tournament_id = p_tournament_id and tm.status in ('pending', 'confirmed', 'present');
  end if;
  -- Sans limite : toute la liste d'attente.
  if v_free is not null and v_free <= 0 then
    return 0;
  end if;

  for v_team in
    select tm.id, tm.name, tm.number from public.teams tm
    where tm.tournament_id = p_tournament_id and tm.status = 'waitlisted'
    order by tm.created_at, tm.id
    limit v_free
    for update
  loop
    v_number := coalesce(v_team.number, public._next_team_number(p_tournament_id));
    update public.teams set status = 'confirmed', number = v_number where id = v_team.id;
    insert into public.audit_log (actor_id, action, entity, entity_id, details)
    values (
      v_uid,
      'team.status_changed',
      'team',
      v_team.id::text,
      jsonb_build_object(
        'tournament_id', p_tournament_id,
        'name', v_team.name,
        'from', 'waitlisted',
        'to', 'confirmed',
        'number', v_number,
        'promoted', true
      )
    );
    v_promoted := v_promoted + 1;
  end loop;

  return v_promoted;
end;
$$;

create function public.waive_eligibility(p_player_id uuid, p_reason text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_team_id uuid;
  v_tournament_id uuid;
  v_reason text := btrim(p_reason);
begin
  -- Joueur·se inconnu·e et absence de droits renvoient le même code.
  select p.team_id, tm.tournament_id into v_team_id, v_tournament_id
  from public.players p join public.teams tm on tm.id = p.team_id
  where p.id = p_player_id;
  if v_uid is null or v_tournament_id is null
     or not public.can_manage_tournament(v_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  if v_reason is null or char_length(v_reason) not between 3 and 300 then
    raise exception 'INVALID_REASON' using errcode = 'P0001';
  end if;

  update public.players set eligibility_waiver = v_reason where id = p_player_id;

  -- La raison n'est pas journalisée (peut contenir des données personnelles).
  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    v_uid,
    'player.eligibility_waived',
    'player',
    p_player_id::text,
    jsonb_build_object('team_id', v_team_id, 'tournament_id', v_tournament_id)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Corrections directes par le chargé : garde-fous et journal
-- ---------------------------------------------------------------------------

-- Mineur·e au premier jour du tournoi ⇒ autorisation parentale ; droit à l'image
-- s'il est exigé (vérifié seulement quand il est retiré : un réglage ajouté après
-- coup ne bloque pas la correction d'autres champs). Une dérogation d'éligibilité
-- accordée pour l'ancienne date de naissance ne couvre pas la nouvelle : elle est
-- effacée (colonne non accordée à authenticated, seule la base peut la remettre à null).
create function public.players_consent_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_starts date;
  v_reg jsonb;
begin
  select t.starts_on, t.settings -> 'registration' into v_starts, v_reg
  from public.teams tm join public.tournaments t on t.id = tm.tournament_id
  where tm.id = new.team_id;

  if new.birth_date > (v_starts - interval '18 years')::date and not new.parental_consent then
    raise exception 'PARENTAL_CONSENT_REQUIRED' using errcode = 'P0001';
  end if;
  if new.image_consent is distinct from old.image_consent
     and not new.image_consent
     and jsonb_typeof(v_reg) = 'object'
     and (v_reg -> 'requireImageConsent') = 'true'::jsonb then
    raise exception 'IMAGE_CONSENT_REQUIRED' using errcode = 'P0001';
  end if;
  if new.birth_date is distinct from old.birth_date then
    new.eligibility_waiver := null;
  end if;
  return new;
end;
$$;

create trigger players_consent_guard
  before update of birth_date, parental_consent, image_consent on public.players
  for each row execute function public.players_consent_guard();

-- Date de début déplacée : un·e joueur·se inscrit·e sans autorisation parentale
-- (majeur·e à l'ancienne date) ne doit pas devenir mineur·e à la nouvelle. Toutes
-- les équipes du tournoi comptent, quel que soit leur statut.
create function public.tournaments_starts_on_consent_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.starts_on is distinct from old.starts_on and exists (
    select 1
    from public.players p
    join public.teams tm on tm.id = p.team_id
    where tm.tournament_id = new.id
      and not p.parental_consent
      and p.birth_date > (new.starts_on - interval '18 years')::date
  ) then
    raise exception 'PARENTAL_CONSENT_REQUIRED' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger tournaments_starts_on_consent_guard
  before update of starts_on on public.tournaments
  for each row execute function public.tournaments_starts_on_consent_guard();

-- Journal des modifications / suppressions : identifiants et noms des colonnes
-- modifiées seulement, jamais les valeurs. status, number et eligibility_waiver
-- sont journalisés par leurs RPC (set_team_status, promote_waitlist, waive_eligibility).
create function public.audit_team_player_change() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entity text := case tg_table_name when 'teams' then 'team' else 'player' end;
  v_parent_key text := case tg_table_name when 'teams' then 'tournament_id' else 'team_id' end;
  v_old jsonb := to_jsonb(old);
  v_new jsonb;
  v_columns jsonb;
begin
  if tg_op = 'DELETE' then
    insert into public.audit_log (actor_id, action, entity, entity_id, details)
    values (
      auth.uid(), v_entity || '.deleted', v_entity, v_old ->> 'id',
      jsonb_build_object(v_parent_key, v_old -> v_parent_key)
    );
    return null;
  end if;

  v_new := to_jsonb(new);
  select coalesce(jsonb_agg(n.key order by n.key), '[]'::jsonb) into v_columns
  from jsonb_each(v_new) n
  where n.value is distinct from v_old -> n.key
    and n.key not in ('status', 'number', 'eligibility_waiver');
  if jsonb_array_length(v_columns) = 0 then
    return null;
  end if;

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    auth.uid(), v_entity || '.updated', v_entity, v_new ->> 'id',
    jsonb_build_object(v_parent_key, v_new -> v_parent_key, 'columns', v_columns)
  );
  return null;
end;
$$;

create trigger audit_team_change
  after update or delete on public.teams
  for each row execute function public.audit_team_player_change();
create trigger audit_player_change
  after update or delete on public.players
  for each row execute function public.audit_team_player_change();

-- ---------------------------------------------------------------------------
-- Droits d'exécution
-- ---------------------------------------------------------------------------

revoke all on function public._json_text(jsonb, text, int, text) from public, anon, authenticated, service_role;
revoke all on function public.players_consent_guard() from public, anon, authenticated, service_role;
revoke all on function public.tournaments_starts_on_consent_guard() from public, anon, authenticated, service_role;
revoke all on function public.audit_team_player_change() from public, anon, authenticated, service_role;
revoke all on function public._setting_int(jsonb, text) from public, anon, authenticated, service_role;
revoke all on function public._registration_result(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public._next_team_number(uuid) from public, anon, authenticated, service_role;
revoke all on function public._register_team(uuid, uuid, jsonb, jsonb, text, text) from public, anon, authenticated, service_role;
revoke all on function public.submit_team_registration(text, uuid, jsonb, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.set_team_status(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.promote_waitlist(uuid) from public, anon, authenticated, service_role;
revoke all on function public.waive_eligibility(uuid, text) from public, anon, authenticated, service_role;

-- Inscription publique : réservée au serveur (rôle de service), qui applique champ
-- piège et limitation de débit avant l'appel. Ni anon ni authenticated.
grant execute on function public.submit_team_registration(text, uuid, jsonb, jsonb) to service_role;
grant execute on function public.set_team_status(uuid, text) to authenticated;
grant execute on function public.promote_waitlist(uuid) to authenticated;
grant execute on function public.waive_eligibility(uuid, text) to authenticated;
