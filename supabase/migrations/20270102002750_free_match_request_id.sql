-- Module 10 : rencontre libre créée une seule fois par envoi. La table envoie un identifiant de
-- demande (gardé d'un essai à l'autre pour la même sélection) ; un nouvel essai avec le même
-- identifiant renvoie la rencontre déjà créée au lieu d'en créer une seconde. Sans identifiant
-- (null), comportement inchangé.

alter table public.matches add column request_id uuid;
alter table public.matches
  add constraint matches_request_id_key unique (tournament_id, request_id);

-- Signature étendue (p_request_id, facultatif) : l'ancienne fonction à 4 paramètres est remplacée.
drop function public.create_free_match(uuid, uuid, uuid, uuid[]);

-- Reprise de 20261225001400, avec le rejeu par identifiant de demande.
create function public.create_free_match(
  p_tournament_id uuid,
  p_break_id uuid,
  p_workshop_id uuid,
  p_team_ids uuid[],
  p_request_id uuid default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_n int := coalesce(cardinality(p_team_ids), 0);
  v_groups uuid[];
  v_match_id uuid;
begin
  if not public._can_score_table(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  perform 1 from public.tournaments t where t.id = p_tournament_id for share;
  if not public._results_open(p_tournament_id) then
    raise exception 'RESULTS_CLOSED' using errcode = 'P0001';
  end if;

  -- Rejeu (réponse perdue puis nouvel essai) : la rencontre créée par le premier envoi.
  if p_request_id is not null then
    select m.id into v_match_id from public.matches m
    where m.tournament_id = p_tournament_id and m.request_id = p_request_id;
    if found then
      return v_match_id;
    end if;
  end if;

  if not exists (
    select 1 from public.schedule_breaks sb
    where sb.id = p_break_id
      and sb.tournament_id = p_tournament_id
      and sb.kind = 'rupture'
      and sb.rupture_format = 'free'
      and sb.workshop_id = p_workshop_id
  ) then
    raise exception 'FREE_MATCH_INVALID' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.workshops w where w.id = p_workshop_id and w.closed_at is not null) then
    raise exception 'WORKSHOP_CLOSED' using errcode = 'P0001';
  end if;

  -- Équipes : distinctes, du tournoi, confirmées ou présentes, d'un seul groupe.
  select array_agg(distinct c.play_group_id) into v_groups
  from unnest(p_team_ids) as u(id)
  join public.teams tm on tm.id = u.id
  join public.tournament_categories c on c.id = tm.category_id
  where tm.tournament_id = p_tournament_id and tm.status in ('confirmed', 'present');
  if v_n not between 1 and 64
     or (select count(distinct u.id) from unnest(p_team_ids) as u(id)) <> v_n
     or (
       select count(*) from unnest(p_team_ids) as u(id)
       join public.teams tm on tm.id = u.id
       where tm.tournament_id = p_tournament_id and tm.status in ('confirmed', 'present')
     ) <> v_n
     or cardinality(v_groups) <> 1 then
    raise exception 'FREE_MATCH_INVALID' using errcode = 'P0001';
  end if;

  insert into public.matches (
    tournament_id, phase, round, break_id, workshop_id, category_id, play_group_id, request_id
  )
  values (
    p_tournament_id, 'rupture', null, p_break_id, p_workshop_id,
    public._group_category(v_groups[1]), v_groups[1], p_request_id
  )
  on conflict (tournament_id, request_id) do nothing
  returning id into v_match_id;
  if v_match_id is null then
    -- Envoi concurrent avec le même identifiant : la rencontre déjà créée.
    select m.id into v_match_id from public.matches m
    where m.tournament_id = p_tournament_id and m.request_id = p_request_id;
    return v_match_id;
  end if;
  insert into public.match_teams (match_id, team_id, position)
  select v_match_id, u.id, u.ord::int from unnest(p_team_ids) with ordinality as u(id, ord);

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    v_uid, 'match.free_created', 'match', v_match_id::text,
    jsonb_build_object(
      'tournament_id', p_tournament_id, 'match_id', v_match_id, 'break_id', p_break_id,
      'team_ids', to_jsonb(p_team_ids)
    )
  );
  return v_match_id;
end;
$$;

revoke all on function public.create_free_match(uuid, uuid, uuid, uuid[], uuid) from public, anon, authenticated, service_role;
grant execute on function public.create_free_match(uuid, uuid, uuid, uuid[], uuid) to authenticated;
