-- Plan du site : image du tournoi (stockage public), position des ateliers sur le plan,
-- lecture publique. Le plan n'est PAS recopié par duplicate_tournament (volontairement inchangée).

alter table public.tournaments add column site_plan_path text;

alter table public.workshops
  add column plan_x numeric,
  add column plan_y numeric,
  add constraint workshops_plan_position_check check (
    (plan_x is null and plan_y is null)
    or (plan_x is not null and plan_y is not null and plan_x between 0 and 1 and plan_y between 0 and 1)
  );

-- Le chemin de l'image est public (le bucket l'est) : lecture anon de la colonne.
grant select (site_plan_path) on public.tournaments to anon;

-- ---------------------------------------------------------------------------
-- Identifiant de tournoi tiré d'un chemin d'objet (null si mal formé, jamais d'erreur de cast)
-- ---------------------------------------------------------------------------

create function public.storage_tournament_id(name text) returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then split_part(name, '/', 1)::uuid
    else null
  end;
$$;

-- ---------------------------------------------------------------------------
-- Bucket public « tournament-assets » (le schéma `storage` n'existe que sur Supabase)
-- ---------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('tournament-assets', 'tournament-assets', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
    on conflict (id) do nothing;

    create policy tournament_assets_select on storage.objects
      for select to anon, authenticated
      using (bucket_id = 'tournament-assets');

    create policy tournament_assets_insert on storage.objects
      for insert to authenticated
      with check (
        bucket_id = 'tournament-assets'
        and public.can_manage_tournament(public.storage_tournament_id(name))
      );

    create policy tournament_assets_update on storage.objects
      for update to authenticated
      using (
        bucket_id = 'tournament-assets'
        and public.can_manage_tournament(public.storage_tournament_id(name))
      )
      with check (
        bucket_id = 'tournament-assets'
        and public.can_manage_tournament(public.storage_tournament_id(name))
      );

    create policy tournament_assets_delete on storage.objects
      for delete to authenticated
      using (
        bucket_id = 'tournament-assets'
        and public.can_manage_tournament(public.storage_tournament_id(name))
      );
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Écritures
-- ---------------------------------------------------------------------------

create function public.set_workshop_plan_position(p_workshop_id uuid, p_x numeric, p_y numeric) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tournament uuid;
begin
  select w.tournament_id into v_tournament from public.workshops w where w.id = p_workshop_id;
  if auth.uid() is null or v_tournament is null or not public.can_manage_tournament(v_tournament) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if (p_x is null) <> (p_y is null)
     or (p_x is not null and (p_x not between 0 and 1 or p_y not between 0 and 1)) then
    raise exception 'PLAN_POSITION_INVALID' using errcode = 'P0001';
  end if;

  update public.workshops set plan_x = p_x, plan_y = p_y where id = p_workshop_id;

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (auth.uid(), 'site_plan.updated', 'tournament', v_tournament::text,
    jsonb_build_object('tournament_id', v_tournament, 'workshop_id', p_workshop_id));
end;
$$;

create function public.set_site_plan(p_tournament_id uuid, p_path text) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or p_tournament_id is null or not public.can_manage_tournament(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_path is not null and (
    p_path not like p_tournament_id::text || '/%' or length(p_path) > 300
  ) then
    raise exception 'SITE_PLAN_PATH_INVALID' using errcode = 'P0001';
  end if;

  update public.tournaments set site_plan_path = p_path where id = p_tournament_id;

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (auth.uid(), 'site_plan.updated', 'tournament', p_tournament_id::text,
    jsonb_build_object('tournament_id', p_tournament_id));
end;
$$;

-- ---------------------------------------------------------------------------
-- Lecture publique (tournoi non brouillon) : aucune autre colonne d'atelier
-- ---------------------------------------------------------------------------

create function public.public_site_plan(p_slug text) returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'name', t.name,
    -- Lieu et dates : en-tête des PDF publics (lecture publique sans accès direct à la table).
    'location', t.location,
    'startsOn', t.starts_on,
    'endsOn', t.ends_on,
    'imagePath', t.site_plan_path,
    'markers', coalesce((
      select jsonb_agg(
        jsonb_build_object('workshopId', n.id, 'number', n.number, 'label', n.label,
          'locationLabel', n.location_label, 'x', n.plan_x, 'y', n.plan_y)
        order by n.number)
      from (
        -- Numéro = rang parmi TOUS les ateliers du tournoi (sort_order, id), comme l'éditeur.
        select w.id, w.label, w.location_label, w.plan_x, w.plan_y,
          row_number() over (order by w.sort_order, w.id) as number
        from public.workshops w
        where w.tournament_id = t.id
      ) n
      where n.plan_x is not null and n.plan_y is not null
    ), '[]'::jsonb)
  )
  from public.tournaments t
  where t.slug = p_slug and t.status <> 'draft';
$$;

-- ---------------------------------------------------------------------------
-- Droits d'exécution
-- ---------------------------------------------------------------------------

revoke all on function public.storage_tournament_id(text) from public, anon, authenticated, service_role;
revoke all on function public.set_workshop_plan_position(uuid, numeric, numeric) from public, anon, authenticated, service_role;
revoke all on function public.set_site_plan(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.public_site_plan(text) from public, anon, authenticated, service_role;

-- Évaluée dans les politiques storage (rôles anon / authenticated).
grant execute on function public.storage_tournament_id(text) to anon, authenticated, service_role;
grant execute on function public.set_workshop_plan_position(uuid, numeric, numeric) to authenticated;
grant execute on function public.set_site_plan(uuid, text) to authenticated;
grant execute on function public.public_site_plan(text) to anon, authenticated;
