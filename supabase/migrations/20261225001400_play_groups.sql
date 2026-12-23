-- Rencontres entre catégories : groupes de rencontre (play_groups). Les catégories d'un
-- groupe jouent ensemble au planning et partagent un classement (spec
-- docs/superpowers/specs/2026-12-23-rencontres-intercategories-design.md, § 5.1 à 5.3, 5.5).
-- Les migrations jusqu'à 20261224001300 sont en production : rien n'y est modifié, les
-- fonctions à changer sont redéfinies ici avec la même signature (droits conservés).
--
-- Invariant : le groupe d'une catégorie seule a pour identifiant celui de la catégorie
-- (créé par déclencheur à l'insertion, rétabli quand une catégorie quitte un groupe
-- fusionné). Un groupe fusionné a un identifiant neuf. Les données existantes
-- (matches.category_id, tie_draws.category_id, instantanés publiés) restent donc valides :
-- leur valeur est aussi l'identifiant du groupe.
--
-- matches.category_id reste rempli pour une rencontre d'un groupe d'une seule catégorie
-- (= play_group_id) et vaut null pour un groupe fusionné ; le code en ligne avant la
-- fusion, qui l'écrit et le lit, continue de fonctionner.
--
-- « Catégorie qualifiée » devient « groupe qualifié » pour le planning (_group_qualified) :
-- un groupe dont une catégorie a un tableau final. Les verrous de la phase finale
-- (_finals_lock_*) restent par catégorie (migration suivante).

-- ---------------------------------------------------------------------------
-- Tables et colonnes
-- ---------------------------------------------------------------------------

-- finals_merged : fusionné jusqu'à la fin (le groupe est aussi l'unité de qualification) ;
-- toujours faux pour un groupe d'une seule catégorie.
create table public.play_groups (
  id uuid primary key,
  tournament_id uuid not null references public.tournaments on delete cascade,
  finals_merged boolean not null default false
);
create index play_groups_tournament_idx on public.play_groups (tournament_id);

revoke all on public.play_groups from public, anon, authenticated, service_role;
grant select on public.play_groups to authenticated, service_role;
alter table public.play_groups enable row level security;
create policy play_groups_select on public.play_groups
  for select to authenticated
  using ((select public.can_manage_tournament(tournament_id)));

-- Tournois existants : un groupe seul par catégorie.
insert into public.play_groups (id, tournament_id)
select c.id, c.tournament_id from public.tournament_categories c;

-- Clé différée : la suppression en cascade d'un tournoi (catégories et groupes) n'est pas
-- bloquée par l'ordre de traitement ; set_play_groups repointe puis supprime.
alter table public.tournament_categories
  add column play_group_id uuid
    constraint tournament_categories_play_group_id_fkey references public.play_groups
    deferrable initially deferred;
update public.tournament_categories set play_group_id = id;
-- Contrôle immédiat de la clé différée : sinon l'alter table suivant échoue sur une base
-- avec des données (« pending trigger events »).
set constraints public.tournament_categories_play_group_id_fkey immediate;
alter table public.tournament_categories alter column play_group_id set not null;
create index tournament_categories_play_group_idx on public.tournament_categories (play_group_id);

-- Le chargé modifie ses catégories en direct, jamais leur groupe (set_play_groups) ni leur
-- tournoi : update accordé colonne par colonne.
revoke update on public.tournament_categories from authenticated;
grant update (label, birth_year_min, birth_year_max, gender_rule, sort_order)
  on public.tournament_categories to authenticated;

-- Rencontres : groupe obligatoire ; catégorie seulement pour un groupe d'une catégorie.
-- Clé différée comme les autres clés de matches (supprimer un groupe encore planifié reste
-- refusé, à la validation).
alter table public.matches
  add column play_group_id uuid
    constraint matches_play_group_id_fkey references public.play_groups
    deferrable initially deferred;
update public.matches set play_group_id = category_id;
-- Contrôle immédiat de la clé différée : sinon l'alter table suivant échoue sur une base
-- avec des données (« pending trigger events »).
set constraints public.matches_play_group_id_fkey immediate;
alter table public.matches
  alter column play_group_id set not null,
  alter column category_id drop not null,
  add constraint matches_category_group_check check (category_id is null or category_id = play_group_id);
create index matches_play_group_idx on public.matches (play_group_id);

-- Tirage d'égalité : par groupe.
alter table public.tie_draws
  add column play_group_id uuid
    constraint tie_draws_play_group_id_fkey references public.play_groups on delete cascade;
update public.tie_draws set play_group_id = category_id;
alter table public.tie_draws drop constraint tie_draws_pkey;
alter table public.tie_draws
  alter column play_group_id set not null,
  alter column category_id drop not null,
  add constraint tie_draws_pkey primary key (tournament_id, play_group_id),
  add constraint tie_draws_category_group_check check (category_id is null or category_id = play_group_id);

-- ---------------------------------------------------------------------------
-- Déclencheurs : groupe seul d'une catégorie
-- ---------------------------------------------------------------------------

-- Insertion : groupe seul d'identifiant celui de la catégorie (valeur fournie ignorée).
create function public._category_play_group() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.play_groups (id, tournament_id) values (new.id, new.tournament_id);
  new.play_group_id := new.id;
  return new;
end;
$$;

-- Suppression : groupe devenu vide supprimé ; groupe fusionné réduit à une catégorie
-- remplacé par le groupe seul de celle-ci (une rencontre encore planifiée dans l'ancien
-- groupe fait échouer la suppression à la validation). Rien pendant la suppression en
-- cascade d'un tournoi.
create function public._category_play_group_cleanup() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_left uuid[];
begin
  if not exists (select 1 from public.tournaments t where t.id = old.tournament_id)
     or not exists (select 1 from public.play_groups g where g.id = old.play_group_id) then
    return null;
  end if;
  select array_agg(c.id) into v_left
  from public.tournament_categories c where c.play_group_id = old.play_group_id;
  if v_left is null then
    delete from public.play_groups where id = old.play_group_id;
  elsif cardinality(v_left) = 1 and v_left[1] <> old.play_group_id then
    insert into public.play_groups (id, tournament_id) values (v_left[1], old.tournament_id)
    on conflict (id) do update set finals_merged = false;
    update public.tournament_categories set play_group_id = v_left[1] where id = v_left[1];
    delete from public.play_groups where id = old.play_group_id;
  end if;
  return null;
end;
$$;

create trigger tournament_categories_play_group
  before insert on public.tournament_categories
  for each row execute function public._category_play_group();
create trigger tournament_categories_play_group_cleanup
  after delete on public.tournament_categories
  for each row execute function public._category_play_group_cleanup();

-- Rencontre insérée sans groupe (fonction antérieure à cette migration) : groupe de sa
-- catégorie.
create function public._match_play_group() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.play_group_id is null then
    select c.play_group_id into new.play_group_id
    from public.tournament_categories c where c.id = new.category_id;
  end if;
  return new;
end;
$$;

create trigger matches_play_group
  before insert on public.matches
  for each row execute function public._match_play_group();

-- ---------------------------------------------------------------------------
-- Aides internes
-- ---------------------------------------------------------------------------

-- Catégorie d'un groupe d'une seule catégorie ; null pour un groupe fusionné (ou inconnu).
create function public._group_category(p_group_id uuid) returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case when count(*) = 1 then (array_agg(c.id))[1] end
  from public.tournament_categories c where c.play_group_id = p_group_id;
$$;

-- Groupe qualifié : une de ses catégories (ou le groupe lui-même) a un tableau final.
create function public._group_qualified(p_tournament_id uuid, p_group_id uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.final_brackets fb
    left join public.tournament_categories c on c.id = fb.category_id
    where fb.tournament_id = p_tournament_id
      and (c.play_group_id = p_group_id or fb.category_id = p_group_id)
  );
$$;

-- ---------------------------------------------------------------------------
-- set_play_groups : composition des groupes et option de fusion
-- ---------------------------------------------------------------------------

-- p_groups = [{ "categoryIds": [uuid...], "finalsMerged": bool }], chaque catégorie du
-- tournoi exactement une fois (sinon PLAY_GROUPS_INVALID) ; tournoi terminé ou archivé :
-- PLAY_GROUPS_CLOSED. Une composition différente est refusée une fois le jeu
-- commencé (résultat saisi, forfait déclaré, créneau lancé, catégorie qualifiée :
-- PLAY_GROUPS_LOCKED) ; avec un planning enregistré, elle exige p_clear_schedule et
-- supprime alors le planning (rencontres, blocs, jours, brouillon, version publiée,
-- tirages d'égalité, premiers tours et absences) dans la même transaction. Un groupe dont
-- la composition ne change pas garde son identifiant ; son option de fusion ne change plus
-- dès qu'une de ses catégories est qualifiée (PLAY_GROUPS_QUALIFIED).
create function public.set_play_groups(
  p_tournament_id uuid,
  p_groups jsonb,
  p_clear_schedule boolean default false
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_cats uuid[];
  v_ords int[];
  v_changed boolean;
  v_cleared boolean := false;
  v_group_ids uuid[] := '{}';
  v_gid uuid;
  v_merged boolean;
  v_status text;
  g record;
begin
  if v_uid is null or p_tournament_id is null or not public.can_manage_tournament(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  -- Sérialise avec save_schedule, save_schedule_rest et publish_schedule (FOR NO KEY UPDATE).
  select t.status into v_status from public.tournaments t where t.id = p_tournament_id for update;
  if not found then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_status in ('finished', 'archived') then
    raise exception 'PLAY_GROUPS_CLOSED' using errcode = 'P0001';
  end if;

  begin
    if jsonb_typeof(p_groups) is distinct from 'array'
       or jsonb_array_length(p_groups) not between 1 and 200
       or exists (
         select 1 from jsonb_array_elements(p_groups) e(value)
         where jsonb_typeof(e.value) <> 'object'
            or jsonb_typeof(e.value -> 'categoryIds') is distinct from 'array'
            or jsonb_array_length(e.value -> 'categoryIds') = 0
            or coalesce(jsonb_typeof(e.value -> 'finalsMerged'), 'boolean') <> 'boolean'
            or exists (
              select 1 from jsonb_array_elements(e.value -> 'categoryIds') x(value)
              where jsonb_typeof(x.value) <> 'string'
            )
       ) then
      raise exception 'PLAY_GROUPS_INVALID' using errcode = 'P0001';
    end if;
    select array_agg((x.value #>> '{}')::uuid order by e.ord, x.ord), array_agg(e.ord::int order by e.ord, x.ord)
      into v_cats, v_ords
    from jsonb_array_elements(p_groups) with ordinality e(value, ord)
    cross join lateral jsonb_array_elements(e.value -> 'categoryIds') with ordinality x(value, ord);
  exception
    when sqlstate 'P0001' then
      raise;
    when data_exception then
      raise exception 'PLAY_GROUPS_INVALID' using errcode = 'P0001';
  end;
  if cardinality(v_cats) <> (select count(distinct u.id) from unnest(v_cats) u(id))
     or cardinality(v_cats) <> (
       select count(*) from public.tournament_categories c where c.tournament_id = p_tournament_id
     )
     or exists (
       select 1 from unnest(v_cats) u(id)
       where not exists (
         select 1 from public.tournament_categories c where c.id = u.id and c.tournament_id = p_tournament_id
       )
     ) then
    raise exception 'PLAY_GROUPS_INVALID' using errcode = 'P0001';
  end if;

  -- Composition : ensembles de catégories, ordre indifférent.
  with wanted as (
    select array_agg(u.id order by u.id) cats from unnest(v_cats, v_ords) u(id, ord) group by u.ord
  ),
  current_groups as (
    select array_agg(c.id order by c.id) cats
    from public.tournament_categories c where c.tournament_id = p_tournament_id
    group by c.play_group_id
  )
  select exists (select cats from wanted except select cats from current_groups)
      or exists (select cats from current_groups except select cats from wanted)
    into v_changed;

  if v_changed then
    if exists (select 1 from public.matches m where m.tournament_id = p_tournament_id and m.result_locked)
       or exists (
         select 1 from public.match_results r join public.matches m on m.id = r.match_id
         where m.tournament_id = p_tournament_id
       )
       or exists (select 1 from public.story_results s where s.tournament_id = p_tournament_id)
       -- Forfaits déclarés (jour J) : la suppression du planning les perdrait.
       or exists (
         select 1 from public.match_forfeits f join public.matches m on m.id = f.match_id
         where m.tournament_id = p_tournament_id
       )
       or exists (
         select 1 from public.live_state ls
         where ls.tournament_id = p_tournament_id
           and jsonb_typeof(ls.launched) = 'array' and jsonb_array_length(ls.launched) > 0
       )
       or exists (select 1 from public.final_brackets fb where fb.tournament_id = p_tournament_id) then
      raise exception 'PLAY_GROUPS_LOCKED' using errcode = 'P0001';
    end if;
    if exists (select 1 from public.schedules s where s.tournament_id = p_tournament_id)
       or exists (select 1 from public.schedule_days sd where sd.tournament_id = p_tournament_id) then
      if not coalesce(p_clear_schedule, false) then
        raise exception 'PLAY_GROUPS_SCHEDULE_EXISTS' using errcode = 'P0001';
      end if;
      delete from public.matches where tournament_id = p_tournament_id;
      delete from public.schedule_breaks where tournament_id = p_tournament_id;
      delete from public.schedule_days where tournament_id = p_tournament_id;
      delete from public.schedules where tournament_id = p_tournament_id;
      delete from public.tie_draws where tournament_id = p_tournament_id;
      update public.teams set schedule_from_round = null, schedule_absences = '[]'
      where tournament_id = p_tournament_id
        and (schedule_from_round is not null or schedule_absences <> '[]'::jsonb);
      v_cleared := true;
    end if;
  end if;

  -- Écriture : groupe seul = identifiant de la catégorie ; groupe inchangé gardé ; sinon neuf.
  for g in
    select w.ord, w.cats,
      coalesce((p_groups -> (w.ord - 1) ->> 'finalsMerged')::boolean, false) as finals_merged,
      (
        select pg.id from public.play_groups pg
        where pg.tournament_id = p_tournament_id
          and (
            select array_agg(c.id order by c.id) from public.tournament_categories c where c.play_group_id = pg.id
          ) = w.cats
      ) as existing
    from (
      select u.ord, array_agg(u.id order by u.id) cats
      from unnest(v_cats, v_ords) u(id, ord) group by u.ord
    ) w
    order by w.ord
  loop
    v_merged := cardinality(g.cats) > 1 and g.finals_merged;
    if cardinality(g.cats) = 1 then
      v_gid := g.cats[1];
      insert into public.play_groups (id, tournament_id) values (v_gid, p_tournament_id)
      on conflict (id) do nothing;
    elsif g.existing is not null then
      v_gid := g.existing;
      if (select pg.finals_merged from public.play_groups pg where pg.id = v_gid) <> v_merged then
        if public._group_qualified(p_tournament_id, v_gid) then
          raise exception 'PLAY_GROUPS_QUALIFIED' using errcode = 'P0001';
        end if;
        update public.play_groups set finals_merged = v_merged where id = v_gid;
      end if;
    else
      v_gid := gen_random_uuid();
      insert into public.play_groups (id, tournament_id, finals_merged) values (v_gid, p_tournament_id, v_merged);
    end if;
    update public.tournament_categories set play_group_id = v_gid
    where id = any (g.cats) and play_group_id <> v_gid;
    v_group_ids := array_append(v_group_ids, v_gid);
  end loop;
  -- Groupes devenus vides seulement (jamais celui d'une catégorie insérée entre-temps).
  delete from public.play_groups pg
  where pg.tournament_id = p_tournament_id
    and pg.id <> all (v_group_ids)
    and not exists (select 1 from public.tournament_categories c where c.play_group_id = pg.id);

  -- Journal : identifiants et compteurs seulement.
  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    v_uid, 'play_groups.set', 'tournament', p_tournament_id::text,
    jsonb_build_object(
      'tournament_id', p_tournament_id, 'groups', cardinality(v_group_ids),
      'group_ids', to_jsonb(v_group_ids), 'schedule_cleared', v_cleared
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- duplicate_tournament : copie aussi les groupes fusionnés (redéfinie depuis 20261205000900)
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
      starts_on, ends_on, location, description, status, settings, finals, created_by
    ) values (
      v_src.committee_id, v_src.program_id, v_season_id, p_slug, p_name, v_src.event_type,
      p_starts_on, p_ends_on, v_src.location, v_src.description, 'draft',
      v_settings, v_src.finals, v_uid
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
-- save_schedule : par groupe (redéfinie depuis 20261205000900)
-- ---------------------------------------------------------------------------

-- Changements : chaque rencontre porte groupId (à défaut categoryId, charge utile d'un
-- onglet ouvert avant les groupes : c'est alors aussi l'identifiant du groupe seul) ; une
-- équipe hors du groupe de la rencontre → SCHEDULE_CATEGORY_MIX ; une journée qui contient
-- une partie seulement d'un groupe → SCHEDULE_GROUP_SPLIT_DAY ; un groupe joue un jour qui
-- contient ses catégories.
create or replace function public.save_schedule(
  p_tournament_id uuid,
  p_expected_revision int,
  p_schedule jsonb
) returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_t public.tournaments;
  v_revision int;
  v_settings jsonb;
  v_scenario text;
  v_odd text;
  v_round_minutes int;
  v_prev_teams uuid[];
  v_rounds int;
  v_break_ids uuid[] := '{}';
  v_break_id uuid;
  v_break_idx int;
  v_match_id uuid;
  v_cat uuid[];
  v_kind text;
  v_format text;
  v_ws_id uuid;
  v_ws_tournament uuid;
  v_ws_in_rotation boolean;
  v_ws_rule text;
  v_ws_family text;
  v_ws_format text;
  v_phase text;
  v_round int;
  v_group uuid;
  v_category uuid;
  v_n_teams int;
  v_team_status text;
  v_team_group uuid;
  v_team_tournament uuid;
  v_team_id uuid;
  v_constraint text;
  v_n_days int;
  v_n_breaks int;
  v_n_matches int;
  d record;
  b record;
  m record;
  tm record;
begin
  -- Tournoi inconnu et absence de droits renvoient le même code.
  if v_uid is null or p_tournament_id is null or not public.can_manage_tournament(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  -- Verrou de ligne sur le tournoi (FOR NO KEY UPDATE) : sérialise les enregistrements et
  -- publications concurrents d'un même tournoi. Il est compatible avec le FOR KEY SHARE que
  -- prennent les clés étrangères, donc il ne bloque pas les inscriptions ; il entre en
  -- conflit avec un autre FOR NO KEY UPDATE / UPDATE sur la même ligne.
  select * into v_t from public.tournaments t where t.id = p_tournament_id for no key update;
  if not found then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_t.status in ('finished', 'archived') then
    raise exception 'SCHEDULE_TOURNAMENT_CLOSED' using errcode = 'P0001';
  end if;

  select s.revision into v_revision from public.schedules s where s.tournament_id = p_tournament_id;
  v_revision := coalesce(v_revision, 0);
  if p_expected_revision is null or p_expected_revision <> v_revision then
    raise exception 'SCHEDULE_STALE' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.matches mt where mt.tournament_id = p_tournament_id and mt.result_locked) then
    raise exception 'SCHEDULE_RESULTS_LOCKED' using errcode = 'P0001';
  end if;

  -- Équipes déjà au planning : une équipe forfait y reste.
  select coalesce(array_agg(distinct mt.team_id), '{}') into v_prev_teams
  from public.match_teams mt
  join public.matches ma on ma.id = mt.match_id
  where ma.tournament_id = p_tournament_id;

  -- Tout défaut de forme de la charge utile (classes SQLSTATE 22 : données, 23 : intégrité)
  -- devient SCHEDULE_INVALID ; les codes métier (P0001) et toute autre erreur passent tels quels.
  begin
    if jsonb_typeof(p_schedule) <> 'object'
       or jsonb_typeof(p_schedule -> 'settings') <> 'object'
       or jsonb_typeof(p_schedule -> 'days') <> 'array'
       or coalesce(jsonb_typeof(p_schedule -> 'breaks'), 'array') <> 'array'
       or coalesce(jsonb_typeof(p_schedule -> 'matches'), 'array') <> 'array' then
      raise exception 'SCHEDULE_INVALID' using errcode = 'P0001';
    end if;
    v_settings := p_schedule -> 'settings';
    v_scenario := v_settings ->> 'scenario';
    v_odd := coalesce(v_settings ->> 'oddTeamMode', 'bye');
    v_round_minutes := (p_schedule ->> 'roundMinutes')::int;
    if v_scenario is null or v_round_minutes is null
       or jsonb_array_length(p_schedule -> 'days') > 31
       or jsonb_array_length(coalesce(p_schedule -> 'breaks', '[]')) > 300
       or jsonb_array_length(coalesce(p_schedule -> 'matches', '[]')) > 3000 then
      raise exception 'SCHEDULE_INVALID' using errcode = 'P0001';
    end if;
    if jsonb_array_length(p_schedule -> 'days') = 0 then
      raise exception 'SCHEDULE_EMPTY' using errcode = 'P0001';
    end if;

    -- Remplacement : on repart d'un planning vide (les rencontres d'abord, puis les
    -- blocs, puis les jours ; match_teams suit en cascade).
    delete from public.matches where tournament_id = p_tournament_id;
    delete from public.schedule_breaks where tournament_id = p_tournament_id;
    delete from public.schedule_days where tournament_id = p_tournament_id;

    insert into public.schedules (
      tournament_id, settings, scenario, round_minutes, odd_team_mode, seed, revision, status, updated_at
    ) values (
      p_tournament_id, v_settings, v_scenario, v_round_minutes, v_odd,
      coalesce((v_settings ->> 'seed')::bigint, 0), 1, 'draft', now()
    )
    on conflict (tournament_id) do update set
      settings = excluded.settings,
      scenario = excluded.scenario,
      round_minutes = excluded.round_minutes,
      odd_team_mode = excluded.odd_team_mode,
      seed = excluded.seed,
      revision = public.schedules.revision + 1,
      status = 'draft',
      updated_at = now()
    returning revision into v_revision;

    -- Jours
    for d in select e.value from jsonb_array_elements(p_schedule -> 'days') as e(value) loop
      if (d.value ->> 'date')::date < v_t.starts_on or (d.value ->> 'date')::date > v_t.ends_on then
        raise exception 'SCHEDULE_DAY_OUT_OF_RANGE' using errcode = 'P0001';
      end if;
      v_cat := case
        when jsonb_typeof(d.value -> 'categoryIds') = 'array'
          then array(select jsonb_array_elements_text(d.value -> 'categoryIds')::uuid)
        else null
      end;
      if v_cat is not null and exists (
        select 1 from unnest(v_cat) as c(id)
        where not exists (
          select 1 from public.tournament_categories tc
          where tc.id = c.id and tc.tournament_id = p_tournament_id
        )
      ) then
        raise exception 'SCHEDULE_INVALID' using errcode = 'P0001';
      end if;
      -- Les catégories d'un groupe jouent les mêmes jours.
      if v_cat is not null and exists (
        select 1 from public.tournament_categories tc
        where tc.tournament_id = p_tournament_id
          and tc.id <> all (v_cat)
          and tc.play_group_id in (
            select o.play_group_id from public.tournament_categories o where o.id = any (v_cat)
          )
      ) then
        raise exception 'SCHEDULE_GROUP_SPLIT_DAY' using errcode = 'P0001';
      end if;
      insert into public.schedule_days (
        tournament_id, day_index, date, start_time, target_end_time, round_count, category_ids
      ) values (
        p_tournament_id,
        (d.value ->> 'dayIndex')::int,
        (d.value ->> 'date')::date,
        (d.value ->> 'startTime')::time,
        (d.value ->> 'targetEndTime')::time,
        (d.value ->> 'roundCount')::int,
        v_cat
      );
    end loop;
    select coalesce(sum(sd.round_count), 0)::int into v_rounds
    from public.schedule_days sd where sd.tournament_id = p_tournament_id;

    -- Blocs du déroulé (l'ordre du tableau fixe breakIndex, base 0)
    for b in select e.value from jsonb_array_elements(coalesce(p_schedule -> 'breaks', '[]')) as e(value) loop
      v_kind := b.value ->> 'kind';
      if (b.value ->> 'afterRound')::int not between 0 and v_rounds then
        raise exception 'SCHEDULE_ROUND_OUT_OF_RANGE' using errcode = 'P0001';
      end if;
      v_ws_id := null;
      v_format := null;
      if v_kind = 'rupture' then
        v_ws_id := (b.value ->> 'workshopId')::uuid;
        select w.tournament_id, a.family_id, a.rupture_format
          into v_ws_tournament, v_ws_family, v_ws_format
        from public.workshops w
        join public.activities a on a.id = w.activity_id
        where w.id = v_ws_id;
        if not found or v_ws_tournament <> p_tournament_id or v_ws_family <> 'rupture' then
          raise exception 'SCHEDULE_WORKSHOP_INVALID' using errcode = 'P0001';
        end if;
        v_format := coalesce(b.value ->> 'ruptureFormat', v_ws_format);
      end if;
      insert into public.schedule_breaks (
        tournament_id, day_index, after_round, kind, label, minutes, sort_order, workshop_id, rupture_format
      ) values (
        p_tournament_id,
        (b.value ->> 'dayIndex')::int,
        (b.value ->> 'afterRound')::int,
        v_kind,
        coalesce(b.value ->> 'label', ''),
        (b.value ->> 'minutes')::int,
        coalesce((b.value ->> 'sortOrder')::int, 0),
        v_ws_id,
        v_format
      ) returning id into v_break_id;
      v_break_ids := array_append(v_break_ids, v_break_id);
    end loop;

    -- Un bloc se place dans la journée à laquelle il appartient : jour 1 accepte 0..r1 ;
    -- jour d > 1 accepte r0..r1 (r0 = tours des jours précédents : fin de la veille = début
    -- de journée). dayIndex lève l'ambiguïté ; un tour d'une autre journée est refusé.
    if exists (
      select 1
      from public.schedule_breaks sb
      join (
        select sd.day_index,
          sum(sd.round_count) over (order by sd.day_index) - sd.round_count as r0,
          sum(sd.round_count) over (order by sd.day_index) as r1
        from public.schedule_days sd where sd.tournament_id = p_tournament_id
      ) dc on dc.day_index = sb.day_index
      where sb.tournament_id = p_tournament_id
        and (sb.after_round < dc.r0 or sb.after_round > dc.r1)
    ) then
      raise exception 'SCHEDULE_ROUND_OUT_OF_RANGE' using errcode = 'P0001';
    end if;

    -- Rencontres
    for m in select e.value from jsonb_array_elements(coalesce(p_schedule -> 'matches', '[]')) as e(value) loop
      v_phase := m.value ->> 'phase';
      if v_phase not in ('rotation', 'rupture') or jsonb_typeof(m.value -> 'teams') <> 'array' then
        raise exception 'SCHEDULE_INVALID' using errcode = 'P0001';
      end if;
      v_n_teams := jsonb_array_length(m.value -> 'teams');
      if v_n_teams < 1 or v_n_teams > 64 then
        raise exception 'SCHEDULE_TEAM_INVALID' using errcode = 'P0001';
      end if;

      v_ws_id := (m.value ->> 'workshopId')::uuid;
      select w.tournament_id, w.in_rotation, w.rule ->> 'type', a.family_id
        into v_ws_tournament, v_ws_in_rotation, v_ws_rule, v_ws_family
      from public.workshops w
      join public.activities a on a.id = w.activity_id
      where w.id = v_ws_id;
      if not found or v_ws_tournament <> p_tournament_id then
        raise exception 'SCHEDULE_WORKSHOP_INVALID' using errcode = 'P0001';
      end if;

      v_group := coalesce(m.value ->> 'groupId', m.value ->> 'categoryId')::uuid;
      if not exists (
        select 1 from public.play_groups pg
        where pg.id = v_group and pg.tournament_id = p_tournament_id
      ) then
        raise exception 'SCHEDULE_INVALID' using errcode = 'P0001';
      end if;
      v_category := public._group_category(v_group);

      v_round := null;
      v_break_id := null;
      if v_phase = 'rotation' then
        if not v_ws_in_rotation then
          raise exception 'SCHEDULE_WORKSHOP_INVALID' using errcode = 'P0001';
        end if;
        v_round := (m.value ->> 'round')::int;
        if v_round is null or v_round not between 1 and v_rounds then
          raise exception 'SCHEDULE_ROUND_OUT_OF_RANGE' using errcode = 'P0001';
        end if;
        if v_n_teams not between 2 and 3 then
          raise exception 'SCHEDULE_TEAM_INVALID' using errcode = 'P0001';
        end if;
        if v_n_teams = 3 and v_ws_rule = 'versus' then
          raise exception 'SCHEDULE_TRIO_NOT_ALLOWED' using errcode = 'P0001';
        end if;
      else
        v_break_idx := (m.value ->> 'breakIndex')::int;
        if v_break_idx is null or v_break_idx not between 0 and coalesce(array_length(v_break_ids, 1), 0) - 1 then
          raise exception 'SCHEDULE_INVALID' using errcode = 'P0001';
        end if;
        v_break_id := v_break_ids[v_break_idx + 1];
        if v_ws_family <> 'rupture' or not exists (
          select 1 from public.schedule_breaks sb
          where sb.id = v_break_id and sb.kind = 'rupture' and sb.workshop_id = v_ws_id
        ) then
          raise exception 'SCHEDULE_WORKSHOP_INVALID' using errcode = 'P0001';
        end if;
      end if;

      begin
        insert into public.matches (tournament_id, phase, round, break_id, workshop_id, category_id, play_group_id)
        values (p_tournament_id, v_phase, v_round, v_break_id, v_ws_id, v_category, v_group)
        returning id into v_match_id;
      exception when unique_violation then
        raise exception 'SCHEDULE_WORKSHOP_TWICE_IN_ROUND' using errcode = 'P0001';
      end;

      for tm in
        select e.value, e.ordinality
        from jsonb_array_elements(m.value -> 'teams') with ordinality as e(value, ordinality)
      loop
        v_team_id := (tm.value ->> 'teamId')::uuid;
        select t.status, c.play_group_id, t.tournament_id
          into v_team_status, v_team_group, v_team_tournament
        from public.teams t
        join public.tournament_categories c on c.id = t.category_id
        where t.id = v_team_id;
        if not found or v_team_tournament <> p_tournament_id
           or not (v_team_status in ('confirmed', 'present')
                   or (v_team_status = 'forfeit' and v_team_id = any (v_prev_teams))) then
          raise exception 'SCHEDULE_TEAM_INVALID' using errcode = 'P0001';
        end if;
        if v_team_group <> v_group then
          raise exception 'SCHEDULE_CATEGORY_MIX' using errcode = 'P0001';
        end if;
        begin
          insert into public.match_teams (match_id, team_id, position, planned_at)
          values (
            v_match_id, v_team_id,
            coalesce((tm.value ->> 'position')::int, tm.ordinality::int),
            (tm.value ->> 'plannedAt')::timestamptz
          );
        exception when unique_violation then
          get stacked diagnostics v_constraint = constraint_name;
          if v_constraint = 'match_teams_position_key' then
            raise exception 'SCHEDULE_TEAM_INVALID' using errcode = 'P0001';
          end if;
          raise exception 'SCHEDULE_TEAM_TWICE_IN_ROUND' using errcode = 'P0001';
        end;
      end loop;
    end loop;

    -- Une équipe au plus une fois par tour (rotation) et par bloc (rupture).
    if exists (
      select 1
      from public.match_teams mt
      join public.matches ma on ma.id = mt.match_id
      where ma.tournament_id = p_tournament_id
      group by mt.team_id, ma.phase, coalesce(ma.round::text, ma.break_id::text)
      having count(*) > 1
    ) then
      raise exception 'SCHEDULE_TEAM_TWICE_IN_ROUND' using errcode = 'P0001';
    end if;

    -- Catégories du jour : une rencontre n'est planifiée que pour un groupe qui joue ce
    -- jour-là (ses catégories, toutes présentes ou toutes absentes : contrôle des jours).
    if exists (
      select 1
      from public.matches ma
      join (
        select sd.day_index, sd.category_ids,
          sum(sd.round_count) over (order by sd.day_index) - sd.round_count as r0,
          sum(sd.round_count) over (order by sd.day_index) as r1
        from public.schedule_days sd where sd.tournament_id = p_tournament_id
      ) dc on (ma.phase = 'rotation' and ma.round > dc.r0 and ma.round <= dc.r1)
           or (ma.phase = 'rupture' and dc.day_index = (
                 select sb.day_index from public.schedule_breaks sb where sb.id = ma.break_id))
      where ma.tournament_id = p_tournament_id
        and dc.category_ids is not null
        and not exists (
          select 1 from public.tournament_categories tc
          where tc.play_group_id = ma.play_group_id and tc.id = any (dc.category_ids)
        )
    ) then
      raise exception 'SCHEDULE_CATEGORY_MIX' using errcode = 'P0001';
    end if;
  exception
    when sqlstate 'P0001' then
      raise;
    when data_exception or integrity_constraint_violation then
      raise exception 'SCHEDULE_INVALID' using errcode = 'P0001';
  end;

  select count(*)::int into v_n_days from public.schedule_days where tournament_id = p_tournament_id;
  select count(*)::int into v_n_breaks from public.schedule_breaks where tournament_id = p_tournament_id;
  select count(*)::int into v_n_matches from public.matches where tournament_id = p_tournament_id;

  -- Journal : identifiants et compteurs seulement (ni noms d'équipes ni données de joueur·ses).
  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    v_uid, 'schedule.saved', 'schedule', p_tournament_id::text,
    jsonb_build_object(
      'tournament_id', p_tournament_id, 'revision', v_revision,
      'days', v_n_days, 'breaks', v_n_breaks, 'matches', v_n_matches
    )
  );
  return v_revision;
end;
$$;

-- ---------------------------------------------------------------------------
-- Recalcul de la suite : par groupe (redéfinies depuis 20261224001300)
-- ---------------------------------------------------------------------------

-- Indices des blocs figés (triés) : lancés, avec un résultat, au format libre, ou avec une
-- rencontre d'un groupe qualifié.
create or replace function public._frozen_break_indexes(p_tournament_id uuid) returns int[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(b.break_index order by b.break_index), '{}')
  from public._schedule_break_order(p_tournament_id) b
  where b.rupture_format = 'free'
     or exists (
       select 1 from public.matches m
       where m.break_id = b.break_id
         and (m.result_locked or public._group_qualified(p_tournament_id, m.play_group_id))
     )
     or exists (
       select 1
       from public.live_state ls
       cross join lateral jsonb_array_elements(ls.launched) e
       where ls.tournament_id = p_tournament_id
         and e.value ->> 'kind' = 'break'
         and e.value ->> 'breakIndex' = b.break_index::text
     );
$$;

-- Changements : groupe de la rencontre (groupId, à défaut categoryId), équipes du groupe,
-- groupe qualifié (CATEGORY_QUALIFIED) et jours par groupe, comme save_schedule.
create or replace function public.save_schedule_rest(
  p_tournament_id uuid,
  p_expected_revision int,
  p_from_round int,
  p_schedule jsonb,
  p_snapshot jsonb default null
) returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_t public.tournaments;
  v_revision int;
  v_rounds int;
  v_first int;
  v_frozen int[];
  v_open_breaks uuid[];
  v_prev_teams uuid[];
  v_deleted uuid[];
  v_forfeits int;
  v_inserted int := 0;
  v_added int := 0;
  v_version int;
  v_new_teams uuid[] := '{}';
  v_match_id uuid;
  v_break_id uuid;
  v_break_idx int;
  v_ws_id uuid;
  v_ws_tournament uuid;
  v_ws_in_rotation boolean;
  v_ws_rule text;
  v_ws_family text;
  v_ws_closed timestamptz;
  v_phase text;
  v_round int;
  v_group uuid;
  v_category uuid;
  v_n_teams int;
  v_team_status text;
  v_team_group uuid;
  v_team_tournament uuid;
  v_team_id uuid;
  v_constraint text;
  m record;
  tm record;
begin
  -- Tournoi inconnu et absence de droits renvoient le même code.
  if v_uid is null or p_tournament_id is null or not public.can_manage_tournament(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  -- Même verrou que save_schedule et publish_schedule. Il attend aussi les saisies, le
  -- chrono et les rencontres libres en cours (FOR SHARE) : un tour lancé ou un résultat
  -- saisi pendant le calcul est vu ci-dessous.
  select * into v_t from public.tournaments t where t.id = p_tournament_id for no key update;
  if not found then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_t.status in ('finished', 'archived') then
    raise exception 'SCHEDULE_TOURNAMENT_CLOSED' using errcode = 'P0001';
  end if;

  -- 1. Révision
  select s.revision into v_revision from public.schedules s where s.tournament_id = p_tournament_id;
  if p_expected_revision is null or p_expected_revision <> coalesce(v_revision, 0) then
    raise exception 'SCHEDULE_STALE' using errcode = 'P0001';
  end if;
  if v_revision is null then
    raise exception 'SCHEDULE_EMPTY' using errcode = 'P0001';
  end if;

  -- 2. Premier tour recalculable côté serveur
  select coalesce(sum(sd.round_count), 0)::int into v_rounds
  from public.schedule_days sd where sd.tournament_id = p_tournament_id;
  v_first := public._first_recalculable_round(p_tournament_id);
  if v_first is null then
    raise exception 'SCHEDULE_NOTHING_TO_RECALCULATE' using errcode = 'P0001';
  end if;
  if p_from_round is null or p_from_round < 1 or p_from_round > v_rounds then
    raise exception 'SCHEDULE_INVALID' using errcode = 'P0001';
  end if;
  if p_from_round < v_first then
    raise exception 'SCHEDULE_ROUND_STARTED' using errcode = 'P0001';
  end if;

  if jsonb_typeof(p_schedule) is distinct from 'object'
     or coalesce(jsonb_typeof(p_schedule -> 'matches'), 'array') <> 'array'
     or jsonb_array_length(coalesce(p_schedule -> 'matches', '[]')) > 3000 then
    raise exception 'SCHEDULE_INVALID' using errcode = 'P0001';
  end if;
  if p_snapshot is not null and v_t.status = 'draft' then
    raise exception 'SCHEDULE_TOURNAMENT_DRAFT' using errcode = 'P0001';
  end if;
  -- Sans instantané le planning repasse en brouillon, ce qui fermerait la table : refusé dès
  -- que le jeu a commencé (le navigateur a calculé avant le lancement ou la saisie).
  if p_snapshot is null and (
    exists (
      select 1 from public.live_state ls
      where ls.tournament_id = p_tournament_id
        and jsonb_typeof(ls.launched) = 'array' and jsonb_array_length(ls.launched) > 0
    )
    or exists (select 1 from public.matches ma where ma.tournament_id = p_tournament_id and ma.result_locked)
  ) then
    raise exception 'SCHEDULE_ROUND_STARTED' using errcode = 'P0001';
  end if;

  -- 3. Ce qui est remplacé : rencontres des tours ≥ p_from_round et des blocs de rupture
  -- non figés. Un groupe qualifié n'y perd aucune rencontre.
  v_frozen := public._frozen_break_indexes(p_tournament_id);
  select coalesce(array_agg(b.break_id), '{}') into v_open_breaks
  from public._schedule_break_order(p_tournament_id) b
  where b.kind = 'rupture' and b.break_index <> all (v_frozen);

  select coalesce(array_agg(ma.id), '{}') into v_deleted
  from public.matches ma
  where ma.tournament_id = p_tournament_id
    and ((ma.phase = 'rotation' and ma.round >= p_from_round)
         or (ma.phase = 'rupture' and ma.break_id = any (v_open_breaks)));
  if exists (
    select 1 from public.matches ma
    where ma.id = any (v_deleted) and public._group_qualified(p_tournament_id, ma.play_group_id)
  ) then
    raise exception 'CATEGORY_QUALIFIED' using errcode = 'P0001';
  end if;

  -- Liste précédente, avant l'écriture : instantané publié et rencontres enregistrées, sauf
  -- celles des blocs libres (la table peut y placer une équipe jamais planifiée).
  select coalesce(array_agg(distinct x.team_id), '{}') into v_prev_teams
  from (
    select (e.value ->> 'teamId')::uuid as team_id
    from public.schedules s
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(s.published_snapshot -> 'teams') = 'array'
        then s.published_snapshot -> 'teams' else '[]'::jsonb end) e
    where s.tournament_id = p_tournament_id
      and jsonb_typeof(e.value -> 'teamId') = 'string'
    union
    select mt.team_id
    from public.match_teams mt
    join public.matches ma on ma.id = mt.match_id
    left join public.schedule_breaks sb on sb.id = ma.break_id
    where ma.tournament_id = p_tournament_id
      and sb.rupture_format is distinct from 'free'
  ) x;

  select count(*)::int into v_forfeits from public.match_forfeits mf where mf.match_id = any (v_deleted);

  -- 4 et 5. Contrôle et écriture des rencontres. Tout défaut de forme (classes SQLSTATE 22 :
  -- données, 23 : intégrité) devient SCHEDULE_INVALID ; les codes métier passent tels quels.
  begin
    delete from public.matches where id = any (v_deleted);

    for m in select e.value from jsonb_array_elements(coalesce(p_schedule -> 'matches', '[]')) as e(value) loop
      v_phase := m.value ->> 'phase';
      if v_phase is null or v_phase not in ('rotation', 'rupture')
         or jsonb_typeof(m.value -> 'teams') is distinct from 'array' then
        raise exception 'SCHEDULE_INVALID' using errcode = 'P0001';
      end if;
      v_n_teams := jsonb_array_length(m.value -> 'teams');
      if v_n_teams < 1 or v_n_teams > 64 then
        raise exception 'SCHEDULE_TEAM_INVALID' using errcode = 'P0001';
      end if;

      v_group := coalesce(m.value ->> 'groupId', m.value ->> 'categoryId')::uuid;
      if not exists (
        select 1 from public.play_groups pg
        where pg.id = v_group and pg.tournament_id = p_tournament_id
      ) then
        raise exception 'SCHEDULE_INVALID' using errcode = 'P0001';
      end if;
      if public._group_qualified(p_tournament_id, v_group) then
        raise exception 'CATEGORY_QUALIFIED' using errcode = 'P0001';
      end if;
      v_category := public._group_category(v_group);

      v_ws_id := (m.value ->> 'workshopId')::uuid;
      select w.tournament_id, w.in_rotation, w.rule ->> 'type', a.family_id, w.closed_at
        into v_ws_tournament, v_ws_in_rotation, v_ws_rule, v_ws_family, v_ws_closed
      from public.workshops w
      join public.activities a on a.id = w.activity_id
      where w.id = v_ws_id;
      if not found or v_ws_tournament <> p_tournament_id then
        raise exception 'SCHEDULE_WORKSHOP_INVALID' using errcode = 'P0001';
      end if;
      -- Atelier fermé : la rencontre serait neutralisée au classement.
      if v_ws_closed is not null then
        raise exception 'SCHEDULE_INVALID' using errcode = 'P0001';
      end if;

      v_round := null;
      v_break_id := null;
      if v_phase = 'rotation' then
        if not v_ws_in_rotation then
          raise exception 'SCHEDULE_WORKSHOP_INVALID' using errcode = 'P0001';
        end if;
        v_round := (m.value ->> 'round')::int;
        if v_round is null or v_round > v_rounds then
          raise exception 'SCHEDULE_ROUND_OUT_OF_RANGE' using errcode = 'P0001';
        end if;
        -- Tour figé : rien n'y est fourni.
        if v_round < p_from_round then
          raise exception 'SCHEDULE_INVALID' using errcode = 'P0001';
        end if;
        if v_n_teams not between 2 and 3 then
          raise exception 'SCHEDULE_TEAM_INVALID' using errcode = 'P0001';
        end if;
        if v_n_teams = 3 and v_ws_rule = 'versus' then
          raise exception 'SCHEDULE_TRIO_NOT_ALLOWED' using errcode = 'P0001';
        end if;
      else
        v_break_idx := (m.value ->> 'breakIndex')::int;
        select b.break_id into v_break_id
        from public._schedule_break_order(p_tournament_id) b
        where b.break_index = v_break_idx and b.break_id = any (v_open_breaks);
        if v_break_id is null then
          -- Bloc de rupture figé seulement parce qu'il a été lancé ou qu'une rencontre y a un
          -- résultat (pendant le calcul) : à recalculer.
          if exists (
            select 1 from public._schedule_break_order(p_tournament_id) b
            where b.break_index = v_break_idx
              and b.kind = 'rupture'
              and b.rupture_format is distinct from 'free'
              and not exists (
                select 1 from public.matches ma
                where ma.break_id = b.break_id and public._group_qualified(p_tournament_id, ma.play_group_id)
              )
              and (
                exists (select 1 from public.matches ma where ma.break_id = b.break_id and ma.result_locked)
                or exists (
                  select 1
                  from public.live_state ls
                  cross join lateral jsonb_array_elements(ls.launched) e
                  where ls.tournament_id = p_tournament_id
                    and e.value ->> 'kind' = 'break'
                    and e.value ->> 'breakIndex' = b.break_index::text
                )
              )
          ) then
            raise exception 'SCHEDULE_ROUND_STARTED' using errcode = 'P0001';
          end if;
          -- Bloc inconnu, qui n'est pas une rupture, au format libre ou d'un groupe qualifié.
          raise exception 'SCHEDULE_INVALID' using errcode = 'P0001';
        end if;
        if v_ws_family <> 'rupture' or not exists (
          select 1 from public.schedule_breaks sb where sb.id = v_break_id and sb.workshop_id = v_ws_id
        ) then
          raise exception 'SCHEDULE_WORKSHOP_INVALID' using errcode = 'P0001';
        end if;
      end if;

      begin
        insert into public.matches (tournament_id, phase, round, break_id, workshop_id, category_id, play_group_id)
        values (p_tournament_id, v_phase, v_round, v_break_id, v_ws_id, v_category, v_group)
        returning id into v_match_id;
      exception when unique_violation then
        raise exception 'SCHEDULE_WORKSHOP_TWICE_IN_ROUND' using errcode = 'P0001';
      end;
      v_inserted := v_inserted + 1;

      for tm in
        select e.value, e.ordinality
        from jsonb_array_elements(m.value -> 'teams') with ordinality as e(value, ordinality)
      loop
        v_team_id := (tm.value ->> 'teamId')::uuid;
        select t.status, c.play_group_id, t.tournament_id
          into v_team_status, v_team_group, v_team_tournament
        from public.teams t
        join public.tournament_categories c on c.id = t.category_id
        where t.id = v_team_id;
        -- Équipes du calcul seulement : une équipe forfait garde ses rencontres figées.
        if not found or v_team_tournament <> p_tournament_id
           or v_team_status not in ('confirmed', 'present') then
          raise exception 'SCHEDULE_INVALID' using errcode = 'P0001';
        end if;
        if v_team_group <> v_group then
          raise exception 'SCHEDULE_CATEGORY_MIX' using errcode = 'P0001';
        end if;
        begin
          insert into public.match_teams (match_id, team_id, position, planned_at)
          values (
            v_match_id, v_team_id,
            coalesce((tm.value ->> 'position')::int, tm.ordinality::int),
            (tm.value ->> 'plannedAt')::timestamptz
          );
        exception when unique_violation then
          get stacked diagnostics v_constraint = constraint_name;
          if v_constraint = 'match_teams_position_key' then
            raise exception 'SCHEDULE_TEAM_INVALID' using errcode = 'P0001';
          end if;
          raise exception 'SCHEDULE_TEAM_TWICE_IN_ROUND' using errcode = 'P0001';
        end;
        v_new_teams := array_append(v_new_teams, v_team_id);
      end loop;
    end loop;

    -- Une équipe au plus une fois par tour (rotation) et par bloc (rupture).
    if exists (
      select 1
      from public.match_teams mt
      join public.matches ma on ma.id = mt.match_id
      where ma.tournament_id = p_tournament_id
      group by mt.team_id, ma.phase, coalesce(ma.round::text, ma.break_id::text)
      having count(*) > 1
    ) then
      raise exception 'SCHEDULE_TEAM_TWICE_IN_ROUND' using errcode = 'P0001';
    end if;

    -- Catégories du jour (même règle que save_schedule).
    if exists (
      select 1
      from public.matches ma
      join (
        select sd.day_index, sd.category_ids,
          sum(sd.round_count) over (order by sd.day_index) - sd.round_count as r0,
          sum(sd.round_count) over (order by sd.day_index) as r1
        from public.schedule_days sd where sd.tournament_id = p_tournament_id
      ) dc on (ma.phase = 'rotation' and ma.round > dc.r0 and ma.round <= dc.r1)
           or (ma.phase = 'rupture' and dc.day_index = (
                 select sb.day_index from public.schedule_breaks sb where sb.id = ma.break_id))
      where ma.tournament_id = p_tournament_id
        and dc.category_ids is not null
        and not exists (
          select 1 from public.tournament_categories tc
          where tc.play_group_id = ma.play_group_id and tc.id = any (dc.category_ids)
        )
    ) then
      raise exception 'SCHEDULE_CATEGORY_MIX' using errcode = 'P0001';
    end if;
  exception
    when sqlstate 'P0001' then
      raise;
    when data_exception or integrity_constraint_violation then
      raise exception 'SCHEDULE_INVALID' using errcode = 'P0001';
  end;

  -- Premier tour des équipes ajoutées, absences des équipes parties.
  if p_from_round = 1 then
    update public.teams set schedule_from_round = null, schedule_absences = '[]'
    where tournament_id = p_tournament_id
      and (schedule_from_round is not null or schedule_absences <> '[]'::jsonb);
  else
    update public.teams t
    set schedule_from_round = least(coalesce(t.schedule_from_round, p_from_round), p_from_round)
    where t.id = any (v_new_teams)
      and (
        (t.schedule_from_round is null and t.id <> all (v_prev_teams))
        or t.schedule_from_round > p_from_round
      );
    select count(*)::int into v_added
    from public.teams t
    where t.id = any (v_new_teams) and t.schedule_from_round = p_from_round and t.id <> all (v_prev_teams);

    -- Départ : absence ouverte à p_from_round.
    update public.teams t
    set schedule_absences = t.schedule_absences || jsonb_build_array(jsonb_build_array(p_from_round, null))
    where t.tournament_id = p_tournament_id
      and t.id = any (v_prev_teams)
      and t.status not in ('confirmed', 'present')
      and t.id <> all (v_new_teams)
      and not exists (
        select 1 from jsonb_array_elements(t.schedule_absences) a(value) where a.value -> 1 = 'null'::jsonb
      );
    -- Retour : absence en cours fermée à p_from_round.
    update public.teams t
    set schedule_absences = (
      select coalesce(
        jsonb_agg(
          case when a.value -> 1 = 'null'::jsonb then jsonb_build_array(a.value -> 0, p_from_round) else a.value end
          order by a.ordinality
        ),
        '[]'::jsonb
      )
      from jsonb_array_elements(t.schedule_absences) with ordinality a(value, ordinality)
      where not (a.value -> 1 = 'null'::jsonb and (a.value ->> 0)::int >= p_from_round)
    )
    where t.tournament_id = p_tournament_id
      and t.status in ('confirmed', 'present')
      and t.id = any (v_new_teams)
      and exists (
        select 1 from jsonb_array_elements(t.schedule_absences) a(value) where a.value -> 1 = 'null'::jsonb
      );
  end if;

  -- Révision ; pendant le tournoi, publication dans la même transaction.
  if p_snapshot is not null then
    perform public._check_schedule_snapshot(p_tournament_id, p_snapshot);
    update public.schedules
    set revision = revision + 1,
        updated_at = now(),
        published_version = published_version + 1,
        published_revision = revision + 1,
        published_at = now(),
        published_snapshot = p_snapshot,
        status = 'published'
    where tournament_id = p_tournament_id
    returning revision, published_version into v_revision, v_version;
  else
    update public.schedules
    set revision = revision + 1, updated_at = now(), status = 'draft'
    where tournament_id = p_tournament_id
    returning revision into v_revision;
  end if;

  -- 6. Journal : identifiants et compteurs seulement.
  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    v_uid, 'schedule.rest_saved', 'schedule', p_tournament_id::text,
    jsonb_build_object(
      'tournament_id', p_tournament_id, 'revision', v_revision, 'from_round', p_from_round,
      'deleted', cardinality(v_deleted), 'inserted', v_inserted, 'forfeits_dropped', v_forfeits,
      'added_teams', v_added
    ) || case when v_version is null then '{}'::jsonb else jsonb_build_object('published_version', v_version) end
  );
  return v_revision;
end;
$$;

-- ---------------------------------------------------------------------------
-- Table de marque : rencontre libre et tirage d'égalité par groupe
-- ---------------------------------------------------------------------------

-- Redéfinie depuis 20261213001100 : équipes d'un même groupe (catégories mêlées permises
-- dans un groupe fusionné), le reste à l'identique.
create or replace function public.create_free_match(
  p_tournament_id uuid,
  p_break_id uuid,
  p_workshop_id uuid,
  p_team_ids uuid[]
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

  insert into public.matches (tournament_id, phase, round, break_id, workshop_id, category_id, play_group_id)
  values (
    p_tournament_id, 'rupture', null, p_break_id, p_workshop_id,
    public._group_category(v_groups[1]), v_groups[1]
  )
  returning id into v_match_id;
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

-- Redéfinie depuis 20261210001000 : p_category_id est l'identifiant du groupe (celui de la
-- catégorie pour un groupe seul) ; équipes de toutes les catégories du groupe. Liste vide
-- (ou null) : tirage effacé.
create or replace function public.set_tie_draw(
  p_tournament_id uuid,
  p_category_id uuid,
  p_team_ids uuid[]
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_n int := coalesce(cardinality(p_team_ids), 0);
begin
  if not public._can_score_table(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  perform 1 from public.tournaments t where t.id = p_tournament_id for share;
  -- Tirage : aussi après la fin du tournoi (égalités finales), jamais en brouillon ni archivé.
  if not exists (
    select 1
    from public.tournaments t
    join public.schedules sc on sc.tournament_id = t.id
    where t.id = p_tournament_id
      and t.status in ('in_progress', 'finished')
      and sc.published_snapshot is not null
  ) then
    raise exception 'RESULTS_CLOSED' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.play_groups g where g.id = p_category_id and g.tournament_id = p_tournament_id
  ) then
    raise exception 'CATEGORY_NOT_FOUND' using errcode = 'P0001';
  end if;

  if v_n = 0 then
    delete from public.tie_draws where tournament_id = p_tournament_id and play_group_id = p_category_id;
  else
    if v_n > 200
       or (select count(distinct u.id) from unnest(p_team_ids) as u(id)) <> v_n
       or (
         select count(*) from unnest(p_team_ids) as u(id)
         join public.teams tm on tm.id = u.id
         join public.tournament_categories c on c.id = tm.category_id
         where tm.tournament_id = p_tournament_id and c.play_group_id = p_category_id
           and tm.status in ('confirmed', 'present', 'forfeit')
       ) <> v_n then
      raise exception 'INVALID_TEAM' using errcode = 'P0001';
    end if;
    insert into public.tie_draws (tournament_id, play_group_id, category_id, team_ids)
    values (p_tournament_id, p_category_id, public._group_category(p_category_id), p_team_ids)
    on conflict (tournament_id, play_group_id) do update set team_ids = excluded.team_ids;
  end if;

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    v_uid, 'tie_draw.set', 'tournament', p_tournament_id::text,
    jsonb_build_object(
      'tournament_id', p_tournament_id, 'group_id', p_category_id,
      'team_ids', to_jsonb(coalesce(p_team_ids, '{}'))
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Résultats : _results_payload redéfinie (même signature, depuis 20261223001200)
-- ---------------------------------------------------------------------------

-- Changements : chaque résultat et chaque rencontre portent groupId (play_group_id) ;
-- categoryId reste (null pour un groupe fusionné) ; draws indexé par groupe.
create or replace function public._results_payload(p_tournament_id uuid, p_staff boolean) returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with brk as (
    select sb.id,
      (row_number() over (order by sb.day_index, sb.after_round, sb.sort_order, sb.id) - 1)::int as idx
    from public.schedule_breaks sb
    where sb.tournament_id = p_tournament_id
  ),
  res as (
    select m.id, m.phase, m.round, b.idx, m.workshop_id, m.category_id, m.play_group_id,
      r.version, r.entered_by, r.entered_at, r.updated_at
    from public.matches m
    join public.match_results r on r.match_id = m.id
    left join brk b on b.id = m.break_id
    where m.tournament_id = p_tournament_id
  ),
  t as (
    select tr.settings from public.tournaments tr where tr.id = p_tournament_id
  )
  select jsonb_build_object(
    'results', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'matchId', res.id,
          'phase', res.phase,
          'round', res.round,
          'breakIndex', case when res.phase = 'rupture' then res.idx end,
          'workshopId', res.workshop_id,
          'groupId', res.play_group_id,
          'categoryId', res.category_id,
          'updatedAt', res.updated_at,
          'teams', (
            select coalesce(jsonb_agg(
              jsonb_build_object(
                'teamId', rt.team_id,
                'score', rt.score,
                'points', rt.points,
                'outcome', rt.outcome,
                'goalsFor', rt.goals_for,
                'goalsAgainst', rt.goals_against,
                'forfeit', rt.forfeit,
                'card', rt.card
              ) || case when p_staff then jsonb_build_object(
                'success', rt.success,
                'place', rt.place,
                'winner', rt.winner,
                'coachDuelWon', rt.coach_duel_won
              ) else '{}'::jsonb end
              order by mt.position, rt.team_id), '[]'::jsonb)
            from public.match_result_teams rt
            join public.match_teams mt on mt.match_id = rt.match_id and mt.team_id = rt.team_id
            where rt.match_id = res.id
          )
        ) || case when p_staff then jsonb_build_object(
          'version', res.version,
          'enteredBy', public._author_name(p_tournament_id, res.entered_by),
          'enteredAt', res.entered_at
        ) else '{}'::jsonb end
        order by res.phase, res.round, res.idx, res.id)
      from res
    ), '[]'::jsonb),
    'story', coalesce((
      select jsonb_agg(
        jsonb_build_object('teamId', s.team_id, 'points', s.points)
        || case when p_staff then jsonb_build_object('fulfilled', s.fulfilled) else '{}'::jsonb end
        order by s.team_id)
      from public.story_results s where s.tournament_id = p_tournament_id
    ), '[]'::jsonb),
    'teamStatus', coalesce((
      select jsonb_object_agg(tm.id, tm.status)
      from public.teams tm
      where tm.tournament_id = p_tournament_id and tm.status in ('confirmed', 'present', 'forfeit')
    ), '{}'::jsonb),
    'forfeitSince', coalesce((
      select jsonb_object_agg(tm.id, tm.forfeit_at)
      from public.teams tm
      where tm.tournament_id = p_tournament_id and tm.status = 'forfeit' and tm.forfeit_at is not null
    ), '{}'::jsonb),
    'bonus', coalesce((
      select jsonb_object_agg(tm.id, tm.bonus_points)
      from public.teams tm
      where tm.tournament_id = p_tournament_id and tm.status in ('confirmed', 'present', 'forfeit')
        and tm.bonus_points > 0
    ), '{}'::jsonb),
    'draws', coalesce((
      select jsonb_object_agg(d.play_group_id, to_jsonb(d.team_ids))
      from public.tie_draws d where d.tournament_id = p_tournament_id
    ), '{}'::jsonb),
    'forfeits', coalesce((
      select jsonb_agg(jsonb_build_object('matchId', f.match_id, 'teamId', f.team_id) order by f.match_id, f.team_id)
      from public.match_forfeits f
      join public.matches m on m.id = f.match_id
      where m.tournament_id = p_tournament_id
    ), '[]'::jsonb),
    'classicWorkshopIds', coalesce((
      select jsonb_agg(w.id order by w.id)
      from public.workshops w
      join public.activities a on a.id = w.activity_id
      where w.tournament_id = p_tournament_id and a.family_id = 'classic'
    ), '[]'::jsonb),
    'tieBreakers', coalesce((select t.settings -> 'tieBreakers' from t), '["points"]'::jsonb)
  ) || case when p_staff then jsonb_build_object(
    -- Toutes les rencontres (saisies ou non, rencontres libres comprises) : la saisie
    -- relie l'instantané publié (sans identifiant de rencontre) aux rencontres en base.
    'matches', coalesce((
      select jsonb_agg(jsonb_build_object(
          'matchId', m.id,
          'phase', m.phase,
          'round', m.round,
          'breakIndex', case when m.phase = 'rupture' then b.idx end,
          'workshopId', m.workshop_id,
          'groupId', m.play_group_id,
          'categoryId', m.category_id,
          'teamIds', (
            select coalesce(jsonb_agg(mt.team_id order by mt.position), '[]'::jsonb)
            from public.match_teams mt where mt.match_id = m.id
          )
        ) order by m.phase, m.round, b.idx, m.id)
      from public.matches m
      left join brk b on b.id = m.break_id
      where m.tournament_id = p_tournament_id
    ), '[]'::jsonb),
    -- Identifiants des blocs (create_free_match) : le staff ne lit pas schedule_breaks.
    'breaks', coalesce((
      select jsonb_agg(jsonb_build_object('breakId', b.id, 'breakIndex', b.idx) order by b.idx)
      from brk b
    ), '[]'::jsonb),
    'corrections', coalesce((
      select jsonb_agg(jsonb_build_object(
          'matchId', c.match_id,
          'at', c.at,
          'author', public._author_name(p_tournament_id, c.author),
          'reason', c.reason,
          'before', c.before,
          'after', c.after
        ) order by c.at, c.id)
      from public.result_corrections c
      join public.matches m on m.id = c.match_id
      where m.tournament_id = p_tournament_id
    ), '[]'::jsonb),
    'cardsLeft', coalesce((
      select jsonb_object_agg(tm.id, (
        select coalesce(jsonb_agg(k.card order by k.card), '[]'::jsonb)
        from unnest(array['cheh', 'coach_duel', 'double_point']) as k(card)
        where coalesce(((select t.settings from t) ->> 'coachCards')::boolean, true)
          and not exists (
            select 1 from public.match_result_teams rt where rt.team_id = tm.id and rt.card = k.card
          )
      ))
      from public.teams tm
      where tm.tournament_id = p_tournament_id and tm.status in ('confirmed', 'present', 'forfeit')
    ), '{}'::jsonb)
  ) else '{}'::jsonb end;
$$;

-- ---------------------------------------------------------------------------
-- Droits d'exécution (les fonctions redéfinies gardent les leurs)
-- ---------------------------------------------------------------------------

revoke all on function public._category_play_group() from public, anon, authenticated, service_role;
revoke all on function public._category_play_group_cleanup() from public, anon, authenticated, service_role;
revoke all on function public._match_play_group() from public, anon, authenticated, service_role;
revoke all on function public._group_category(uuid) from public, anon, authenticated, service_role;
revoke all on function public._group_qualified(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.set_play_groups(uuid, jsonb, boolean) from public, anon, authenticated, service_role;

grant execute on function public.set_play_groups(uuid, jsonb, boolean) to authenticated;
