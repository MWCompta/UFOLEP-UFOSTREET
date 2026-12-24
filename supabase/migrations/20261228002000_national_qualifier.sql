-- Module 6c : option « tournoi qualifiant pour la finale nationale » (spec
-- docs/superpowers/specs/2026-12-24-module-6c-archivage-saison-design.md, § 6.1). Les migrations
-- jusqu'à 20261227001900 sont en production : rien n'y est modifié.
--
-- Réglage `settings.nationalQualifier` (booléen) : absent = qualifiant (tournois existants,
-- comportement inchangé). Non qualifiant : aucune qualification nationale ne peut être confirmée
-- (NOT_NATIONAL_QUALIFIER) ; le passage à « non » est refusé tant qu'une qualification est
-- confirmée (QUALIFICATIONS_EXIST). duplicate_tournament recopie déjà settings tel quel.

-- ---------------------------------------------------------------------------
-- Contrôle commun de confirm/cancel_national_qualification (dernière définition :
-- 20261226001600_closure) + refus pour un tournoi non qualifiant.
-- ---------------------------------------------------------------------------

create or replace function public._qualification_check(p_tournament_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_settings jsonb;
begin
  if auth.uid() is null or p_tournament_id is null or not public.can_manage_tournament(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select t.status, t.settings into v_status, v_settings from public.tournaments t where t.id = p_tournament_id for share;
  if v_status is distinct from 'finished' then
    raise exception 'QUALIFICATION_CLOSED' using errcode = 'P0001';
  end if;
  if v_settings ->> 'nationalQualifier' = 'false' then
    raise exception 'NOT_NATIONAL_QUALIFIER' using errcode = 'P0001';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Passage à « non qualifiant » refusé tant qu'une qualification est confirmée.
-- security definer : voit toutes les qualifications, quelle que soit la RLS de l'auteur.
-- ---------------------------------------------------------------------------

create function public.tournaments_national_qualifier_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.settings ->> 'nationalQualifier' = 'false'
     and (old.settings ->> 'nationalQualifier') is distinct from 'false'
     and exists (select 1 from public.national_qualifications q where q.tournament_id = new.id) then
    raise exception 'QUALIFICATIONS_EXIST' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.tournaments_national_qualifier_guard() from public, anon, authenticated, service_role;

create trigger tournaments_national_qualifier_guard
  before update of settings on public.tournaments
  for each row execute function public.tournaments_national_qualifier_guard();
