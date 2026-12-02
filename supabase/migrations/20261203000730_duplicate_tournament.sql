-- Duplication d'un tournoi : copie la configuration (réglages, phase finale, type,
-- lieu, description), les catégories et les ateliers. Ni équipes, ni joueur·ses,
-- ni jetons staff. La copie est un brouillon de la saison courante, au nom du
-- chargé qui duplique. Dans la copie, la date limite d'inscription (closesAt, en
-- général passée) est remise à null et les indicateurs « configuré » (configured)
-- à false : le chargé repasse par chaque onglet. Le reste des réglages est conservé.
--
-- Ateliers : un atelier dont l'activité n'est plus disponible (archivée, etc.)
-- n'est pas copié (le garde-fou workshops_check_activity refuserait l'insertion) :
-- la duplication réussit avec un atelier de moins plutôt que d'échouer.

create function public.duplicate_tournament(
  p_source_id uuid,
  p_name text,
  p_starts_on date,
  p_ends_on date,
  p_slug text
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_src public.tournaments;
  v_settings jsonb;
  v_configured jsonb;
  v_season_id uuid;
  v_new_id uuid;
begin
  -- Tournoi inconnu et absence de droits renvoient le même code.
  if v_uid is null or p_source_id is null
     or not public.can_manage_tournament(p_source_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  select * into v_src from public.tournaments t where t.id = p_source_id;
  if not found then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  if p_name is null or char_length(p_name) not between 3 and 120
     or p_starts_on is null or p_ends_on is null or p_ends_on < p_starts_on then
    raise exception 'INVALID_TOURNAMENT' using errcode = 'P0001';
  end if;

  if p_slug is null or p_slug !~ '^[a-z0-9-]{3,80}$' then
    raise exception 'INVALID_SLUG' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.tournaments t where t.slug = p_slug) then
    raise exception 'SLUG_TAKEN' using errcode = 'P0001';
  end if;

  select s.id into v_season_id from public.seasons s where s.is_current;
  if v_season_id is null then
    raise exception 'INVALID_TOURNAMENT' using errcode = 'P0001';
  end if;

  v_settings := v_src.settings;
  if jsonb_typeof(v_settings -> 'registration') = 'object' then
    v_settings := jsonb_set(v_settings, '{registration,closesAt}', 'null'::jsonb);
  end if;
  if jsonb_typeof(v_settings -> 'configured') = 'object' then
    select coalesce(jsonb_object_agg(c.key, false), '{}'::jsonb) into v_configured
    from jsonb_each(v_settings -> 'configured') c;
    v_settings := jsonb_set(v_settings, '{configured}', v_configured);
  end if;

  begin
    insert into public.tournaments (
      committee_id, program_id, season_id, slug, name, event_type,
      starts_on, ends_on, location, description, status, settings, finals, created_by
    ) values (
      v_src.committee_id, v_src.program_id, v_season_id, p_slug, p_name, v_src.event_type,
      p_starts_on, p_ends_on, v_src.location, v_src.description, 'draft',
      v_settings, v_src.finals, v_uid
    ) returning id into v_new_id;
  exception when unique_violation then
    -- Course avec une création concurrente du même slug.
    raise exception 'SLUG_TAKEN' using errcode = 'P0001';
  end;

  insert into public.tournament_categories (
    tournament_id, label, birth_year_min, birth_year_max, gender_rule, sort_order
  )
  select v_new_id, c.label, c.birth_year_min, c.birth_year_max, c.gender_rule, c.sort_order
  from public.tournament_categories c
  where c.tournament_id = p_source_id;

  -- Seuls les ateliers dont l'activité est encore disponible pour le tournoi.
  insert into public.workshops (
    tournament_id, activity_id, label, location_label, educators, rule,
    duration_minutes, sort_order
  )
  select v_new_id, w.activity_id, w.label, w.location_label, w.educators, w.rule,
    w.duration_minutes, w.sort_order
  from public.workshops w
  join public.activities a on a.id = w.activity_id
  where w.tournament_id = p_source_id
    and a.program_id = v_src.program_id
    and not a.is_archived
    and (a.committee_id is null or a.committee_id = v_src.committee_id);

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (v_uid, 'tournament.duplicated', 'tournament', v_new_id::text,
    jsonb_build_object('source_id', p_source_id, 'tournament_id', v_new_id));

  return v_new_id;
end;
$$;
revoke all on function public.duplicate_tournament(uuid, text, date, date, text)
  from public, anon, authenticated, service_role;
grant execute on function public.duplicate_tournament(uuid, text, date, date, text)
  to authenticated;
