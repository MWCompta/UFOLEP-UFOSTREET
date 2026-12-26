-- Plan du site : même contrôle de chemin que les visuels du tournoi (20261229002400).
-- La politique tournaments_update permet au chargé d'écrire site_plan_path sans passer par
-- set_site_plan : la contrainte refuse alors tout chemin hors du dossier « <id>/… », avec « .. »
-- ou de plus de 300 caractères (écrite en ligne, comme les autres : une contrainte ne peut pas
-- appeler _tournament_asset_path_ok, dont l'exécution est retirée à authenticated).

alter table public.tournaments
  add constraint tournaments_site_plan_path_check check (
    site_plan_path is null or (
      site_plan_path like id::text || '/_%'
      and position('..' in site_plan_path) = 0
      and length(site_plan_path) <= 300
    )
  );

-- set_site_plan applique la même règle avant d'écrire, pour garder son message SITE_PLAN_PATH_INVALID.
create or replace function public.set_site_plan(p_tournament_id uuid, p_path text) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or p_tournament_id is null or not public.can_manage_tournament(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_path is not null and (
    p_path not like p_tournament_id::text || '/_%'
    or position('..' in p_path) > 0
    or length(p_path) > 300
  ) then
    raise exception 'SITE_PLAN_PATH_INVALID' using errcode = 'P0001';
  end if;

  update public.tournaments set site_plan_path = p_path where id = p_tournament_id;

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (auth.uid(), 'site_plan.updated', 'tournament', p_tournament_id::text,
    jsonb_build_object('tournament_id', p_tournament_id));
end;
$$;
