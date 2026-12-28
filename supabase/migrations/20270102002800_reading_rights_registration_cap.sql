-- Module 10 : droits de lecture de deux colonnes et plafond d'inscriptions par tournoi.
--
-- 1. workshops.educators (prénoms des éducateur·rices) et tournaments.created_by (profil
--    de l'auteur) ne sont plus lus en direct par le rôle authenticated (qui couvre aussi
--    les sessions anonymes). Les prénoms sont servis aux personnes du tournoi (chargé·e,
--    architecte, staff rattaché) par workshop_educators ; l'écriture est inchangée.
-- 2. check_registration_rate : en plus de la limite par adresse (5 sur 10 minutes), au
--    plus 60 inscriptions par tournoi sur une heure glissante, toutes adresses confondues
--    (REGISTRATION_BURST au-delà).

-- ---------------------------------------------------------------------------
-- Droits de lecture colonne par colonne
-- ---------------------------------------------------------------------------

-- Ateliers : redéfinit la lecture de 20261213001100_live.sql (tout sauf closed_reason et
-- educators). Une colonne ajoutée plus tard à workshops doit être ajoutée ici
-- (tests/db/grants.test.ts).
revoke select on public.workshops from authenticated;
grant select (
  id, tournament_id, activity_id, label, location_label, rule, duration_minutes,
  sort_order, in_rotation, plan_x, plan_y, closed_at
) on public.workshops to authenticated;

-- Tournois : tout sauf created_by (lu par les fonctions du serveur seulement). Écriture de
-- table inchangée (insert / update / delete, filtrés par la RLS et les déclencheurs).
-- Une colonne ajoutée plus tard à tournaments doit être ajoutée ici (tests/db/grants.test.ts).
revoke select on public.tournaments from authenticated;
grant select (
  id, committee_id, program_id, season_id, slug, name, event_type, starts_on, ends_on,
  location, description, status, settings, finals, created_at, site_plan_path,
  structure_logo_path, structure_name, poster_image_path, poster_pdf_path
) on public.tournaments to authenticated;

-- ---------------------------------------------------------------------------
-- Prénoms des éducateur·rices : personnes du tournoi seulement
-- ---------------------------------------------------------------------------

-- Autorisé au·à la chargé·e du tournoi (ou à l'architecte) et à un accès staff actif de ce
-- tournoi, quel que soit son rôle. Sinon FORBIDDEN.
create function public.workshop_educators(p_tournament_id uuid)
returns table (workshop_id uuid, educators text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null
     or not (
       public.can_manage_tournament(p_tournament_id)
       or public.is_tournament_staff(p_tournament_id, array['scorer', 'scorekeeper', 'reception'])
     ) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return query
    select w.id, w.educators
    from public.workshops w
    where w.tournament_id = p_tournament_id
    order by w.sort_order, w.id;
end;
$$;
revoke all on function public.workshop_educators(uuid) from public, anon, authenticated, service_role;
grant execute on function public.workshop_educators(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Plafond d'inscriptions par tournoi
-- ---------------------------------------------------------------------------

create index registration_attempts_slug_idx
  on public.registration_attempts (slug, created_at);

-- Vérifie les limites et, si aucune n'est atteinte, enregistre la tentative :
-- - par empreinte d'adresse et par tournoi : false (rien enregistré) à partir de
--   5 tentatives sur 10 minutes ;
-- - par tournoi, toutes adresses confondues : REGISTRATION_BURST (rien enregistré) à
--   partir de 60 tentatives sur une heure glissante.
-- L'empreinte d'une adresse IPv6 couvre son /64 (calculée côté serveur, client-ip.ts).
-- Tournoi inconnu ou en brouillon : REGISTRATION_CLOSED, rien n'est enregistré.
-- Purge les tentatives de plus d'un jour. Appelée par le serveur uniquement.
create or replace function public.check_registration_rate(p_ip_hash text, p_slug text) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  if p_ip_hash is null or char_length(p_ip_hash) not between 1 and 128
     or p_slug is null or char_length(p_slug) not between 1 and 80 then
    raise exception 'INVALID_FORM' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.tournaments t where t.slug = p_slug and t.status <> 'draft'
  ) then
    raise exception 'REGISTRATION_CLOSED' using errcode = 'P0001';
  end if;
  delete from public.registration_attempts where created_at < now() - interval '1 day';
  -- Appels concurrents sur un même tournoi : sérialisés (les deux comptes restent exacts).
  perform pg_advisory_xact_lock(hashtextextended('registration_rate|' || p_slug, 0));
  select count(*) into v_count from public.registration_attempts a
  where a.ip_hash = p_ip_hash and a.slug = p_slug
    and a.created_at > now() - interval '10 minutes';
  if v_count >= 5 then
    return false;
  end if;
  select count(*) into v_count from public.registration_attempts a
  where a.slug = p_slug and a.created_at > now() - interval '1 hour';
  if v_count >= 60 then
    raise exception 'REGISTRATION_BURST' using errcode = 'P0001';
  end if;
  insert into public.registration_attempts (ip_hash, slug) values (p_ip_hash, p_slug);
  return true;
end;
$$;
revoke all on function public.check_registration_rate(text, text) from public, anon, authenticated, service_role;
grant execute on function public.check_registration_rate(text, text) to service_role;
