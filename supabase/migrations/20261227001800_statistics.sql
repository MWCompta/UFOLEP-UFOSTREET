-- Module 6b : statistiques (spec docs/superpowers/specs/2026-12-24-module-6b-statistiques-design.md,
-- § 6.2, § 6.5). Les migrations jusqu'à 20261226001600 sont en production : rien n'y est modifié.
--
-- Participation : comptes faits par la base, réponses en totaux seulement (aucun nom, prénom,
-- adresse, date de naissance ni numéro). Périmètre « participant·es » : joueur·ses des équipes
-- confirmées, présentes ou forfaits (comme l'export Participants de 6a) ; les joueur·ses libres
-- sans équipe n'y sont pas. Âge au premier jour du tournoi (anniversaire ce jour-là compris).
-- Version complète : chargé du tournoi ou architecte. Version publique : tournoi non brouillon,
-- au moins 10 participant·es, sans QPV/FRR, affiliation ni droit à l'image.
--
-- Audience : une consultation de page publique ajoute 1 au compteur du jour (Europe/Paris) ;
-- ni cookie ni identifiant de visiteur. Comptes lisibles par le chargé seulement.
--
-- Familles d'ateliers : lecture publique de la famille et de la règle de chaque atelier (radar).

-- ---------------------------------------------------------------------------
-- Participation
-- ---------------------------------------------------------------------------

-- Joueur·ses du périmètre, réduit·es aux champs comptés (interne, jamais exposé). Une commune =
-- code postal + city_key (nom sans espaces de bord ni majuscules).
create function public._stat_participants(p_tournament_id uuid)
returns table (
  team_id uuid,
  team_status text,
  category_id uuid,
  age int,
  gender text,
  city text,
  city_key text,
  postal_code text,
  in_qpv boolean,
  in_frr boolean,
  affiliation text,
  image_consent boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select tm.id, tm.status, tm.category_id,
    extract(year from age(t.starts_on, p.birth_date))::int,
    p.gender, btrim(p.city), lower(btrim(p.city)), p.postal_code, p.in_qpv, p.in_frr, p.affiliation, p.image_consent
  from public.tournaments t
  join public.teams tm on tm.tournament_id = t.id
  join public.players p on p.team_id = tm.id
  where t.id = p_tournament_id and tm.status in ('confirmed', 'present', 'forfeit');
$$;

-- [{ categoryId, label, teams, players }] dans l'ordre des catégories (toutes, même vides).
create function public._stat_by_category(p_tournament_id uuid) returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'categoryId', x.id, 'label', x.label, 'teams', x.teams, 'players', x.players
    ) order by x.sort_order, x.label, x.id), '[]'::jsonb)
  from (
    select c.id, c.label, c.sort_order, count(distinct tm.id) teams, count(p.id) players
    from public.tournament_categories c
    left join public.teams tm
      on tm.category_id = c.id and tm.status in ('confirmed', 'present', 'forfeit')
    left join public.players p on p.team_id = tm.id
    where c.tournament_id = p_tournament_id
    group by c.id
  ) x;
$$;

-- Forme ParticipationStats (plan module 6b, Task 2). presenceRate : équipes présentes / (confirmées
-- + présentes + forfaits), à 4 décimales ; age.average : 1 décimale ; null sans dénominateur.
create function public.tournament_participation_stats(p_tournament_id uuid) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_teams jsonb;
  v_presence numeric;
  v_registered jsonb;
  v_players jsonb;
  v_age jsonb;
  v_bands jsonb;
  v_mixed jsonb;
  v_cities jsonb;
  v_orgs jsonb;
begin
  if auth.uid() is null or p_tournament_id is null or not public.can_manage_tournament(p_tournament_id)
     or not exists (select 1 from public.tournaments t where t.id = p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  -- Équipes : inscrites = toutes hors refusées ; parmi elles, sur place = registered_via 'onsite',
  -- en ligne = toutes les autres voies (en ligne, import, joueur·ses libres).
  select
    jsonb_build_object(
      'registered', count(*) filter (where tm.status <> 'rejected'),
      'confirmed', count(*) filter (where tm.status = 'confirmed'),
      'present', count(*) filter (where tm.status = 'present'),
      'forfeit', count(*) filter (where tm.status = 'forfeit'),
      'waitlisted', count(*) filter (where tm.status = 'waitlisted'),
      'online', count(*) filter (where tm.status <> 'rejected' and tm.registered_via <> 'onsite'),
      'onsite', count(*) filter (where tm.status <> 'rejected' and tm.registered_via = 'onsite')
    ),
    round(
      (count(*) filter (where tm.status = 'present'))::numeric
        / nullif(count(*) filter (where tm.status in ('confirmed', 'present', 'forfeit')), 0),
      4
    )
  into v_teams, v_presence
  from public.teams tm
  where tm.tournament_id = p_tournament_id;

  -- Joueur·ses inscrit·es (équipes hors refusées) et en liste d'attente.
  select jsonb_build_object(
      'registered', count(*) filter (where tm.status <> 'rejected'),
      'waitlisted', count(*) filter (where tm.status = 'waitlisted')
    )
  into v_registered
  from public.teams tm
  join public.players p on p.team_id = tm.id
  where tm.tournament_id = p_tournament_id;

  -- Joueur·ses du périmètre (lu·es une fois) : effectifs, âge, genre, géographie, affiliation,
  -- droit à l'image ; tranches des catégories (11-14, 15-17 ; ni avant ni après) ; 10 communes
  -- les plus représentées (orthographe la plus fréquente).
  with sp as materialized (select * from public._stat_participants(p_tournament_id))
  select
    jsonb_build_object(
      'participants', count(*),
      'present', count(*) filter (where sp.team_status = 'present'),
      'forfeit', count(*) filter (where sp.team_status = 'forfeit')
    )
    || jsonb_build_object(
      'gender', jsonb_build_object(
        'F', count(*) filter (where sp.gender = 'F'),
        'M', count(*) filter (where sp.gender = 'M'),
        'X', count(*) filter (where sp.gender = 'X'),
        'unknown', count(*) filter (where sp.gender is null)
      ),
      'geography', jsonb_build_object(
        'qpv', count(*) filter (where sp.in_qpv),
        'frr', count(*) filter (where sp.in_frr),
        'neither', count(*) filter (where sp.in_qpv = false and sp.in_frr = false),
        'unknown', count(*) filter (
          where not coalesce(sp.in_qpv, false) and not coalesce(sp.in_frr, false)
            and (sp.in_qpv = false and sp.in_frr = false) is not true
        )
      ),
      'affiliation', jsonb_build_object(
        'licence', count(*) filter (where sp.affiliation = 'licence'),
        'ufopass', count(*) filter (where sp.affiliation = 'ufopass'),
        'tipo', count(*) filter (where sp.affiliation = 'tipo'),
        'none', count(*) filter (where sp.affiliation = 'none')
      ),
      'threshold', jsonb_build_object(
        'count', count(*) filter (where sp.affiliation in ('licence', 'ufopass')),
        'target', 250
      ),
      'image', jsonb_build_object(
        'playersWithout', count(*) filter (where not sp.image_consent),
        'teamsConcerned', count(distinct sp.team_id) filter (where not sp.image_consent)
      )
    ),
    jsonb_build_object(
      'average', round(avg(sp.age), 1),
      'byYear', jsonb_build_object(
        'lt11', count(*) filter (where sp.age < 11),
        '11', count(*) filter (where sp.age = 11),
        '12', count(*) filter (where sp.age = 12),
        '13', count(*) filter (where sp.age = 13),
        '14', count(*) filter (where sp.age = 14),
        '15', count(*) filter (where sp.age = 15),
        '16', count(*) filter (where sp.age = 16),
        '17', count(*) filter (where sp.age = 17),
        'gt17', count(*) filter (where sp.age > 17)
      )
    ),
    (
      select jsonb_agg(x.band order by x.lo)
      from (
        select b.lo, jsonb_build_object(
            'band', b.band,
            'total', count(m.age),
            'licence', count(m.age) filter (where m.affiliation = 'licence'),
            'ufopass', count(m.age) filter (where m.affiliation = 'ufopass'),
            'tipo', count(m.age) filter (where m.affiliation = 'tipo'),
            'none', count(m.age) filter (where m.affiliation = 'none')
          ) band
        from (values ('11-14', 11, 14), ('15-17', 15, 17)) b (band, lo, hi)
        left join sp m on m.age between b.lo and b.hi
        group by b.band, b.lo
      ) x
    ),
    (
      select coalesce(jsonb_agg(jsonb_build_object('city', c.city, 'postalCode', c.postal_code, 'players', c.n)
          order by c.n desc, c.city, c.postal_code), '[]'::jsonb)
      from (
        select mode() within group (order by m.city) city, m.postal_code, count(*) n
        from sp m
        group by m.city_key, m.postal_code
        order by n desc, city, m.postal_code
        limit 10
      ) c
    )
  into v_players, v_age, v_bands, v_cities
  from sp;

  -- Équipes mixtes : au moins une F et un M, parmi les équipes du périmètre.
  select jsonb_build_object(
      'mixed', count(*) filter (where x.girls > 0 and x.boys > 0),
      'total', count(*)
    )
  into v_mixed
  from (
    select
      count(*) filter (where p.gender = 'F') girls,
      count(*) filter (where p.gender = 'M') boys
    from public.teams tm
    left join public.players p on p.team_id = tm.id
    where tm.tournament_id = p_tournament_id and tm.status in ('confirmed', 'present', 'forfeit')
    group by tm.id
  ) x;

  -- Structures d'origine (renseignées), équipes du périmètre.
  select coalesce(jsonb_agg(jsonb_build_object('name', o.name, 'teams', o.n) order by o.n desc, o.name), '[]'::jsonb)
  into v_orgs
  from (
    select btrim(tm.organization) name, count(*) n
    from public.teams tm
    where tm.tournament_id = p_tournament_id
      and tm.status in ('confirmed', 'present', 'forfeit')
      and btrim(tm.organization) <> ''
    group by btrim(tm.organization)
  ) o;

  return jsonb_build_object(
    'teams', v_teams,
    'players', (v_players - array['gender', 'geography', 'affiliation', 'threshold', 'image']) || v_registered,
    'presenceRate', v_presence,
    'byCategory', public._stat_by_category(p_tournament_id),
    'age', v_age || jsonb_build_object('bands', v_bands),
    'gender', v_players -> 'gender',
    'mixedTeams', v_mixed,
    'geography', v_players -> 'geography',
    'topCities', v_cities,
    'organizations', v_orgs,
    'affiliation', v_players -> 'affiliation',
    'threshold', v_players -> 'threshold',
    'image', v_players -> 'image'
  );
end;
$$;

-- Lecture publique : { teams, players, byCategory, averageAge, girls, boys, cities } ; null si
-- slug inconnu, brouillon ou moins de 10 participant·es.
create function public.public_participation_stats(p_slug text) returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when s.players >= 10 then jsonb_build_object(
      'teams', (
        select count(*) from public.teams tm
        where tm.tournament_id = s.id and tm.status in ('confirmed', 'present', 'forfeit')
      ),
      'players', s.players,
      'byCategory', public._stat_by_category(s.id),
      'averageAge', s.average_age,
      'girls', s.girls,
      'boys', s.boys,
      'cities', s.cities
    ) end
  from (
    select t.id,
      count(sp.team_id) players,
      round(avg(sp.age), 1) average_age,
      count(*) filter (where sp.gender = 'F') girls,
      count(*) filter (where sp.gender = 'M') boys,
      count(distinct (sp.city_key, sp.postal_code)) filter (where sp.team_id is not null) cities
    from public.tournaments t
    left join lateral public._stat_participants(t.id) sp on true
    where t.slug = p_slug and t.status <> 'draft'
    group by t.id
  ) s;
$$;

-- ---------------------------------------------------------------------------
-- Audience
-- ---------------------------------------------------------------------------

-- Consultations des pages publiques, par tournoi et par jour (Europe/Paris). Écriture par
-- record_page_view seulement ; lecture : chargé du tournoi et architecte (aucune politique anon).
create table public.page_views (
  tournament_id uuid not null references public.tournaments on delete cascade,
  day date not null,
  views int not null default 0,
  primary key (tournament_id, day)
);

revoke all on public.page_views from public, anon, authenticated, service_role;
grant select on public.page_views to authenticated, service_role;
alter table public.page_views enable row level security;
create policy page_views_select on public.page_views
  for select to authenticated
  using ((select public.can_manage_tournament(tournament_id)));

-- +1 pour le jour en cours ; slug inconnu ou brouillon : sans effet, sans erreur.
create function public.record_page_view(p_slug text) returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into public.page_views as v (tournament_id, day, views)
  select t.id, (now() at time zone 'Europe/Paris')::date, 1
  from public.tournaments t
  where t.slug = p_slug and t.status <> 'draft'
  on conflict (tournament_id, day) do update set views = v.views + 1;
$$;

-- { total, days: [{ day: "YYYY-MM-DD", views }] } dans l'ordre des jours.
create function public.tournament_page_views(p_tournament_id uuid) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or p_tournament_id is null or not public.can_manage_tournament(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (
    select jsonb_build_object(
      'total', coalesce(sum(v.views), 0),
      'days', coalesce(jsonb_agg(jsonb_build_object('day', to_char(v.day, 'YYYY-MM-DD'), 'views', v.views)
        order by v.day) filter (where v.day is not null), '[]'::jsonb)
    )
    from public.page_views v
    where v.tournament_id = p_tournament_id
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Familles d'ateliers
-- ---------------------------------------------------------------------------

-- [{ workshopId, familyId, familyLabel, familyOrder, rule }] dans l'ordre des ateliers ; vide si
-- slug inconnu ou brouillon.
create function public.public_workshop_families(p_slug text) returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select jsonb_agg(jsonb_build_object(
        'workshopId', w.id,
        'familyId', fam.id,
        'familyLabel', fam.label,
        'familyOrder', fam.sort_order,
        'rule', w.rule
      ) order by w.sort_order, w.label, w.id)
    from public.tournaments t
    join public.workshops w on w.tournament_id = t.id
    join public.activities a on a.id = w.activity_id
    join public.activity_families fam on fam.id = a.family_id
    where t.slug = p_slug and t.status <> 'draft'
  ), '[]'::jsonb);
$$;

-- ---------------------------------------------------------------------------
-- Droits d'exécution
-- ---------------------------------------------------------------------------

revoke all on function public._stat_participants(uuid) from public, anon, authenticated, service_role;
revoke all on function public._stat_by_category(uuid) from public, anon, authenticated, service_role;
revoke all on function public.tournament_participation_stats(uuid) from public, anon, authenticated, service_role;
revoke all on function public.public_participation_stats(text) from public, anon, authenticated, service_role;
revoke all on function public.record_page_view(text) from public, anon, authenticated, service_role;
revoke all on function public.tournament_page_views(uuid) from public, anon, authenticated, service_role;
revoke all on function public.public_workshop_families(text) from public, anon, authenticated, service_role;

grant execute on function public.tournament_participation_stats(uuid) to authenticated;
grant execute on function public.public_participation_stats(text) to anon, authenticated;
grant execute on function public.record_page_view(text) to anon, authenticated;
grant execute on function public.tournament_page_views(uuid) to authenticated;
grant execute on function public.public_workshop_families(text) to anon, authenticated;
