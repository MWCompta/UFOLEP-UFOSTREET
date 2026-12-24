-- Module 6c : identité des personnes et tableau de bord de saison (spec
-- docs/superpowers/specs/2026-12-24-module-6c-archivage-saison-design.md, § 6.3). Les migrations
-- jusqu'à 20261227001900 sont en production : rien n'y est modifié.
--
-- Personne : clé nom + prénom + date de naissance normalisés (minuscules, sans accents, tirets et
-- apostrophes remplacés par une espace, espaces multiples réduites, bords retirés), plus les liens
-- « même personne » décidés (transitifs, table person_links, écrite par les fonctions de doublons).
-- Les noms restent dans la base : aucune réponse ne contient de nom, prénom ni date de naissance.
--
-- season_stats : totaux d'une saison, nationale (architecte) ou d'un comité. Chiffres de
-- participation sur les tournois terminés ou archivés seulement, mêmes définitions que 6b
-- (_stat_participants : équipes confirmées, présentes, forfaits) ; tableau comparatif sur tous les
-- tournois non brouillons. Fidélisation : « venu·e » = joueur·se d'une équipe présente.

create extension if not exists unaccent with schema extensions;
create extension if not exists fuzzystrmatch with schema extensions;

-- ---------------------------------------------------------------------------
-- Identité
-- ---------------------------------------------------------------------------

-- Tirets (- ‐ – —), apostrophes (' ’ ʼ) et espace insécable : remplacés par une espace.
-- unaccent n'est que STABLE (dictionnaire lu à l'exécution) : dictionnaire nommé explicitement,
-- ce qui rend la normalisation stable dans le temps, déclarée IMMUTABLE pour l'index. security
-- definer : l'index est calculé à chaque écriture de players, quel que soit son auteur.
create function public._person_name_key(p_text text) returns text
language sql
immutable
parallel safe
strict
security definer
set search_path = ''
as $$
  select btrim(regexp_replace(
    regexp_replace(lower(extensions.unaccent('extensions.unaccent'::regdictionary, p_text)), '[-''\u2019\u02BC\u2010\u2013\u2014\u00A0]', ' ', 'g'),
    '\s+', ' ', 'g'
  ));
$$;

-- « nom|prénom|AAAA-MM-JJ ».
create function public._person_key(p_last text, p_first text, p_birth date) returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select public._person_name_key(p_last) || '|' || public._person_name_key(p_first) || '|'
    || to_char(p_birth, 'YYYY-MM-DD');
$$;

create index players_person_key_idx on public.players (public._person_key(last_name, first_name, birth_date));

-- Décisions « même personne » / « personnes différentes » sur une paire de joueur·ses (ordonnée).
-- Lecture : architecte ; écriture : fonctions de doublons seulement (aucun droit direct).
create table public.person_links (
  player_a uuid not null references public.players on delete cascade,
  player_b uuid not null references public.players on delete cascade,
  same boolean not null,
  decided_by uuid references public.profiles on delete set null,
  decided_at timestamptz default now(),
  primary key (player_a, player_b),
  check (player_a < player_b)
);
create index person_links_player_b_idx on public.person_links (player_b);

revoke all on public.person_links from public, anon, authenticated, service_role;
grant select on public.person_links to authenticated, service_role;
alter table public.person_links enable row level security;
create policy person_links_select on public.person_links
  for select to authenticated
  using ((select public.is_architect()));

-- Personne de chaque joueur·se : composante connexe des clés égales et des liens same = true ;
-- person_id = plus petite clé de la composante (interne, jamais exposé).
-- Parcours repris dans public.tournament_player_badges (20261228002300_duplicates_badges.sql) :
-- toute modification de la règle « même personne » se reporte dans les deux.
create function public._person_ids(p_player_ids uuid[])
returns table (player_id uuid, person_id text)
language sql
stable
security definer
set search_path = ''
as $$
  with recursive
  input as (
    select p.id, public._person_key(p.last_name, p.first_name, p.birth_date) k
    from public.players p
    where p.id = any (p_player_ids)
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
  walk (start, k) as (
    select distinct i.k, i.k from input i
    union
    select w.start, e.b from walk w join edges e on e.a = w.k
  )
  select i.id, c.person_id
  from input i
  join (select w.start, min(w.k) person_id from walk w group by w.start) c on c.start = i.k;
$$;

-- ---------------------------------------------------------------------------
-- Tableau de bord de saison
-- ---------------------------------------------------------------------------

create index tournaments_season_committee_idx on public.tournaments (season_id, committee_id);

-- Forme SeasonStats (plan module 6c, Task 3). p_committee_id null = vue nationale (architecte) ;
-- sinon architecte, responsable de comité ou chargé·e de tournoi de ce comité. presenceRate et
-- parts à 4 décimales, averageAge à 1 décimale ; null sans dénominateur. rows triées par date ;
-- tournoi non terminé : participants = joueur·ses inscrit·es (équipes non refusées), taux et parts
-- null. returningShare : part des personnes présentes déjà présentes à un tournoi antérieur
-- (terminé avant le début) de la saison et du périmètre.
create function public.season_stats(p_season_id uuid, p_committee_id uuid) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_counted uuid[];
  v_tournaments jsonb;
  v_teams jsonb;
  v_presence numeric;
  v_participation jsonb;
  v_loyalty jsonb;
  v_returning jsonb;
  v_rows jsonb;
  v_cities jsonb;
begin
  if auth.uid() is null or p_season_id is null
     or not (
       public.is_architect()
       or (p_committee_id is not null and public.has_committee_role(
         p_committee_id, array['committee_manager', 'tournament_manager']::public.app_role[]
       ))
     ) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  -- Tournois de la saison et du périmètre, hors brouillons.
  select
    jsonb_build_object(
      'total', count(*),
      'byStatus', jsonb_build_object(
        'registration_open', count(*) filter (where t.status = 'registration_open'),
        'registration_closed', count(*) filter (where t.status = 'registration_closed'),
        'in_progress', count(*) filter (where t.status = 'in_progress'),
        'finished', count(*) filter (where t.status = 'finished'),
        'archived', count(*) filter (where t.status = 'archived')
      )
    ),
    coalesce(array_agg(t.id) filter (where t.status in ('finished', 'archived')), '{}')
  into v_tournaments, v_counted
  from public.tournaments t
  where t.season_id = p_season_id and t.status <> 'draft'
    and (p_committee_id is null or t.committee_id = p_committee_id);

  -- Équipes des tournois comptés (définitions de 6b) ; mixtes : au moins une F et un M parmi les
  -- équipes confirmées, présentes ou forfaits.
  select
    jsonb_build_object(
      'registered', count(*) filter (where x.status <> 'rejected'),
      'present', count(*) filter (where x.status = 'present'),
      'online', count(*) filter (where x.status <> 'rejected' and x.registered_via <> 'onsite'),
      'onsite', count(*) filter (where x.status <> 'rejected' and x.registered_via = 'onsite'),
      'counted', count(*) filter (where x.status in ('confirmed', 'present', 'forfeit')),
      'mixed', count(*) filter (
        where x.status in ('confirmed', 'present', 'forfeit') and x.girls > 0 and x.boys > 0
      )
    ),
    round(
      (count(*) filter (where x.status = 'present'))::numeric
        / nullif(count(*) filter (where x.status in ('confirmed', 'present', 'forfeit')), 0),
      4
    )
  into v_teams, v_presence
  from (
    select tm.status, tm.registered_via,
      (select count(*) from public.players p where p.team_id = tm.id and p.gender = 'F') girls,
      (select count(*) from public.players p where p.team_id = tm.id and p.gender = 'M') boys
    from public.teams tm
    where tm.tournament_id = any (v_counted)
  ) x;

  -- Joueur·ses du périmètre des tournois comptés ; communes regroupées comme 6b (code postal +
  -- nom normalisé, orthographe la plus fréquente), toutes, triées par nombre.
  with sp as materialized (
    select s.* from unnest(v_counted) c (id) cross join lateral public._stat_participants(c.id) s
  )
  select
    jsonb_build_object(
      'tournamentsCounted', cardinality(v_counted),
      'teams', v_teams,
      'players', jsonb_build_object(
        'participants', count(*),
        'present', count(*) filter (where sp.team_status = 'present')
      ),
      'presenceRate', v_presence,
      'girls', count(*) filter (where sp.gender = 'F'),
      'boys', count(*) filter (where sp.gender = 'M'),
      'averageAge', round(avg(sp.age), 1),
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
      ),
      'bands', (
        select jsonb_object_agg(b.band, jsonb_build_object(
            'licence', (select count(*) from sp m where m.age between b.lo and b.hi and m.affiliation = 'licence'),
            'ufopass', (select count(*) from sp m where m.age between b.lo and b.hi and m.affiliation = 'ufopass'),
            'tipo', (select count(*) from sp m where m.age between b.lo and b.hi and m.affiliation = 'tipo'),
            'none', (select count(*) from sp m where m.age between b.lo and b.hi and m.affiliation = 'none')
          ))
        from (values ('11-14', 11, 14), ('15-17', 15, 17)) b (band, lo, hi)
      ),
      'affiliation', jsonb_build_object(
        'licence', count(*) filter (where sp.affiliation = 'licence'),
        'ufopass', count(*) filter (where sp.affiliation = 'ufopass'),
        'tipo', count(*) filter (where sp.affiliation = 'tipo'),
        'none', count(*) filter (where sp.affiliation = 'none')
      ),
      'qpv', count(*) filter (where sp.in_qpv),
      'frr', count(*) filter (where sp.in_frr),
      'imageConsent', count(*) filter (where sp.image_consent)
    ),
    (
      select coalesce(jsonb_agg(jsonb_build_object('city', c.city, 'postalCode', c.postal_code, 'players', c.n)
          order by c.n desc, c.city, c.postal_code), '[]'::jsonb)
      from (
        select mode() within group (order by m.city) city, m.postal_code, count(*) n
        from sp m
        group by m.city_key, m.postal_code
      ) c
    )
  into v_participation, v_cities
  from sp;

  -- Fidélisation : personnes venues (équipe présente) aux tournois comptés.
  with pp as materialized (
    select tm.tournament_id, p.id player_id
    from public.teams tm
    join public.players p on p.team_id = tm.id
    where tm.tournament_id = any (v_counted) and tm.status = 'present'
  ),
  pt as materialized (
    select distinct pp.tournament_id, i.person_id, t.starts_on, t.ends_on
    from pp
    join public._person_ids((select array_agg(pp.player_id) from pp)) i on i.player_id = pp.player_id
    join public.tournaments t on t.id = pp.tournament_id
  )
  select
    (
      -- Personne « revenue » : présente à un tournoi compté précédé (fin avant son début) d'un autre
      -- tournoi compté du périmètre où elle était présente — même règle que returningShare.
      select jsonb_build_object(
          'distinctPersons', count(distinct pt.person_id),
          'returningPersons', count(distinct pt.person_id) filter (where exists (
            select 1 from pt prev
            where prev.person_id = pt.person_id and prev.ends_on < pt.starts_on
          ))
        )
      from pt
    ),
    (
      select coalesce(jsonb_object_agg(x.tournament_id, x.share), '{}'::jsonb)
      from (
        select cur.tournament_id,
          round(
            (count(*) filter (where exists (
              select 1 from pt prev
              where prev.person_id = cur.person_id and prev.ends_on < cur.starts_on
            )))::numeric / count(*),
            4
          ) share
        from pt cur
        group by cur.tournament_id
      ) x
    )
  into v_loyalty, v_returning;

  -- Tableau comparatif : tous les tournois non brouillons, par date.
  select coalesce(jsonb_agg(jsonb_build_object(
      'tournamentId', r.id,
      'name', r.name,
      'committee', r.committee,
      'startsOn', r.starts_on,
      'status', r.status,
      'nationalQualifier', r.national_qualifier,
      'teams', r.teams,
      'participants', r.participants,
      'presenceRate', r.presence_rate,
      'girlsShare', r.girls_share,
      'licencesUfopass', r.licences_ufopass,
      'returningShare', r.returning_share
    ) order by r.starts_on, r.name, r.id), '[]'::jsonb)
  into v_rows
  from (
    select t.id, t.name, c.name committee, t.starts_on, t.status,
      (t.settings ->> 'nationalQualifier') is distinct from 'false' national_qualifier,
      case when done.counted then done.teams else reg.teams end teams,
      case when done.counted then done.participants else reg.players end participants,
      case when done.counted then done.presence_rate end presence_rate,
      case when done.counted then round(done.girls::numeric / nullif(done.participants, 0), 4) end girls_share,
      case when done.counted then done.licences_ufopass else reg.licences_ufopass end licences_ufopass,
      case when done.counted then (v_returning ->> t.id::text)::numeric end returning_share
    from public.tournaments t
    join public.committees c on c.id = t.committee_id
    cross join lateral (select t.status in ('finished', 'archived') counted) k
    -- Tournoi non terminé : équipes et joueur·ses inscrit·es (hors refusées).
    cross join lateral (
      select count(distinct tm.id) teams, count(p.id) players,
        count(p.id) filter (where p.affiliation in ('licence', 'ufopass')) licences_ufopass
      from public.teams tm
      left join public.players p on p.team_id = tm.id
      where not k.counted and tm.tournament_id = t.id and tm.status <> 'rejected'
    ) reg
    -- Tournoi terminé : définitions de 6b.
    cross join lateral (
      select k.counted,
        (select count(*) from public.teams tm
          where tm.tournament_id = t.id and tm.status in ('confirmed', 'present', 'forfeit')) teams,
        (select round(
            (count(*) filter (where tm.status = 'present'))::numeric
              / nullif(count(*) filter (where tm.status in ('confirmed', 'present', 'forfeit')), 0),
            4
          ) from public.teams tm where tm.tournament_id = t.id) presence_rate,
        s.participants, s.girls, s.licences_ufopass
      from (
        select count(*) participants,
          count(*) filter (where sp.gender = 'F') girls,
          count(*) filter (where sp.affiliation in ('licence', 'ufopass')) licences_ufopass
        from public._stat_participants(t.id) sp
        where k.counted
      ) s
    ) done
    where t.season_id = p_season_id and t.status <> 'draft'
      and (p_committee_id is null or t.committee_id = p_committee_id)
  ) r;

  return jsonb_build_object(
    'tournaments', v_tournaments,
    'participation', v_participation,
    'loyalty', v_loyalty,
    'rows', v_rows,
    'cities', v_cities
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Droits d'exécution
-- ---------------------------------------------------------------------------

revoke all on function public._person_name_key(text) from public, anon, authenticated, service_role;
revoke all on function public._person_key(text, text, date) from public, anon, authenticated, service_role;
-- Exécution vérifiée à chaque écriture de players (index) : fonctions pures, sans lecture de table.
grant execute on function public._person_name_key(text) to anon, authenticated, service_role;
grant execute on function public._person_key(text, text, date) to anon, authenticated, service_role;
revoke all on function public._person_ids(uuid[]) from public, anon, authenticated, service_role;
revoke all on function public.season_stats(uuid, uuid) from public, anon, authenticated, service_role;

grant execute on function public.season_stats(uuid, uuid) to authenticated;
