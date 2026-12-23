-- Rencontres entre catégories : phase finale par unité de qualification (spec
-- docs/superpowers/specs/2026-12-23-rencontres-intercategories-design.md, § 5.4).
-- Les migrations jusqu'à 20261224001300 sont en production : rien n'y est modifié, les
-- fonctions à changer sont redéfinies ici avec la même signature (droits conservés).
--
-- Unité de qualification : le groupe s'il est fusionné jusqu'à la fin (finals_merged, plus
-- d'une catégorie), sinon la catégorie. final_brackets.category_id et
-- final_matches.category_id portent l'identifiant de l'unité ; pour une catégorie seule
-- (ou un groupe « première phase seulement »), c'est celui de la catégorie, comme avant :
-- les tableaux existants restent valides tels quels. Les RPC final_* gardent leur
-- signature, p_category_id désignant l'unité.
--
-- Verrous : une catégorie est verrouillée si son unité est qualifiée (_category_qualified :
-- équipes, 11 Story) ; une rencontre ou un atelier si son groupe a une unité qualifiée
-- (_group_qualified : le classement du groupe entier est figé, comme pour le recalcul de la
-- suite et les blocs figés) ; un tirage d'égalité s'il change l'ordre relatif des équipes
-- d'une unité qualifiée du groupe ; la suppression d'une catégorie d'un groupe qui a une
-- unité qualifiée (PLAY_GROUPS_QUALIFIED).
--
-- « Première phase seulement » (groupe de plusieurs catégories, unité = catégorie) :
-- qualification possible seulement quand toutes les rencontres du groupe ont un résultat
-- (FINALS_GROUP_OPEN), ce qui fige le classement du groupe pour les rangs des qualifiés.

-- ---------------------------------------------------------------------------
-- Unités de qualification
-- ---------------------------------------------------------------------------

-- Unité d'une catégorie ; null si la catégorie n'existe pas (ou plus).
create function public._unit_of_category(p_category_id uuid) returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when g.finals_merged
      and (select count(*) from public.tournament_categories o where o.play_group_id = g.id) > 1
      then g.id
    else c.id
  end
  from public.tournament_categories c
  join public.play_groups g on g.id = c.play_group_id
  where c.id = p_category_id;
$$;

-- Catégories d'une unité du tournoi (ordre sort_order) ; vide si p_unit_id n'est pas une
-- unité du tournoi (catégorie d'un groupe fusionné jusqu'à la fin, identifiant inconnu).
create function public._unit_categories(p_tournament_id uuid, p_unit_id uuid) returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(c.id order by c.sort_order, c.label, c.id), '{}')
  from public.tournament_categories c
  where c.tournament_id = p_tournament_id
    and (c.id = p_unit_id or c.play_group_id = p_unit_id)
    and public._unit_of_category(c.id) = p_unit_id;
$$;

-- final_brackets.category_id : identifiant d'unité (catégorie ou groupe fusionné jusqu'à
-- la fin). La clé étrangère vers tournament_categories est remplacée par ce contrôle
-- (CATEGORY_NOT_FOUND) ; une catégorie d'un groupe qui a une unité qualifiée ne se supprime
-- pas (ci-dessous), aucun tableau n'est donc laissé sans unité.
-- final_matches suit par sa clé vers final_brackets.
alter table public.final_brackets drop constraint final_brackets_category_id_fkey;

create function public._final_bracket_unit() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if cardinality(public._unit_categories(new.tournament_id, new.category_id)) = 0 then
    raise exception 'CATEGORY_NOT_FOUND' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger final_brackets_unit
  before insert or update of tournament_id, category_id on public.final_brackets
  for each row execute function public._final_bracket_unit();

-- Suppression d'une catégorie dont le groupe a une unité qualifiée (tableau de la catégorie,
-- d'une autre catégorie du groupe, ou du groupe fusionné jusqu'à la fin) : PLAY_GROUPS_QUALIFIED,
-- plutôt qu'un tableau sans unité ou un classement figé qui change. La suppression en cascade
-- d'un tournoi n'est pas bloquée (_group_qualified faux sans le tournoi).
create function public._category_delete_qualified() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public._group_qualified(old.tournament_id, old.play_group_id) then
    raise exception 'PLAY_GROUPS_QUALIFIED' using errcode = 'P0001';
  end if;
  return old;
end;
$$;

create trigger tournament_categories_finals_lock_delete
  before delete on public.tournament_categories
  for each row execute function public._category_delete_qualified();

-- ---------------------------------------------------------------------------
-- Verrous : unité qualifiée (redéfinies depuis 20261223001200 et 20261225001400)
-- ---------------------------------------------------------------------------

-- Catégorie verrouillée : son unité a un tableau final. Faux si le tournoi ou la catégorie
-- n'existe plus : les suppressions en cascade ne sont pas bloquées.
create or replace function public._category_qualified(p_tournament_id uuid, p_category_id uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.final_brackets fb
    join public.tournaments t on t.id = fb.tournament_id
    where fb.tournament_id = p_tournament_id
      and fb.category_id = public._unit_of_category(p_category_id)
  );
$$;

-- Groupe qualifié : une de ses unités a un tableau final (catégorie du groupe, ou le groupe
-- fusionné jusqu'à la fin lui-même). Faux si le tournoi ou les catégories de l'unité
-- n'existent plus : les suppressions en cascade ne sont pas bloquées.
create or replace function public._group_qualified(p_tournament_id uuid, p_group_id uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.final_brackets fb
    join public.tournaments t on t.id = fb.tournament_id
    where fb.tournament_id = p_tournament_id
      and exists (
        select 1 from public.tournament_categories c
        where c.play_group_id = p_group_id
          and (c.id = fb.category_id or c.play_group_id = fb.category_id)
      )
  );
$$;

-- match_results, match_forfeits : groupe de la rencontre (introuvable = suppression en
-- cascade de la rencontre, permise).
create or replace function public._finals_lock_by_match() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_match_id uuid := case when tg_op = 'DELETE' then old.match_id else new.match_id end;
begin
  if exists (
    select 1 from public.matches m
    where m.id = v_match_id and public._group_qualified(m.tournament_id, m.play_group_id)
  ) or (
    tg_op = 'UPDATE' and old.match_id <> new.match_id and exists (
      select 1 from public.matches m
      where m.id = old.match_id and public._group_qualified(m.tournament_id, m.play_group_id)
    )
  ) then
    raise exception 'CATEGORY_QUALIFIED' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

-- Ordre relatif, dans p_team_ids, des équipes des catégories p_categories.
create function public._draw_projection(p_team_ids uuid[], p_categories uuid[]) returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(x.id order by x.ord), '{}')
  from unnest(coalesce(p_team_ids, '{}')) with ordinality as x(id, ord)
  join public.teams tm on tm.id = x.id
  where tm.category_id = any (p_categories);
$$;

-- tie_draws : refusé si l'écriture change, pour une unité qualifiée du groupe de la ligne,
-- l'ordre relatif de ses équipes (projection du tirage avant et après sur les équipes de
-- l'unité) ; un tirage qui n'en contient aucune, ou qui garde leur ordre, est permis (tirage
-- des équipes Mixte après la qualification de Féminine). Changement de groupe ou de tournoi
-- d'une ligne : refusé si l'un des deux groupes a une unité qualifiée. Sans le tournoi ou les
-- catégories de l'unité (suppression en cascade) : permis.
create or replace function public._finals_lock_by_category() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tournament uuid := case when tg_op = 'DELETE' then old.tournament_id else new.tournament_id end;
  v_group uuid := case when tg_op = 'DELETE' then old.play_group_id else new.play_group_id end;
  v_old uuid[] := case when tg_op = 'INSERT' then '{}'::uuid[] else old.team_ids end;
  v_new uuid[] := case when tg_op = 'DELETE' then '{}'::uuid[] else new.team_ids end;
begin
  if tg_op = 'UPDATE'
     and (old.play_group_id is distinct from new.play_group_id or old.tournament_id is distinct from new.tournament_id)
     and (public._group_qualified(old.tournament_id, old.play_group_id)
          or public._group_qualified(new.tournament_id, new.play_group_id)) then
    raise exception 'CATEGORY_QUALIFIED' using errcode = 'P0001';
  end if;
  if exists (
    select 1
    from public.final_brackets fb
    join public.tournaments t on t.id = fb.tournament_id
    cross join lateral (select public._unit_categories(fb.tournament_id, fb.category_id) as cats) u
    where fb.tournament_id = v_tournament
      and exists (
        select 1 from public.tournament_categories c where c.play_group_id = v_group and c.id = any (u.cats)
      )
      and public._draw_projection(v_old, u.cats) is distinct from public._draw_projection(v_new, u.cats)
  ) then
    raise exception 'CATEGORY_QUALIFIED' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

-- workshops : fermeture ou réouverture d'un atelier qui a une rencontre dans un groupe
-- qualifié (WHEN du déclencheur).
create or replace function public._finals_lock_workshop() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.matches m
    where m.workshop_id = new.id and public._group_qualified(m.tournament_id, m.play_group_id)
  ) then
    raise exception 'CATEGORY_QUALIFIED' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- matches : nouvelle rencontre (rencontre libre) dans un groupe qualifié ; le groupe n'est
-- peut-être pas encore posé (matches_play_group passe après ce déclencheur) : celui de la
-- catégorie. teams : nouvelle équipe dans une catégorie dont l'unité est qualifiée.
create or replace function public._finals_lock_new_match() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'matches' then
    if public._group_qualified(
      new.tournament_id,
      coalesce(
        new.play_group_id,
        (select c.play_group_id from public.tournament_categories c where c.id = new.category_id)
      )
    ) then
      raise exception 'CATEGORY_QUALIFIED' using errcode = 'P0001';
    end if;
  elsif public._category_qualified(new.tournament_id, new.category_id) then
    raise exception 'CATEGORY_QUALIFIED' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Qualification par unité (redéfinie depuis 20261223001200)
-- ---------------------------------------------------------------------------

-- p_category_id : unité de qualification (_unit_categories : catégorie, ou groupe fusionné
-- jusqu'à la fin), sinon CATEGORY_NOT_FOUND. Équipes éligibles : celles des catégories de
-- l'unité. Catégorie d'un groupe « première phase seulement » : toutes les rencontres du
-- groupe (ateliers fermés exclus) doivent avoir un résultat (FINALS_GROUP_OPEN).
-- p_ranked : équipes qualifiées dans l'ordre du classement préliminaire de l'unité
-- (qualificationRanking : groupe filtré sur la catégorie, rangs dans la catégorie ; rang i =
-- p_ranked[i]).
-- p_matches : tableau construit par buildBracket(format, cardinality(p_ranked), options) :
--   { "matches": [{ "index": 0, "round": 1, "stage": "main"|"third"|"placement"|"pool",
--                   "label": "Demi-finale 1", "template": "main"|"final",
--                   "a": { "kind": "seed", "seed": 1 } | { "kind": "winner"|"loser", "match": 0 },
--                   "b": …, "places": [1, 2] | null }, …],
--     "byes": [{ "seed": 1, "toMatch": 2, "side": "a" }, …] }   -- "byes" facultatif
-- Toute provenance « seed » (exemptions comprises) reçoit directement l'équipe de la tête de
-- série. Têtes de série : p_ranked dans l'ordre (seeding 'ranking'), ou tirage côté serveur
-- (seeding 'draw') ; le rang préliminaire de chaque équipe reste son rang dans p_ranked.
-- Périodes copiées du gabarit (finals.templates, défaut si absent) selon le « template ».
create or replace function public.final_qualify(
  p_tournament_id uuid,
  p_category_id uuid,
  p_ranked uuid[],
  p_matches jsonb
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_cfg jsonb;
  v_format text;
  v_n int := coalesce(cardinality(p_ranked), 0);
  v_eligible int;
  v_eligible_ids uuid[];
  v_expected int;
  v_seeds uuid[];
  v_ranks int[];
  v_templates jsonb;
  v_m record;
  v_match_id uuid;
  v_unit_categories uuid[];
  v_group uuid;
begin
  perform public._finals_guard(p_tournament_id, true);
  v_unit_categories := public._unit_categories(p_tournament_id, p_category_id);
  if cardinality(v_unit_categories) = 0 then
    raise exception 'CATEGORY_NOT_FOUND' using errcode = 'P0001';
  end if;

  select t.finals into v_cfg from public.tournaments t where t.id = p_tournament_id;
  v_format := v_cfg ->> 'format';
  if v_format is null
     or v_format not in ('final', 'semis', 'quarters', 'full_bracket', 'placement_all', 'final_pool') then
    raise exception 'FINALS_FORMAT_UNSUPPORTED' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.final_brackets fb where fb.tournament_id = p_tournament_id and fb.category_id = p_category_id
  ) then
    raise exception 'CATEGORY_QUALIFIED' using errcode = 'P0001';
  end if;

  -- « Première phase seulement » : le classement du groupe ne bouge plus une fois toutes ses
  -- rencontres saisies ; les rangs des qualifiés restent alors figés. Rencontres enregistrées
  -- (matches) et non celles de l'instantané publié : _finals_guard exige un planning publié à
  -- jour (_results_open : schedules.status 'published'), les deux listes sont alors les mêmes,
  -- rencontres libres de la table comprises : sans résultat, elles bloquent ici comme dans le
  -- panneau. Ateliers fermés exclus, comme le panneau (settledGroups).
  select c.play_group_id into v_group from public.tournament_categories c where c.id = p_category_id;
  if v_group is not null
     and (select count(*) from public.tournament_categories c where c.play_group_id = v_group) > 1
     and exists (
       select 1 from public.matches m
       where m.tournament_id = p_tournament_id and m.play_group_id = v_group
         and not exists (select 1 from public.match_results r where r.match_id = m.id)
         and not exists (
           select 1 from public.workshops w where w.id = m.workshop_id and w.closed_at is not null
         )
     ) then
    raise exception 'FINALS_GROUP_OPEN' using errcode = 'P0001';
  end if;

  -- Équipes éligibles : confirmées ou présentes des catégories de l'unité ET présentes dans les équipes
  -- du planning publié (published_snapshot -> 'teams', la liste que le navigateur classe) ;
  -- une équipe inscrite sur place après la publication n'est pas classée : elle ne se qualifie
  -- pas et ne bloque pas la qualification. Effectif attendu (qualifiersFor) borné à ces équipes.
  select coalesce(array_agg(tm.id), '{}') into v_eligible_ids
  from public.teams tm
  where tm.tournament_id = p_tournament_id and tm.category_id = any (v_unit_categories)
    and tm.status in ('confirmed', 'present')
    and exists (
      select 1
      from public.schedules s
      cross join lateral jsonb_array_elements(
        case when jsonb_typeof(s.published_snapshot -> 'teams') = 'array'
          then s.published_snapshot -> 'teams' else '[]'::jsonb end
      ) st
      where s.tournament_id = p_tournament_id and st.value ->> 'teamId' = tm.id::text
    );
  v_eligible := cardinality(v_eligible_ids);
  v_expected := least(v_eligible, case v_format
    when 'final' then 2
    when 'semis' then 4
    when 'quarters' then 8
    when 'final_pool' then case when jsonb_typeof(v_cfg -> 'qualifiers') = 'number'
      then floor((v_cfg ->> 'qualifiers')::numeric)::int else 0 end
    else v_eligible
  end);
  -- Bornes de forme : 64 qualifiés au plus (final_brackets.seeds), 20 au plus en poule finale
  -- (190 rencontres, sous la limite de 200 de _final_check_plan) ; refusées ici avec le code
  -- des qualifiés plutôt que par la contrainte ou la forme du tableau.
  if v_expected < 2
     or v_n > 64
     or (v_format = 'final_pool' and v_n > 20)
     or v_n <> v_expected
     or (select count(distinct u.id) from unnest(p_ranked) as u(id)) <> v_n
     or (select count(*) from unnest(p_ranked) as u(id) where u.id = any(v_eligible_ids)) <> v_n then
    raise exception 'FINALS_INVALID_TEAMS' using errcode = 'P0001';
  end if;

  perform public._final_check_plan(p_matches, v_n, v_format);

  if v_cfg ->> 'seeding' = 'draw' then
    select array_agg(u.id order by random()) into v_seeds from unnest(p_ranked) as u(id);
  else
    v_seeds := p_ranked;
  end if;
  select array_agg(array_position(p_ranked, s.id) order by s.ord) into v_ranks
  from unnest(v_seeds) with ordinality as s(id, ord);

  insert into public.final_brackets (tournament_id, category_id, seeds, prelim_ranks, qualified_by)
  values (p_tournament_id, p_category_id, v_seeds, v_ranks, v_uid);

  v_templates := v_cfg -> 'templates';
  if jsonb_typeof(v_templates -> 'main') is distinct from 'array'
     or jsonb_typeof(v_templates -> 'final') is distinct from 'array' then
    v_templates := public._final_default_templates();
  end if;

  for v_m in
    select e.value from jsonb_array_elements(p_matches -> 'matches') e order by (e.value ->> 'index')::int
  loop
    insert into public.final_matches (
      tournament_id, category_id, idx, round, stage, label, team_a, team_b, source_a, source_b, places
    ) values (
      p_tournament_id, p_category_id, (v_m.value ->> 'index')::int, (v_m.value ->> 'round')::int,
      v_m.value ->> 'stage', v_m.value ->> 'label',
      case when v_m.value -> 'a' ->> 'kind' = 'seed' then v_seeds[(v_m.value -> 'a' ->> 'seed')::int] end,
      case when v_m.value -> 'b' ->> 'kind' = 'seed' then v_seeds[(v_m.value -> 'b' ->> 'seed')::int] end,
      v_m.value -> 'a', v_m.value -> 'b',
      case when jsonb_typeof(v_m.value -> 'places') = 'array' then array[
        (v_m.value -> 'places' ->> 0)::int, (v_m.value -> 'places' ->> 1)::int
      ] end
    ) returning id into v_match_id;
    perform public._final_write_periods(v_match_id, v_templates -> (v_m.value ->> 'template'), false);
  end loop;

  -- Journal : identifiants seulement.
  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    v_uid, 'finals.qualified', 'tournament', p_tournament_id::text,
    jsonb_build_object(
      'tournament_id', p_tournament_id, 'category_id', p_category_id,
      'seeds', to_jsonb(v_seeds), 'draw', v_cfg ->> 'seeding' = 'draw'
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Lecture publique : une entrée par unité (redéfinie depuis 20261223001200)
-- ---------------------------------------------------------------------------

-- Redéfinie : une entrée de categories par unité qualifiée (categoryId = unitId = identifiant
-- de l'unité ; label = nom de la catégorie, ou du groupe : libellés joints par « + » dans
-- l'ordre sort_order) ; chaque tête de série porte la catégorie de son équipe (categoryId) ;
-- groups = groupes de plusieurs catégories ({ id, categoryIds, finalsMerged }), pour
-- retrouver les unités de qualification. Le reste à l'identique.
-- { groups, categories: [{ categoryId, unitId, label, seeds: [{ seed, teamId, prelimRank, categoryId }], matches: [{ id, idx,
-- round, stage, label, teamA, teamB, sourceA, sourceB, places, winner, decidedBy, forfeitTeam,
-- shootoutA, shootoutB, done, periods: [{ idx, label, workshopId, minutes, mode, extra,
-- scoreA, scoreB, winnerSide, launchedAt, entered }] }] }] } ; null si tournoi brouillon ou
-- planning non publié (mêmes conditions que public_results). Ni auteur, ni motif.
create or replace function public.public_finals(p_slug text) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_seeding text;
  v_templates jsonb;
  v_rule jsonb;
begin
  select t.id, case when t.finals ->> 'seeding' = 'draw' then 'draw' else 'ranking' end,
    t.finals -> 'templates'
  into v_id, v_seeding, v_templates
  from public.tournaments t
  join public.schedules s on s.tournament_id = t.id
  where t.slug = p_slug and t.status <> 'draft' and s.published_snapshot is not null;
  if v_id is null then
    return null;
  end if;
  -- versus : barème de la poule finale, le même qu'en phase préliminaire. Atelier « versus » de la
  -- première période des gabarits (main puis final), sinon premier atelier « versus » du tournoi,
  -- sinon défaut du livret UFOSTREET. Une règle sans ses trois valeurs est ignorée.
  select w.rule into v_rule
  from public.workshops w
  left join lateral (
    select min(p.ord) as ord
    from jsonb_array_elements(
      case when jsonb_typeof(v_templates -> 'main') = 'array' then v_templates -> 'main' else '[]'::jsonb end
      || case when jsonb_typeof(v_templates -> 'final') = 'array' then v_templates -> 'final' else '[]'::jsonb end
    ) with ordinality as p(value, ord)
    where p.value ->> 'workshopId' = w.id::text
  ) tpl on true
  where w.tournament_id = v_id and w.rule ->> 'type' = 'versus'
    and jsonb_typeof(w.rule -> 'win') = 'number'
    and jsonb_typeof(w.rule -> 'draw') = 'number'
    and jsonb_typeof(w.rule -> 'loss') = 'number'
  order by tpl.ord nulls last, w.sort_order, w.id
  limit 1;
  v_rule := coalesce(v_rule, '{"win":4,"draw":2,"loss":2}'::jsonb);
  return jsonb_build_object(
    'seeding', v_seeding,
    'versus', jsonb_build_object(
      'win', v_rule -> 'win',
      'draw', v_rule -> 'draw',
      'loss', v_rule -> 'loss',
      'tieCountsAsWin', coalesce(v_rule -> 'tieCountsAsWin' = 'true'::jsonb, false)
    ),
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', g.id, 'categoryIds', to_jsonb(g.category_ids), 'finalsMerged', g.finals_merged
        ) order by g.sort_order, g.id)
      from (
        select pg.id, pg.finals_merged,
          array_agg(c.id order by c.sort_order, c.label, c.id) category_ids, min(c.sort_order) sort_order
        from public.play_groups pg
        join public.tournament_categories c on c.play_group_id = pg.id
        where pg.tournament_id = v_id
        group by pg.id, pg.finals_merged
        having count(*) > 1
      ) g
    ), '[]'::jsonb),
    'categories', coalesce((
    select jsonb_agg(jsonb_build_object(
        'categoryId', fb.category_id,
        'unitId', fb.category_id,
        'label', u.label,
        'seeds', (
          select coalesce(jsonb_agg(jsonb_build_object(
              'seed', s.ord, 'teamId', s.team_id, 'prelimRank', fb.prelim_ranks[s.ord],
              'categoryId', (select tm.category_id from public.teams tm where tm.id = s.team_id)
            ) order by s.ord), '[]'::jsonb)
          from unnest(fb.seeds) with ordinality as s(team_id, ord)
        ),
        'matches', (
          select coalesce(jsonb_agg(jsonb_build_object(
              'id', fm.id,
              'idx', fm.idx,
              'round', fm.round,
              'stage', fm.stage,
              'label', fm.label,
              'teamA', fm.team_a,
              'teamB', fm.team_b,
              'sourceA', fm.source_a,
              'sourceB', fm.source_b,
              'places', to_jsonb(fm.places),
              'winner', fm.winner,
              'decidedBy', fm.decided_by,
              'forfeitTeam', fm.forfeit_team,
              'shootoutA', fm.shootout_a,
              'shootoutB', fm.shootout_b,
              'done', fm.done,
              'periods', (
                select coalesce(jsonb_agg(jsonb_build_object(
                    'idx', p.idx,
                    'label', p.label,
                    'workshopId', p.workshop_id,
                    'minutes', p.minutes,
                    'mode', p.mode,
                    'extra', p.extra,
                    'scoreA', p.score_a,
                    'scoreB', p.score_b,
                    'winnerSide', p.winner_side,
                    'launchedAt', p.launched_at,
                    'entered', p.entered_at is not null
                  ) order by p.idx), '[]'::jsonb)
                from public.final_periods p where p.match_id = fm.id
              )
            ) order by fm.idx), '[]'::jsonb)
          from public.final_matches fm
          where fm.tournament_id = fb.tournament_id and fm.category_id = fb.category_id
        )
      ) order by u.sort_order, u.label, fb.category_id)
    from public.final_brackets fb
    cross join lateral (
      select string_agg(c.label, ' + ' order by c.sort_order, c.label, c.id) label, min(c.sort_order) sort_order
      from public.tournament_categories c
      where c.id = any (public._unit_categories(fb.tournament_id, fb.category_id))
    ) u
    where fb.tournament_id = v_id and u.label is not null
  ), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------
-- Droits d'exécution (les fonctions redéfinies gardent les leurs)
-- ---------------------------------------------------------------------------

revoke all on function public._unit_of_category(uuid) from public, anon, authenticated, service_role;
revoke all on function public._unit_categories(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public._final_bracket_unit() from public, anon, authenticated, service_role;
revoke all on function public._category_delete_qualified() from public, anon, authenticated, service_role;
revoke all on function public._draw_projection(uuid[], uuid[]) from public, anon, authenticated, service_role;
