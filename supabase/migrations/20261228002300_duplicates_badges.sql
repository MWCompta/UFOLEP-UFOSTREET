-- Module 6c : personnes en double possible et badges de fidélité (spec
-- docs/superpowers/specs/2026-12-24-module-6c-archivage-saison-design.md, § 6.4 et § 6.5). Les migrations
-- jusqu'à 20261227001900 sont en production : rien n'y est modifié.
--
-- Paires proposées entre deux fiches players de tournois différents du même dispositif, les deux
-- dans la saison et le périmètre (tournois non brouillons, équipes non refusées), de clés
-- différentes et n'appartenant pas déjà à la même personne, sans décision prise entre leurs clés :
--   (a) même date de naissance, nom + prénom normalisés à 1 ou 2 lettres d'écart (levenshtein) ;
--   (b) mêmes nom + prénom normalisés, date différente d'un seul chiffre (AAAAMMJJ) ou jour et mois
--       inversés.
-- Comparaisons limitées aux groupes de même date (a) ou de mêmes noms (b), jamais toutes les
-- fiches entre elles. Une décision (table person_links) porte sur deux fiches mais vaut pour leurs
-- clés : toutes les fiches de mêmes clés sont réglées. Les fiches ne sont jamais modifiées.

-- ---------------------------------------------------------------------------
-- Accès
-- ---------------------------------------------------------------------------

-- Même règle que season_stats : architecte, ou responsable / chargé·e du comité demandé.
create function public._season_scope_allowed(p_season_id uuid, p_committee_id uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and p_season_id is not null
    and (
      public.is_architect()
      or (p_committee_id is not null and public.has_committee_role(
        p_committee_id, array['committee_manager', 'tournament_manager']::public.app_role[]
      ))
    );
$$;

-- Fiche visible : architecte, ou tournoi de la fiche dans un comité de l'utilisateur.
create function public._can_see_player(p_player_id uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and exists (
    select 1
    from public.players p
    join public.teams tm on tm.id = p.team_id
    join public.tournaments t on t.id = tm.tournament_id
    where p.id = p_player_id
      and (
        public.is_architect()
        or public.has_committee_role(
          t.committee_id, array['committee_manager', 'tournament_manager']::public.app_role[]
        )
      )
  );
$$;

-- Fiches de la saison et du périmètre (null = national), hors brouillons et équipes refusées.
create function public._season_fiches(p_season_id uuid, p_committee_id uuid)
returns table (
  player_id uuid,
  tournament_id uuid,
  program_id uuid,
  name_key text,
  birth_date date,
  person_key text,
  fiche jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, t.id, t.program_id,
    public._person_name_key(p.last_name) || '|' || public._person_name_key(p.first_name),
    p.birth_date,
    public._person_key(p.last_name, p.first_name, p.birth_date),
    jsonb_build_object(
      'playerId', p.id,
      'firstName', p.first_name,
      'lastName', p.last_name,
      'birthDate', p.birth_date,
      'tournament', t.name,
      'startsOn', t.starts_on
    )
  from public.tournaments t
  join public.teams tm on tm.tournament_id = t.id and tm.status <> 'rejected'
  join public.players p on p.team_id = tm.id
  where t.season_id = p_season_id and t.status <> 'draft'
    and (p_committee_id is null or t.committee_id = p_committee_id);
$$;

-- ---------------------------------------------------------------------------
-- Paires candidates
-- ---------------------------------------------------------------------------

-- Forme : [{ a: Fiche, b: Fiche }] (Fiche = playerId, firstName, lastName, birthDate, tournament,
-- startsOn) ; a = fiche du tournoi le plus ancien. Une paire par couple de clés, 200 au plus,
-- triées par nom normalisé.
create function public.season_duplicate_candidates(p_season_id uuid, p_committee_id uuid) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if not public._season_scope_allowed(p_season_id, p_committee_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  with fiches as materialized (
    select * from public._season_fiches(p_season_id, p_committee_id)
  ),
  raw as (
    -- (a) même date, noms à 1 ou 2 lettres d'écart. levenshtein refuse plus de 255 caractères :
    -- noms comparés sur leurs 255 premiers (aucune fiche réelle n'en approche).
    select x.player_id a, y.player_id b
    from fiches x
    join fiches y on y.birth_date = x.birth_date and y.program_id = x.program_id
      and y.tournament_id <> x.tournament_id and y.player_id > x.player_id
    where y.person_key <> x.person_key
      and extensions.levenshtein(left(replace(x.name_key, '|', ' '), 255), left(replace(y.name_key, '|', ' '), 255))
        between 1 and 2
    union
    -- (b) mêmes noms, date à un chiffre d'écart ou jour et mois inversés (levenshtein sur 8
    -- caractères AAAAMMJJ : jamais au-delà de sa limite de 255).
    select x.player_id, y.player_id
    from fiches x
    join fiches y on y.name_key = x.name_key and y.program_id = x.program_id
      and y.tournament_id <> x.tournament_id and y.player_id > x.player_id
    where y.birth_date <> x.birth_date
      and (
        extensions.levenshtein(to_char(x.birth_date, 'YYYYMMDD'), to_char(y.birth_date, 'YYYYMMDD')) = 1
        or (
          extract(year from x.birth_date) = extract(year from y.birth_date)
          and extract(month from x.birth_date) = extract(day from y.birth_date)
          and extract(day from x.birth_date) = extract(month from y.birth_date)
        )
      )
  ),
  persons as materialized (
    select i.player_id, i.person_id
    from public._person_ids((select array_agg(distinct u.id) from raw r cross join lateral (values (r.a), (r.b)) u (id))) i
  ),
  pairs as (
    select distinct on (least(x.person_key, y.person_key), greatest(x.person_key, y.person_key))
      x.name_key sort_key,
      least(x.person_key, y.person_key) k1,
      greatest(x.person_key, y.person_key) k2,
      case when (x.fiche ->> 'startsOn', x.player_id::text) <= (y.fiche ->> 'startsOn', y.player_id::text)
        then x.fiche else y.fiche end fa,
      case when (x.fiche ->> 'startsOn', x.player_id::text) <= (y.fiche ->> 'startsOn', y.player_id::text)
        then y.fiche else x.fiche end fb
    from raw r
    join fiches x on x.player_id = r.a
    join fiches y on y.player_id = r.b
    join persons px on px.player_id = r.a
    join persons py on py.player_id = r.b
    where px.person_id <> py.person_id
      -- Aucune décision entre deux fiches portant ces deux clés (index players_person_key_idx).
      and not exists (
        select 1
        from public.players p1
        join public.person_links l on p1.id in (l.player_a, l.player_b)
        join public.players p2 on p2.id = case when l.player_a = p1.id then l.player_b else l.player_a end
        where public._person_key(p1.last_name, p1.first_name, p1.birth_date) = x.person_key
          and public._person_key(p2.last_name, p2.first_name, p2.birth_date) = y.person_key
      )
    order by least(x.person_key, y.person_key), greatest(x.person_key, y.person_key),
      greatest(x.fiche ->> 'startsOn', y.fiche ->> 'startsOn') desc, x.player_id, y.player_id
  ),
  limited as (
    select * from pairs order by sort_key, k1, k2 limit 200
  )
  select coalesce(jsonb_agg(jsonb_build_object('a', l.fa, 'b', l.fb) order by l.sort_key, l.k1, l.k2), '[]'::jsonb)
  into v_result
  from limited l;

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Décisions
-- ---------------------------------------------------------------------------

-- Toute personne qui voit les deux fiches décide ; nouvelle décision sur la paire = remplacement.
create function public.decide_person_pair(p_player_a uuid, p_player_b uuid, p_same boolean) returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_player_a is null or p_player_b is null or p_same is null or p_player_a = p_player_b
     or not public._can_see_player(p_player_a) or not public._can_see_player(p_player_b) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  insert into public.person_links (player_a, player_b, same, decided_by, decided_at)
  values (least(p_player_a, p_player_b), greatest(p_player_a, p_player_b), p_same, auth.uid(), now())
  on conflict (player_a, player_b) do update
    set same = excluded.same, decided_by = excluded.decided_by, decided_at = excluded.decided_at;
end;
$$;

create function public.undo_person_pair(p_player_a uuid, p_player_b uuid) returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_player_a is null or p_player_b is null
     or not public._can_see_player(p_player_a) or not public._can_see_player(p_player_b) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  -- Toutes les décisions entre deux fiches portant ces deux clés : la paire redevient candidate.
  delete from public.person_links l
  using public.players pa, public.players pb,
    (select public._person_key(p.last_name, p.first_name, p.birth_date) k
      from public.players p where p.id = p_player_a) ka,
    (select public._person_key(p.last_name, p.first_name, p.birth_date) k
      from public.players p where p.id = p_player_b) kb
  where pa.id = l.player_a and pb.id = l.player_b
    and ka.k <> kb.k
    and least(public._person_key(pa.last_name, pa.first_name, pa.birth_date),
        public._person_key(pb.last_name, pb.first_name, pb.birth_date)) = least(ka.k, kb.k)
    and greatest(public._person_key(pa.last_name, pa.first_name, pa.birth_date),
        public._person_key(pb.last_name, pb.first_name, pb.birth_date)) = greatest(ka.k, kb.k);
end;
$$;

-- Décisions qui touchent la saison et le périmètre : liens dont les deux clés (nom + prénom + date)
-- se retrouvent chacune sur une fiche du périmètre, quel que soit l'endroit où la décision a été
-- prise. Une entrée par couple de clés, montrée avec des fiches du périmètre seulement (pour chaque
-- clé, celle du tournoi le plus ancien) ; undo_person_pair sur ces deux fiches annule la décision.
-- Forme : [{ a: Fiche, b: Fiche, same, decidedAt }] ; a = fiche du tournoi le plus ancien ;
-- same = vrai si un lien « même personne » existe (effet sur _person_ids) ; decidedAt = décision la
-- plus récente ; plus récentes d'abord.
create function public.season_person_decisions(p_season_id uuid, p_committee_id uuid) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if not public._season_scope_allowed(p_season_id, p_committee_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  with reps as materialized (
    select distinct on (f.person_key) f.person_key, f.player_id, f.fiche
    from public._season_fiches(p_season_id, p_committee_id) f
    order by f.person_key, f.fiche ->> 'startsOn', f.player_id
  ),
  couples as (
    select least(k.ka, k.kb) k1, greatest(k.ka, k.kb) k2, bool_or(l.same) same, max(l.decided_at) decided_at
    from public.person_links l
    join public.players pa on pa.id = l.player_a
    join public.players pb on pb.id = l.player_b
    cross join lateral (
      select public._person_key(pa.last_name, pa.first_name, pa.birth_date) ka,
        public._person_key(pb.last_name, pb.first_name, pb.birth_date) kb
    ) k
    where k.ka <> k.kb
    group by 1, 2
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'a', case when (x.fiche ->> 'startsOn', x.player_id::text) <= (y.fiche ->> 'startsOn', y.player_id::text)
        then x.fiche else y.fiche end,
      'b', case when (x.fiche ->> 'startsOn', x.player_id::text) <= (y.fiche ->> 'startsOn', y.player_id::text)
        then y.fiche else x.fiche end,
      'same', c.same,
      'decidedAt', c.decided_at
    ) order by c.decided_at desc, c.k1, c.k2), '[]'::jsonb)
  into v_result
  from couples c
  join reps x on x.person_key = c.k1
  join reps y on y.person_key = c.k2;

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Droits d'exécution
-- ---------------------------------------------------------------------------

revoke all on function public._season_scope_allowed(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public._can_see_player(uuid) from public, anon, authenticated, service_role;
revoke all on function public._season_fiches(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.season_duplicate_candidates(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.decide_person_pair(uuid, uuid, boolean) from public, anon, authenticated, service_role;
revoke all on function public.undo_person_pair(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.season_person_decisions(uuid, uuid) from public, anon, authenticated, service_role;

grant execute on function public.season_duplicate_candidates(uuid, uuid) to authenticated;
grant execute on function public.decide_person_pair(uuid, uuid, boolean) to authenticated;
grant execute on function public.undo_person_pair(uuid, uuid) to authenticated;
grant execute on function public.season_person_decisions(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Badges de fidélité (spec § 6.5)
-- ---------------------------------------------------------------------------

-- Pour chaque joueur·se des équipes du tournoi (tous statuts) : previous = nombre de tournois
-- distincts du même dispositif, terminés ou archivés, finis avant le début du tournoi courant
-- (toutes saisons, tous comités), où la même personne était dans une équipe présente ;
-- otherCommittee = au moins un de ces tournois d'un autre comité. Même personne que _person_ids :
-- composante des clés égales et des liens same = true, parcourue ici à partir des seules clés du
-- tournoi, puis fiches passées retrouvées par clé (index players_person_key_idx). Réservé à ceux
-- qui gèrent le tournoi ; aucune donnée des tournois passés n'est renvoyée, seulement des totaux.
-- Forme : [{ playerId, previous, otherCommittee }].
create function public.tournament_player_badges(p_tournament_id uuid) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tournament public.tournaments;
  v_result jsonb;
begin
  if auth.uid() is null or p_tournament_id is null or not public.can_manage_tournament(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v_tournament from public.tournaments t where t.id = p_tournament_id;
  if not found then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  with recursive
  roster as materialized (
    select p.id player_id, public._person_key(p.last_name, p.first_name, p.birth_date) k
    from public.teams tm
    join public.players p on p.team_id = tm.id
    where tm.tournament_id = p_tournament_id
  ),
  linked as (
    select public._person_key(pa.last_name, pa.first_name, pa.birth_date) a,
      public._person_key(pb.last_name, pb.first_name, pb.birth_date) b
    from public.person_links l
    join public.players pa on pa.id = l.player_a
    join public.players pb on pb.id = l.player_b
    where l.same
  ),
  edges as (
    select a, b from linked where a <> b
    union
    select b, a from linked where a <> b
  ),
  -- Même parcours que public._person_ids (20261228002200_season.sql), départ limité aux clés du
  -- tournoi : toute modification de la règle « même personne » se reporte dans les deux.
  walk (start, k) as (
    select distinct r.k, r.k from roster r
    union
    select w.start, e.b from walk w join edges e on e.a = w.k
  ),
  past as (
    select w.start, count(distinct t.id)::int previous, bool_or(t.committee_id <> v_tournament.committee_id) other
    from walk w
    join public.players p on public._person_key(p.last_name, p.first_name, p.birth_date) = w.k
    join public.teams tm on tm.id = p.team_id and tm.status = 'present'
    join public.tournaments t on t.id = tm.tournament_id
    where t.id <> v_tournament.id
      and t.program_id = v_tournament.program_id
      and t.status in ('finished', 'archived')
      and t.ends_on < v_tournament.starts_on
    group by w.start
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'playerId', r.player_id,
      'previous', coalesce(x.previous, 0),
      'otherCommittee', coalesce(x.other, false)
    ) order by r.player_id), '[]'::jsonb)
  into v_result
  from roster r
  left join past x on x.start = r.k;

  return v_result;
end;
$$;

revoke all on function public.tournament_player_badges(uuid) from public, anon, authenticated, service_role;
grant execute on function public.tournament_player_badges(uuid) to authenticated;
