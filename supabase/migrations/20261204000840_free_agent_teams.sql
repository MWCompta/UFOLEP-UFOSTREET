-- Proposition d'équipes depuis les joueur·ses seul·es (inscription individuelle) :
-- le chargé valide une composition (groupes proposés puis ajustés) et la RPC crée les
-- équipes, copie les joueur·ses dans « players » et passe les inscriptions en « assigned ».
--
-- Choix :
--  * Les équipes créées ne comptent pas dans le plafond maxTeams (comme l'import et la
--    saisie sur place : c'est le chargé qui décide). Elles sont créées « confirmed »,
--    avec le mode d'inscription « free_agents ».
--  * Référent·e : contact de la première personne du groupe, en préférant un·e adulte
--    (sa propre coordonnée), à défaut le responsable légal du premier mineur (ordre
--    d'inscription). Les teams n'ont qu'un contact : les contacts des autres
--    responsables restent lisibles sur l'inscription individuelle (conservée, « assigned »).
--  * Attestation parentale de l'équipe : la plus récente des attestations individuelles.
--  * Un groupe peut compter moins de minPlayers (le chargé ajuste) mais jamais plus de
--    maxPlayers.

alter table public.teams drop constraint teams_registered_via_check;
alter table public.teams add constraint teams_registered_via_check
  check (registered_via in ('online', 'onsite', 'import', 'free_agents'));

-- p_groups = [{ "category_id": uuid, "name": text (facultatif), "members": [free_agent_id, …] }, …]
-- (au plus 100 groupes). Sans nom, l'équipe s'appelle « Équipe libre N » (N : premier
-- numéro libre dans le tournoi). Tout ou rien : chaque inscription doit être « available »,
-- du tournoi, de la catégorie du groupe, et n'apparaître qu'une fois (lignes verrouillées
-- pour éviter un double placement). Retourne le nombre d'équipes créées.
create function public.create_teams_from_free_agents(p_tournament_id uuid, p_groups jsonb) returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_t public.tournaments;
  v_reg jsonb;
  v_max int;
  v_adult_born_before date;
  v_g jsonb;
  v_m jsonb;
  v_category_id uuid;
  v_name text;
  v_members uuid[];
  v_member uuid;
  v_all uuid[] := '{}';
  v_explicit text[] := '{}';
  v_locked int;
  v_n int := 0;
  v_candidate text;
  v_number int;
  v_team_id uuid;
  v_ref record;
  v_attested timestamptz;
  v_created int := 0;
  v_constraint text;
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

  v_reg := case when jsonb_typeof(v_t.settings -> 'registration') = 'object'
                then v_t.settings -> 'registration' else '{}'::jsonb end;
  -- Réglage absent ou invalide : même valeur de repli que l'application (8 joueur·ses).
  v_max := least(coalesce(public._setting_int(v_reg, 'maxPlayers'), 8), 30);
  v_adult_born_before := (v_t.starts_on - interval '18 years')::date;

  if jsonb_typeof(p_groups) is distinct from 'array'
     or jsonb_array_length(p_groups) = 0
     or jsonb_array_length(p_groups) > 100 then
    raise exception 'INVALID_GROUP' using errcode = 'P0001';
  end if;

  -- Validation complète des groupes avant toute écriture.
  for v_g in select value from jsonb_array_elements(p_groups) loop
    if jsonb_typeof(v_g) <> 'object' or jsonb_typeof(v_g -> 'members') is distinct from 'array' then
      raise exception 'INVALID_GROUP' using errcode = 'P0001';
    end if;
    begin
      v_category_id := public._json_text(v_g, 'category_id', 36, 'CATEGORY_NOT_FOUND')::uuid;
    exception when invalid_text_representation then
      raise exception 'CATEGORY_NOT_FOUND' using errcode = 'P0001';
    end;
    if v_category_id is null or not exists (
      select 1 from public.tournament_categories c
      where c.id = v_category_id and c.tournament_id = p_tournament_id
    ) then
      raise exception 'CATEGORY_NOT_FOUND' using errcode = 'P0001';
    end if;

    v_name := public._json_text(v_g, 'name', 60, 'INVALID_TEAM');
    if v_name is not null then
      if char_length(v_name) < 2 then
        raise exception 'INVALID_TEAM' using errcode = 'P0001';
      end if;
      if lower(v_name) = any (v_explicit)
         or exists (
           select 1 from public.teams tm
           where tm.tournament_id = p_tournament_id and lower(tm.name) = lower(v_name)
         ) then
        raise exception 'TEAM_NAME_TAKEN' using errcode = 'P0001';
      end if;
      v_explicit := v_explicit || lower(v_name);
    end if;

    if jsonb_array_length(v_g -> 'members') = 0 or jsonb_array_length(v_g -> 'members') > v_max then
      raise exception 'PLAYER_COUNT' using errcode = 'P0001';
    end if;
    for v_m in select value from jsonb_array_elements(v_g -> 'members') loop
      if jsonb_typeof(v_m) <> 'string' then
        raise exception 'INVALID_GROUP' using errcode = 'P0001';
      end if;
      begin
        v_member := (v_m #>> '{}')::uuid;
      exception when invalid_text_representation then
        raise exception 'INVALID_GROUP' using errcode = 'P0001';
      end;
      -- Une inscription ne peut figurer que dans un seul groupe.
      if v_member = any (v_all) then
        raise exception 'FREE_AGENT_UNAVAILABLE' using errcode = 'P0001';
      end if;
      v_all := v_all || v_member;
    end loop;
  end loop;

  -- Verrou des inscriptions concernées (double placement impossible), puis contrôle :
  -- toutes doivent exister dans ce tournoi et être encore disponibles.
  select count(*) into v_locked from (
    select a.id from public.free_agents a
    where a.id = any (v_all) and a.tournament_id = p_tournament_id and a.status = 'available'
    order by a.id
    for update
  ) s;
  if v_locked <> cardinality(v_all) then
    raise exception 'FREE_AGENT_UNAVAILABLE' using errcode = 'P0001';
  end if;

  for v_g in select value from jsonb_array_elements(p_groups) loop
    v_category_id := (v_g ->> 'category_id')::uuid;
    v_name := public._json_text(v_g, 'name', 60, 'INVALID_TEAM');
    select array_agg((e.value #>> '{}')::uuid) into v_members from jsonb_array_elements(v_g -> 'members') e;

    -- Même catégorie pour tout le groupe.
    if exists (
      select 1 from public.free_agents a where a.id = any (v_members) and a.category_id <> v_category_id
    ) then
      raise exception 'INVALID_GROUP' using errcode = 'P0001';
    end if;

    -- Nom par défaut : « Équipe libre N », premier N libre (équipes existantes et noms
    -- choisis dans cet envoi exclus).
    if v_name is null then
      loop
        v_n := v_n + 1;
        v_candidate := 'Équipe libre ' || v_n;
        exit when lower(v_candidate) <> all (v_explicit) and not exists (
          select 1 from public.teams tm
          where tm.tournament_id = p_tournament_id and lower(tm.name) = lower(v_candidate)
        );
      end loop;
      v_name := v_candidate;
    end if;

    -- Référent·e : adulte d'abord, puis ordre d'inscription.
    select a.contact_name, a.contact_email, a.contact_phone into v_ref
    from public.free_agents a
    where a.id = any (v_members)
    order by (a.birth_date > v_adult_born_before), a.created_at, a.id
    limit 1;

    -- Attestation de l'équipe : absente si un·e mineur·e du groupe n'a pas la sienne,
    -- sinon la plus récente.
    select case
             when coalesce(bool_or(a.birth_date > v_adult_born_before and a.consent_attested_at is null), false) then null
             else max(a.consent_attested_at)
           end
    into v_attested
    from public.free_agents a where a.id = any (v_members);

    v_number := public._next_team_number(p_tournament_id);

    begin
      insert into public.teams (
        tournament_id, category_id, number, name, organization,
        referent_name, referent_email, referent_phone, status, registered_via,
        consent_attested_at
      ) values (
        p_tournament_id, v_category_id, v_number, v_name, '',
        v_ref.contact_name, v_ref.contact_email, v_ref.contact_phone, 'confirmed', 'free_agents',
        v_attested
      ) returning id into v_team_id;
    exception when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint = 'teams_tournament_name_idx' then
        raise exception 'TEAM_NAME_TAKEN' using errcode = 'P0001';
      end if;
      raise;
    end;

    insert into public.players (
      team_id, last_name, first_name, birth_date, gender, street_number, street,
      postal_code, city, ban_id, parental_consent, image_consent, affiliation, licence_number,
      longitude, latitude, insee_code, in_qpv, qpv_code, in_frr
    )
    select
      v_team_id, a.last_name, a.first_name, a.birth_date, a.gender, a.street_number, a.street,
      a.postal_code, a.city, a.ban_id, a.parental_consent, a.image_consent, a.affiliation, a.licence_number,
      a.longitude, a.latitude, a.insee_code, a.in_qpv, a.qpv_code, a.in_frr
    from public.free_agents a
    where a.id = any (v_members)
    order by a.created_at, a.id;

    update public.free_agents set status = 'assigned', team_id = v_team_id where id = any (v_members);

    -- Journal : identifiants, nom d'équipe et effectif seulement.
    insert into public.audit_log (actor_id, action, entity, entity_id, details)
    values (
      auth.uid(),
      'team.created_from_free_agents',
      'team',
      v_team_id::text,
      jsonb_build_object(
        'tournament_id', p_tournament_id,
        'category_id', v_category_id,
        'name', v_name,
        'number', v_number,
        'player_count', cardinality(v_members)
      )
    );

    v_created := v_created + 1;
  end loop;

  return v_created;
end;
$$;

revoke all on function public.create_teams_from_free_agents(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.create_teams_from_free_agents(uuid, jsonb) to authenticated;
