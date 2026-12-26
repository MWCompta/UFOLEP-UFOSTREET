-- Module 7 : identité graphique (spec docs/superpowers/specs/2026-12-25-module-7-identite-graphique-design.md).
-- Logo et nom de la structure organisatrice, affiche du tournoi (image, PDF d'origine facultatif),
-- bucket « tournament-assets » ouvert aux PDF (10 Mo), suppression d'un tournoi permise tant qu'il
-- n'a pas commencé. Les migrations précédentes ne sont pas modifiées.
--
-- Les fichiers sont envoyés du navigateur vers le bucket puis enregistrés par set_tournament_structure
-- et set_tournament_poster (modèle : set_site_plan). duplicate_tournament recopie le nom de structure,
-- pas les chemins : la copie des fichiers est faite par l'action serveur.

alter table public.tournaments
  add column structure_logo_path text,
  add column structure_name text
    constraint tournaments_structure_name_check
    check (structure_name is null or char_length(structure_name) between 1 and 120),
  add column poster_image_path text,
  add column poster_pdf_path text,
  add constraint tournaments_poster_pdf_needs_image_check
    check (poster_pdf_path is null or poster_image_path is not null);

-- Même règle que _tournament_asset_path_ok (« <id>/… », sans « .. », 300 caractères au plus), écrite en
-- ligne : la politique tournaments_update permet au chargé d'écrire ces colonnes sans passer par les
-- fonctions, et une contrainte ne peut pas appeler la fonction (exécution retirée à authenticated).
alter table public.tournaments
  add constraint tournaments_structure_logo_path_check check (
    structure_logo_path is null or (
      structure_logo_path like id::text || '/_%'
      and position('..' in structure_logo_path) = 0
      and length(structure_logo_path) <= 300
    )
  ),
  add constraint tournaments_poster_image_path_check check (
    poster_image_path is null or (
      poster_image_path like id::text || '/_%'
      and position('..' in poster_image_path) = 0
      and length(poster_image_path) <= 300
    )
  ),
  add constraint tournaments_poster_pdf_path_check check (
    poster_pdf_path is null or (
      poster_pdf_path like id::text || '/_%'
      and position('..' in poster_pdf_path) = 0
      and length(poster_pdf_path) <= 300
    )
  );

-- Bandeau et affiche des pages publiques : lecture anon des colonnes (le bucket est public).
grant select (structure_logo_path, structure_name, poster_image_path, poster_pdf_path) on public.tournaments to anon;

-- ---------------------------------------------------------------------------
-- Bucket : PDF de l'affiche (le schéma `storage` n'existe que sur Supabase)
-- ---------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    update storage.buckets
    set allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp', 'application/pdf'],
      file_size_limit = 10485760
    where id = 'tournament-assets';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Écritures
-- ---------------------------------------------------------------------------

-- Chemin d'objet du tournoi : « <id>/… », sans « .. », 300 caractères au plus.
create function public._tournament_asset_path_ok(p_tournament_id uuid, p_path text) returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_path is null or (
    p_path like p_tournament_id::text || '/_%'
    and position('..' in p_path) = 0
    and length(p_path) <= 300
  );
$$;

create function public.set_tournament_structure(p_tournament_id uuid, p_logo_path text, p_name text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  if auth.uid() is null or p_tournament_id is null or not public.can_manage_tournament(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select t.status into v_status from public.tournaments t where t.id = p_tournament_id;
  if not found then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_status = 'archived' then
    raise exception 'TOURNAMENT_ARCHIVED' using errcode = 'P0001';
  end if;
  if not public._tournament_asset_path_ok(p_tournament_id, p_logo_path) then
    raise exception 'INVALID_PATH' using errcode = 'P0001';
  end if;

  update public.tournaments
  set structure_logo_path = p_logo_path, structure_name = nullif(btrim(p_name), '')
  where id = p_tournament_id;

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (auth.uid(), 'tournament.structure_updated', 'tournament', p_tournament_id::text,
    jsonb_build_object('tournament_id', p_tournament_id));
end;
$$;

create function public.set_tournament_poster(p_tournament_id uuid, p_image_path text, p_pdf_path text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  if auth.uid() is null or p_tournament_id is null or not public.can_manage_tournament(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select t.status into v_status from public.tournaments t where t.id = p_tournament_id;
  if not found then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_status = 'archived' then
    raise exception 'TOURNAMENT_ARCHIVED' using errcode = 'P0001';
  end if;
  if not public._tournament_asset_path_ok(p_tournament_id, p_image_path)
     or not public._tournament_asset_path_ok(p_tournament_id, p_pdf_path) then
    raise exception 'INVALID_PATH' using errcode = 'P0001';
  end if;

  -- PDF sans image : refusé par tournaments_poster_pdf_needs_image_check.
  update public.tournaments
  set poster_image_path = p_image_path, poster_pdf_path = p_pdf_path
  where id = p_tournament_id;

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (auth.uid(), 'tournament.poster_updated', 'tournament', p_tournament_id::text,
    jsonb_build_object('tournament_id', p_tournament_id));
end;
$$;

-- ---------------------------------------------------------------------------
-- Suppression : permise tant que le tournoi n'a pas commencé (redéfinie depuis 20261203000700)
-- ---------------------------------------------------------------------------

create or replace function public.tournaments_delete_guard() returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if old.status not in ('draft', 'registration_open', 'registration_closed') then
    raise exception 'TOURNAMENT_STARTED' using errcode = 'P0001';
  end if;
  return old;
end;
$$;
revoke execute on function public.tournaments_delete_guard() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- duplicate_tournament : recopie aussi le nom de structure (redéfinie depuis 20261225001400 ;
-- les chemins de fichiers ne sont pas recopiés, l'action copie les fichiers puis les enregistre)
-- ---------------------------------------------------------------------------

create or replace function public.duplicate_tournament(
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
  v_new_cat uuid;
  v_map jsonb := '{}';
  v_gid uuid;
  src_cat record;
  src_group record;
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
      starts_on, ends_on, location, description, status, settings, finals, created_by,
      structure_name
    ) values (
      v_src.committee_id, v_src.program_id, v_season_id, p_slug, p_name, v_src.event_type,
      p_starts_on, p_ends_on, v_src.location, v_src.description, 'draft',
      v_settings, v_src.finals, v_uid,
      v_src.structure_name
    ) returning id into v_new_id;
  exception when unique_violation then
    -- Course avec une création concurrente du même slug.
    raise exception 'SLUG_TAKEN' using errcode = 'P0001';
  end;

  -- Catégories (chacune reçoit son groupe seul), puis groupes fusionnés de la source.
  for src_cat in
    select * from public.tournament_categories tc where tc.tournament_id = p_source_id order by tc.sort_order, tc.id
  loop
    insert into public.tournament_categories (
      tournament_id, label, birth_year_min, birth_year_max, gender_rule, sort_order
    ) values (
      v_new_id, src_cat.label, src_cat.birth_year_min, src_cat.birth_year_max, src_cat.gender_rule, src_cat.sort_order
    )
    returning id into v_new_cat;
    v_map := v_map || jsonb_build_object(src_cat.id::text, v_new_cat);
  end loop;

  for src_group in
    select pg.finals_merged, array_agg(tc.id) as cats
    from public.play_groups pg
    join public.tournament_categories tc on tc.play_group_id = pg.id
    where pg.tournament_id = p_source_id
    group by pg.id, pg.finals_merged
    having count(*) > 1
  loop
    v_gid := gen_random_uuid();
    insert into public.play_groups (id, tournament_id, finals_merged) values (v_gid, v_new_id, src_group.finals_merged);
    update public.tournament_categories set play_group_id = v_gid
    where id in (select (v_map ->> u.id::text)::uuid from unnest(src_group.cats) u(id));
  end loop;
  delete from public.play_groups pg
  where pg.tournament_id = v_new_id
    and not exists (select 1 from public.tournament_categories tc where tc.play_group_id = pg.id);

  -- Seuls les ateliers dont l'activité est encore disponible pour le tournoi.
  insert into public.workshops (
    tournament_id, activity_id, label, location_label, educators, rule,
    duration_minutes, sort_order, in_rotation
  )
  select v_new_id, w.activity_id, w.label, w.location_label, w.educators, w.rule,
    w.duration_minutes, w.sort_order, w.in_rotation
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

-- ---------------------------------------------------------------------------
-- Droits d'exécution
-- ---------------------------------------------------------------------------

revoke all on function public._tournament_asset_path_ok(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.set_tournament_structure(uuid, text, text) from public, anon, authenticated, service_role;
revoke all on function public.set_tournament_poster(uuid, text, text) from public, anon, authenticated, service_role;

grant execute on function public.set_tournament_structure(uuid, text, text) to authenticated;
grant execute on function public.set_tournament_poster(uuid, text, text) to authenticated;
