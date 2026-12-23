-- Module 5 : phase finale (qualification, tableau, rencontres en périodes, corrections),
-- verrou du classement préliminaire d'une catégorie qualifiée, bonus qualificatifs,
-- lecture publique et signal temps réel.
-- Les migrations jusqu'à 20261213001100 sont en production : rien n'y est modifié, les
-- fonctions à changer (_results_payload, live_launch, set_screen, public_live) sont
-- redéfinies ici avec la même signature.
--
-- Chrono (module 4b) : créneau « final » = périodes de rencontres lancées ensemble par
-- live_launch_final, sans entrée du déroulé et sans effet sur le retard du jour ; bloc
-- « Phase finale » (schedule_breaks.kind 'finals') ; mode d'écran « finals ».
--
-- Le tableau est construit dans le navigateur (buildBracket, src/domain/finals/bracket.ts)
-- à partir de numéros de tête de série ; le serveur vérifie sa forme et la cohérence des
-- qualifiés (équipes confirmées ou présentes de la catégorie présentes dans le planning
-- publié, sans doublon, nombre attendu) sans recalculer le classement préliminaire. Il
-- associe les équipes aux têtes de série (ordre envoyé, ou tirage côté serveur) et enregistre leur rang préliminaire : la règle
-- d'égalité « meilleur classement préliminaire » et le double forfait utilisent ce rang,
-- jamais le numéro de tête de série (différents après un tirage).
--
-- Pilotage (final_*) : table de marque (_can_score_table), tournoi en cours et planning
-- publié à jour (_results_open), pilotages successifs d'un tournoi sérialisés par
-- _live_lock. Qualifier et annuler prennent en plus le tournoi FOR NO KEY UPDATE : ils
-- attendent les saisies du module 4a en cours (FOR SHARE) et le verrou ci-dessous les voit.
--
-- Correction : toute écriture (final_save_period, final_finish, final_forfeit, final_reopen)
-- sur une rencontre terminée (done) ; motif exigé (CORRECTION_REASON_REQUIRED, ≤ 500 caractères),
-- tracée dans final_corrections (avant / après). Un rejeu identique (double envoi) ne
-- change rien et n'exige pas de motif. Si le vainqueur ou le perdant change, les rencontres
-- alimentées reçoivent la nouvelle équipe, sauf si l'une d'elles a commencé (période lancée
-- ou saisie, ou terminée) : FINAL_NEXT_STARTED, rien n'est écrit.
--
-- Lecture : aucune table n'est lisible par anon ni par le staff ; le public, le staff et
-- l'écran lisent public_finals (ni auteur, ni motif).

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

-- Catégorie qualifiée : seeds[i] = équipe de la tête de série i (1..N), prelim_ranks[i] =
-- son rang au classement préliminaire au moment de la qualification.
create table public.final_brackets (
  tournament_id uuid not null,
  category_id uuid not null,
  seeds uuid[] not null check (cardinality(seeds) between 2 and 64),
  prelim_ranks int[] not null,
  qualified_at timestamptz not null default now(),
  qualified_by uuid references auth.users on delete set null,
  primary key (tournament_id, category_id),
  constraint final_brackets_tournament_id_fkey foreign key (tournament_id)
    references public.tournaments on delete cascade,
  constraint final_brackets_category_id_fkey foreign key (category_id)
    references public.tournament_categories on delete cascade,
  constraint final_brackets_ranks_check check (cardinality(prelim_ranks) = cardinality(seeds))
);

-- Rencontre du tableau : idx = PlannedFinal.index ; source_a / source_b = provenance
-- ({ kind: 'seed', seed } ou { kind: 'winner' | 'loser', match: idx }) ; places =
-- [place du vainqueur, place du perdant] ou null. decided_by : 'score' (cumul, ou poule),
-- 'prelim' (égalité, meilleur rang préliminaire), 'table' (égalité, vainqueur désigné),
-- 'forfeit' (forfait ; forfeit_team null = les deux équipes forfait).
create table public.final_matches (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null,
  category_id uuid not null,
  idx int not null check (idx >= 0),
  round int not null check (round >= 1),
  stage text not null check (stage in ('main', 'third', 'placement', 'pool')),
  label text not null check (char_length(label) between 1 and 80),
  team_a uuid,
  team_b uuid,
  source_a jsonb not null,
  source_b jsonb not null,
  places int[] check (places is null or cardinality(places) = 2),
  winner uuid,
  decided_by text check (decided_by in ('score', 'prelim', 'table', 'forfeit')),
  forfeit_team uuid,
  shootout_a int check (shootout_a >= 0),
  shootout_b int check (shootout_b >= 0),
  done boolean not null default false,
  constraint final_matches_idx_key unique (tournament_id, category_id, idx),
  constraint final_matches_bracket_fkey foreign key (tournament_id, category_id)
    references public.final_brackets on delete cascade,
  -- Équipes : contrôle différé à la fin de la transaction, pour que la suppression d'un
  -- tournoi (cascade vers teams et vers final_brackets → final_matches, dans un ordre
  -- quelconque) aboutisse ; supprimer une équipe d'une catégorie qualifiée est refusé
  -- avant (teams_finals_lock_delete : CATEGORY_QUALIFIED).
  constraint final_matches_team_a_fkey foreign key (team_a) references public.teams
    deferrable initially deferred,
  constraint final_matches_team_b_fkey foreign key (team_b) references public.teams
    deferrable initially deferred,
  constraint final_matches_winner_fkey foreign key (winner) references public.teams
    deferrable initially deferred,
  constraint final_matches_forfeit_team_fkey foreign key (forfeit_team) references public.teams
    deferrable initially deferred,
  constraint final_matches_winner_check check (winner is null or winner = team_a or winner = team_b)
);
create index final_matches_team_a_idx on public.final_matches (team_a);
create index final_matches_team_b_idx on public.final_matches (team_b);

-- Période d'une rencontre (idx 0..). Mode « score » : score_a / score_b ; « point au
-- vainqueur » : winner_side (scores facultatifs ; deux scores égaux = période nulle).
-- entered_at non null = période saisie ; launched_at posé au lancement du chrono.
create table public.final_periods (
  match_id uuid not null references public.final_matches on delete cascade,
  idx int not null check (idx >= 0),
  label text not null check (char_length(label) between 1 and 60),
  workshop_id uuid references public.workshops on delete set null,
  minutes int not null check (minutes between 1 and 30),
  mode text not null check (mode in ('score', 'winner_point')),
  extra boolean not null default false,
  score_a int check (score_a >= 0),
  score_b int check (score_b >= 0),
  winner_side text check (winner_side in ('a', 'b')),
  launched_at timestamptz,
  entered_at timestamptz,
  entered_by uuid references auth.users on delete set null,
  primary key (match_id, idx)
);
create index final_periods_workshop_idx on public.final_periods (workshop_id);

-- Corrections d'une rencontre terminée : état avant / après (_final_match_state), motif.
create table public.final_corrections (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.final_matches on delete cascade,
  author uuid references auth.users on delete set null,
  at timestamptz not null default now(),
  before jsonb not null,
  after jsonb not null,
  reason text not null check (char_length(reason) between 1 and 500)
);
create index final_corrections_match_idx on public.final_corrections (match_id, at);

-- ---------------------------------------------------------------------------
-- Droits et RLS : lecture directe par le chargé uniquement, aucune écriture directe
-- ---------------------------------------------------------------------------

revoke all on public.final_brackets, public.final_matches, public.final_periods, public.final_corrections
  from public, anon, authenticated, service_role;
grant select on public.final_brackets, public.final_matches, public.final_periods, public.final_corrections
  to authenticated, service_role;

alter table public.final_brackets enable row level security;
alter table public.final_matches enable row level security;
alter table public.final_periods enable row level security;
alter table public.final_corrections enable row level security;

create policy final_brackets_select on public.final_brackets
  for select to authenticated
  using ((select public.can_manage_tournament(tournament_id)));
create policy final_matches_select on public.final_matches
  for select to authenticated
  using ((select public.can_manage_tournament(tournament_id)));
create policy final_periods_select on public.final_periods
  for select to authenticated
  using (exists (
    select 1 from public.final_matches fm
    where fm.id = match_id and (select public.can_manage_tournament(fm.tournament_id))
  ));
create policy final_corrections_select on public.final_corrections
  for select to authenticated
  using (exists (
    select 1 from public.final_matches fm
    where fm.id = match_id and (select public.can_manage_tournament(fm.tournament_id))
  ));

-- ---------------------------------------------------------------------------
-- Verrou du classement préliminaire d'une catégorie qualifiée
-- ---------------------------------------------------------------------------

-- Catégorie qualifiée (tableau existant). Faux si le tournoi ou la catégorie n'existe plus :
-- les suppressions en cascade (tournoi, catégorie, rencontre, équipe) ne sont pas bloquées.
create function public._category_qualified(p_tournament_id uuid, p_category_id uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.final_brackets fb
    join public.tournaments t on t.id = fb.tournament_id
    join public.tournament_categories c on c.id = fb.category_id
    where fb.tournament_id = p_tournament_id and fb.category_id = p_category_id
  );
$$;

-- match_results, match_forfeits : catégorie de la rencontre (introuvable = suppression en
-- cascade de la rencontre, permise).
create function public._finals_lock_by_match() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_match_id uuid := case when tg_op = 'DELETE' then old.match_id else new.match_id end;
begin
  if exists (
    select 1 from public.matches m
    where m.id = v_match_id and public._category_qualified(m.tournament_id, m.category_id)
  ) or (
    tg_op = 'UPDATE' and old.match_id <> new.match_id and exists (
      select 1 from public.matches m
      where m.id = old.match_id and public._category_qualified(m.tournament_id, m.category_id)
    )
  ) then
    raise exception 'CATEGORY_QUALIFIED' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

-- story_results : catégorie de l'équipe.
create function public._finals_lock_by_team() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_team_id uuid := case when tg_op = 'DELETE' then old.team_id else new.team_id end;
begin
  if exists (
    select 1 from public.teams tm
    where tm.id = v_team_id and public._category_qualified(tm.tournament_id, tm.category_id)
  ) then
    raise exception 'CATEGORY_QUALIFIED' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

-- tie_draws : catégorie de la ligne.
create function public._finals_lock_by_category() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (tg_op <> 'INSERT' and public._category_qualified(old.tournament_id, old.category_id))
     or (tg_op <> 'DELETE' and public._category_qualified(new.tournament_id, new.category_id)) then
    raise exception 'CATEGORY_QUALIFIED' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

-- teams (WHEN du déclencheur) : bonus, forfait, changement de catégorie, statut autre que
-- confirmée ↔ présente (pointage du jour J permis), suppression. Refusé si la catégorie
-- quittée (ou celle de l'équipe supprimée) ou la catégorie rejointe est qualifiée.
create function public._finals_lock_team_row() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public._category_qualified(old.tournament_id, old.category_id)
     or (
       tg_op = 'UPDATE' and new.category_id is distinct from old.category_id
       and public._category_qualified(new.tournament_id, new.category_id)
     ) then
    raise exception 'CATEGORY_QUALIFIED' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

-- workshops : fermeture ou réouverture d'un atelier qui a une rencontre dans une catégorie
-- qualifiée (WHEN du déclencheur).
create function public._finals_lock_workshop() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.matches m
    where m.workshop_id = new.id and public._category_qualified(m.tournament_id, m.category_id)
  ) then
    raise exception 'CATEGORY_QUALIFIED' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- matches : nouvelle rencontre (rencontre libre, create_free_match) dans une catégorie qualifiée.
create function public._finals_lock_new_match() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public._category_qualified(new.tournament_id, new.category_id) then
    raise exception 'CATEGORY_QUALIFIED' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger match_results_finals_lock
  before insert or update or delete on public.match_results
  for each row execute function public._finals_lock_by_match();
create trigger match_forfeits_finals_lock
  before insert or update or delete on public.match_forfeits
  for each row execute function public._finals_lock_by_match();
create trigger story_results_finals_lock
  before insert or update or delete on public.story_results
  for each row execute function public._finals_lock_by_team();
create trigger tie_draws_finals_lock
  before insert or update or delete on public.tie_draws
  for each row execute function public._finals_lock_by_category();
-- Statut : tout changement sauf confirmée ↔ présente, c'est-à-dire vers ou depuis
-- 'pending', 'waitlisted', 'rejected' ou 'forfeit' (forfeit_at suit le statut :
-- teams_forfeit_at). Suppression : CATEGORY_QUALIFIED plutôt qu'une erreur de clé étrangère.
create trigger teams_finals_lock
  before update on public.teams
  for each row when (
    old.bonus_points is distinct from new.bonus_points
    or old.forfeit_at is distinct from new.forfeit_at
    or old.category_id is distinct from new.category_id
    or (
      old.status is distinct from new.status
      and not (old.status in ('confirmed', 'present') and new.status in ('confirmed', 'present'))
    )
  )
  execute function public._finals_lock_team_row();
create trigger teams_finals_lock_delete
  before delete on public.teams
  for each row execute function public._finals_lock_team_row();
-- Nouvelle équipe dans une catégorie qualifiée (inscription sur place du jour J,
-- add_onsite_team) : la liste des classées ne bouge plus. Même fonction que matches
-- (tournament_id et category_id de la nouvelle ligne).
create trigger teams_finals_lock_insert
  before insert on public.teams
  for each row execute function public._finals_lock_new_match();
create trigger workshops_finals_lock
  before update on public.workshops
  for each row when (old.closed_at is distinct from new.closed_at)
  execute function public._finals_lock_workshop();
create trigger matches_finals_lock
  before insert on public.matches
  for each row execute function public._finals_lock_new_match();

-- ---------------------------------------------------------------------------
-- Signal temps réel (module 4b) : au plus un par transaction et par tournoi
-- ---------------------------------------------------------------------------

create function public._live_signal_by_final_match() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public._notify_live(x.tournament_id)
  from (
    select distinct fm.tournament_id
    from changed_rows c
    join public.final_matches fm on fm.id = c.match_id
  ) x;
  return null;
end;
$$;

do $$
declare
  v_table text;
  v_fn text;
begin
  foreach v_table in array array['final_brackets', 'final_matches', 'final_periods'] loop
    v_fn := case when v_table = 'final_periods'
      then 'public._live_signal_by_final_match()' else 'public._live_signal_by_tournament()' end;
    execute format(
      'create trigger %I after insert on public.%I referencing new table as changed_rows
         for each statement execute function %s',
      v_table || '_live_ins', v_table, v_fn);
    execute format(
      'create trigger %I after update on public.%I referencing new table as changed_rows
         for each statement execute function %s',
      v_table || '_live_upd', v_table, v_fn);
    execute format(
      'create trigger %I after delete on public.%I referencing old table as changed_rows
         for each statement execute function %s',
      v_table || '_live_del', v_table, v_fn);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Aides internes
-- ---------------------------------------------------------------------------

-- Droits (table de marque), verrou du tournoi, saisie ouverte, verrou du déroulé.
-- p_exclusive (qualifier, annuler) : FOR NO KEY UPDATE, sérialisé avec les saisies du
-- module 4a (FOR SHARE) ; sinon FOR SHARE comme elles.
create function public._finals_guard(p_tournament_id uuid, p_exclusive boolean) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public._can_score_table(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_exclusive then
    perform 1 from public.tournaments t where t.id = p_tournament_id for no key update;
  else
    perform 1 from public.tournaments t where t.id = p_tournament_id for share;
  end if;
  if not public._results_open(p_tournament_id) then
    raise exception 'RESULTS_CLOSED' using errcode = 'P0001';
  end if;
  perform public._live_lock(p_tournament_id);
end;
$$;

-- Règle d'égalité du tournoi (finals.tieBreak), « mort subite » par défaut (DEFAULT_FINALS).
create function public._final_tie_rule(p_tournament_id uuid) returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when t.finals ->> 'tieBreak' in ('sudden_death', 'extra_time', 'preliminary_rank')
    then t.finals ->> 'tieBreak' else 'sudden_death' end
  from public.tournaments t where t.id = p_tournament_id;
$$;

-- Score cumulé (matchScore, src/domain/finals/score.ts) : « score » = scores ajoutés si les
-- deux sont saisis ; « point au vainqueur » = 1 point au vainqueur. complete : au moins une
-- période, chacune saisie (deux scores ; ou un vainqueur ou deux scores au point au vainqueur).
create function public._final_score(p_match_id uuid, out score_a int, out score_b int, out complete boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select
    coalesce(sum(case
      when p.mode = 'score' then case when p.score_a is not null and p.score_b is not null then p.score_a else 0 end
      when p.winner_side = 'a' then 1 else 0 end), 0)::int,
    coalesce(sum(case
      when p.mode = 'score' then case when p.score_a is not null and p.score_b is not null then p.score_b else 0 end
      when p.winner_side = 'b' then 1 else 0 end), 0)::int,
    count(*) > 0 and coalesce(bool_and(case
      when p.mode = 'score' then p.score_a is not null and p.score_b is not null
      else p.winner_side is not null or (p.score_a is not null and p.score_b is not null) end), false)
  from public.final_periods p
  where p.match_id = p_match_id;
$$;

-- Vainqueur d'une rencontre à élimination : même règle que decideWinner (score.ts), avec
-- les rangs préliminaires des deux équipes. 'a' | 'b' | 'needs_extra' | 'needs_table'.
create function public._final_decide(
  p_score_a int,
  p_score_b int,
  p_rule text,
  p_rank_a int,
  p_rank_b int,
  p_table_winner text,
  p_extra_added boolean
) returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_score_a <> p_score_b then case when p_score_a > p_score_b then 'a' else 'b' end
    when p_rule = 'preliminary_rank' then case when p_rank_a < p_rank_b then 'a' else 'b' end
    when p_rule = 'sudden_death' then coalesce(p_table_winner, 'needs_table')
    when p_rule = 'extra_time' then
      case when not p_extra_added then 'needs_extra' else coalesce(p_table_winner, 'needs_table') end
  end;
$$;

-- Rang préliminaire d'une équipe qualifiée de la catégorie de la rencontre.
create function public._final_prelim_rank(p_match_id uuid, p_team_id uuid) returns int
language sql
stable
security definer
set search_path = ''
as $$
  select fb.prelim_ranks[array_position(fb.seeds, p_team_id)]
  from public.final_matches fm
  join public.final_brackets fb on fb.tournament_id = fm.tournament_id and fb.category_id = fm.category_id
  where fm.id = p_match_id;
$$;

-- État d'une rencontre pour le journal des corrections (avant / après).
create function public._final_match_state(p_match_id uuid) returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'teamA', fm.team_a,
    'teamB', fm.team_b,
    'winner', fm.winner,
    'decidedBy', fm.decided_by,
    'forfeitTeam', fm.forfeit_team,
    'shootoutA', fm.shootout_a,
    'shootoutB', fm.shootout_b,
    'done', fm.done,
    'periods', coalesce((
      select jsonb_agg(jsonb_build_object(
          'idx', p.idx, 'scoreA', p.score_a, 'scoreB', p.score_b, 'winnerSide', p.winner_side
        ) order by p.idx)
      from public.final_periods p where p.match_id = fm.id
    ), '[]'::jsonb)
  )
  from public.final_matches fm where fm.id = p_match_id;
$$;

-- Rencontre commencée : période lancée ou saisie, ou rencontre terminée.
create function public._final_match_started(p_match_id uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.final_matches fm where fm.id = p_match_id and fm.done)
    or exists (
      select 1 from public.final_periods p
      where p.match_id = p_match_id and (p.launched_at is not null or p.entered_at is not null)
    );
$$;

-- Place le vainqueur et le perdant (null tant que la rencontre n'est pas terminée) dans les
-- rencontres alimentées par celle-ci. Une rencontre alimentée commencée dont l'équipe
-- changerait : FINAL_NEXT_STARTED.
create function public._final_propagate(p_match_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_m public.final_matches;
  v_n public.final_matches;
  v_winner uuid;
  v_loser uuid;
  v_a uuid;
  v_b uuid;
begin
  select * into v_m from public.final_matches fm where fm.id = p_match_id;
  if v_m.done and v_m.winner is not null then
    v_winner := v_m.winner;
    v_loser := case when v_m.winner = v_m.team_a then v_m.team_b else v_m.team_a end;
  end if;
  for v_n in
    select * from public.final_matches fm
    where fm.tournament_id = v_m.tournament_id and fm.category_id = v_m.category_id
      and (
        (fm.source_a ->> 'kind' in ('winner', 'loser') and fm.source_a ->> 'match' = v_m.idx::text)
        or (fm.source_b ->> 'kind' in ('winner', 'loser') and fm.source_b ->> 'match' = v_m.idx::text)
      )
    order by fm.idx
    for update
  loop
    v_a := case
      when v_n.source_a ->> 'kind' in ('winner', 'loser') and v_n.source_a ->> 'match' = v_m.idx::text
        then case when v_n.source_a ->> 'kind' = 'winner' then v_winner else v_loser end
      else v_n.team_a end;
    v_b := case
      when v_n.source_b ->> 'kind' in ('winner', 'loser') and v_n.source_b ->> 'match' = v_m.idx::text
        then case when v_n.source_b ->> 'kind' = 'winner' then v_winner else v_loser end
      else v_n.team_b end;
    if v_a is distinct from v_n.team_a or v_b is distinct from v_n.team_b then
      if public._final_match_started(v_n.id) then
        raise exception 'FINAL_NEXT_STARTED' using errcode = 'P0001';
      end if;
      update public.final_matches set team_a = v_a, team_b = v_b where id = v_n.id;
    end if;
  end loop;
end;
$$;

-- Rencontre d'un appel de pilotage : droits et verrous, puis la ligne verrouillée.
-- Rencontre inconnue et absence de droits renvoient le même code.
create function public._final_match_for_update(p_match_id uuid) returns public.final_matches
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_m public.final_matches;
begin
  if auth.uid() is null or p_match_id is null then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v_m from public.final_matches fm where fm.id = p_match_id;
  if not found then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  perform public._finals_guard(v_m.tournament_id, false);
  select * into v_m from public.final_matches fm where fm.id = p_match_id for update;
  if not found then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return v_m;
end;
$$;

-- Motif d'une correction : null si vide ; INVALID_REASON au-delà de 500 caractères.
create function public._final_reason(p_reason text) returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_reason text := nullif(btrim(p_reason), '');
begin
  if v_reason is not null and char_length(v_reason) > 500 then
    raise exception 'INVALID_REASON' using errcode = 'P0001';
  end if;
  return v_reason;
end;
$$;

-- Gabarits par défaut (DEFAULT_FINAL_TEMPLATES, src/domain/finals/templates.ts).
create function public._final_default_templates() returns jsonb
language sql
immutable
set search_path = ''
as $$
  select '{
    "main": [
      {"label": "Foot à 5", "minutes": 6, "mode": "score", "workshopId": null},
      {"label": "Foot à 5", "minutes": 6, "mode": "score", "workshopId": null}
    ],
    "final": [
      {"label": "Panna", "minutes": 3, "mode": "winner_point", "workshopId": null},
      {"label": "Match urbain surprise", "minutes": 3, "mode": "winner_point", "workshopId": null},
      {"label": "Basket 3c3", "minutes": 6, "mode": "score", "workshopId": null},
      {"label": "Foot à 5", "minutes": 6, "mode": "score", "workshopId": null}
    ]
  }'::jsonb;
$$;

-- Remplace les périodes d'une rencontre par p_periods ([{ label, minutes, mode, workshopId }],
-- 1..6) ; un atelier hors du tournoi est refusé (p_strict) ou ignoré (gabarit enregistré).
-- INVALID_FORM si la forme est invalide.
create function public._final_write_periods(p_match_id uuid, p_periods jsonb, p_strict boolean) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tournament_id uuid;
begin
  select fm.tournament_id into v_tournament_id from public.final_matches fm where fm.id = p_match_id;
  begin
    if jsonb_typeof(p_periods) is distinct from 'array'
       or jsonb_array_length(p_periods) not between 1 and 6
       or exists (
         select 1 from jsonb_array_elements(p_periods) e
         where jsonb_typeof(e.value) <> 'object'
            or jsonb_typeof(e.value -> 'label') is distinct from 'string'
            or char_length(btrim(e.value ->> 'label')) not between 1 and 60
            or jsonb_typeof(e.value -> 'minutes') is distinct from 'number'
            or (e.value ->> 'minutes')::int not between 1 and 30
            or coalesce(e.value ->> 'mode', '') not in ('score', 'winner_point')
            or jsonb_typeof(coalesce(e.value -> 'workshopId', 'null'::jsonb)) not in ('null', 'string')
            or (
              p_strict and e.value ->> 'workshopId' is not null and not exists (
                select 1 from public.workshops w
                where w.id = (e.value ->> 'workshopId')::uuid and w.tournament_id = v_tournament_id
              )
            )
       ) then
      raise exception 'INVALID_FORM' using errcode = 'P0001';
    end if;
    delete from public.final_periods where match_id = p_match_id;
    insert into public.final_periods (match_id, idx, label, workshop_id, minutes, mode)
    select p_match_id, (e.ord - 1)::int, btrim(e.value ->> 'label'),
      (
        select w.id from public.workshops w
        where w.id::text = e.value ->> 'workshopId' and w.tournament_id = v_tournament_id
      ),
      (e.value ->> 'minutes')::int, e.value ->> 'mode'
    from jsonb_array_elements(p_periods) with ordinality as e(value, ord);
  exception
    when sqlstate 'P0001' then
      raise;
    when data_exception then
      raise exception 'INVALID_FORM' using errcode = 'P0001';
  end;
end;
$$;

-- Forme du tableau envoyé par la table (voir final_qualify) pour p_seeds qualifiés au
-- format p_format. Lève INVALID_FORM.
create function public._final_check_plan(p_plan jsonb, p_seeds int, p_format text) returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_matches jsonb := p_plan -> 'matches';
  v_byes jsonb := coalesce(p_plan -> 'byes', '[]'::jsonb);
  v_count int;
  v_m record;
  v_side text;
  v_src jsonb;
  v_bye record;
begin
  begin
    if jsonb_typeof(p_plan) is distinct from 'object'
       or jsonb_typeof(v_matches) is distinct from 'array'
       or jsonb_typeof(v_byes) is distinct from 'array' then
      raise exception 'INVALID_FORM' using errcode = 'P0001';
    end if;
    v_count := jsonb_array_length(v_matches);
    if v_count not between 1 and 200 then
      raise exception 'INVALID_FORM' using errcode = 'P0001';
    end if;
    for v_m in select e.value, (e.ord - 1)::int as pos from jsonb_array_elements(v_matches) with ordinality as e(value, ord) loop
      if jsonb_typeof(v_m.value) <> 'object'
         or jsonb_typeof(v_m.value -> 'index') is distinct from 'number'
         or (v_m.value ->> 'index')::int <> v_m.pos
         or jsonb_typeof(v_m.value -> 'round') is distinct from 'number'
         or (v_m.value ->> 'round')::int < 1
         or coalesce(v_m.value ->> 'stage', '') not in ('main', 'third', 'placement', 'pool')
         or jsonb_typeof(v_m.value -> 'label') is distinct from 'string'
         or char_length(v_m.value ->> 'label') not between 1 and 80
         or coalesce(v_m.value ->> 'template', '') not in ('main', 'final')
         or v_m.value -> 'a' = v_m.value -> 'b'
         or (
           jsonb_typeof(coalesce(v_m.value -> 'places', 'null'::jsonb)) <> 'null'
           and (
             jsonb_typeof(v_m.value -> 'places') <> 'array'
             or jsonb_array_length(v_m.value -> 'places') <> 2
             or exists (
               select 1 from jsonb_array_elements(v_m.value -> 'places') pl
               where jsonb_typeof(pl.value) <> 'number' or (pl.value #>> '{}')::int < 1
             )
           )
         ) then
        raise exception 'INVALID_FORM' using errcode = 'P0001';
      end if;
      foreach v_side in array array['a', 'b'] loop
        v_src := v_m.value -> v_side;
        if jsonb_typeof(v_src) is distinct from 'object'
           or not (
             (v_src ->> 'kind' = 'seed' and jsonb_typeof(v_src -> 'seed') = 'number'
               and (v_src ->> 'seed')::int between 1 and p_seeds)
             or (v_src ->> 'kind' in ('winner', 'loser') and jsonb_typeof(v_src -> 'match') = 'number'
               and (v_src ->> 'match')::int between 0 and v_m.pos - 1)
           ) then
          raise exception 'INVALID_FORM' using errcode = 'P0001';
        end if;
      end loop;
    end loop;
    -- Exemptions : la tête de série figure déjà comme provenance du côté indiqué.
    for v_bye in select e.value from jsonb_array_elements(v_byes) e loop
      if jsonb_typeof(v_bye.value) <> 'object'
         or jsonb_typeof(v_bye.value -> 'seed') is distinct from 'number'
         or jsonb_typeof(v_bye.value -> 'toMatch') is distinct from 'number'
         or coalesce(v_bye.value ->> 'side', '') not in ('a', 'b')
         or (v_bye.value ->> 'toMatch')::int not between 0 and v_count - 1
         or (v_matches -> (v_bye.value ->> 'toMatch')::int -> (v_bye.value ->> 'side'))
           is distinct from jsonb_build_object('kind', 'seed', 'seed', (v_bye.value ->> 'seed')::int) then
        raise exception 'INVALID_FORM' using errcode = 'P0001';
      end if;
    end loop;
    -- Têtes de série citées (provenances et exemptions) = exactement {1..N} : chaque
    -- qualifié joue. Une poule cite plusieurs fois chaque tête de série (pas d'unicité).
    -- Seule exception : matchs de classement pour tous à effectif impair, la dernière tête
    -- de série garde sa place sans rencontre ({1..N-1}, spec § 5.2).
    if array(
      select x.seed
      from (
        select (src.value ->> 'seed')::int as seed
        from jsonb_array_elements(v_matches) m
        cross join lateral (values (m.value -> 'a'), (m.value -> 'b')) as src(value)
        where src.value ->> 'kind' = 'seed'
        union
        select (b.value ->> 'seed')::int from jsonb_array_elements(v_byes) b
      ) x
      order by x.seed
    ) is distinct from array(
      select generate_series(
        1, case when p_format = 'placement_all' and p_seeds % 2 = 1 then p_seeds - 1 else p_seeds end
      )
    ) then
      raise exception 'INVALID_FORM' using errcode = 'P0001';
    end if;
  exception
    when sqlstate 'P0001' then
      raise;
    when data_exception then
      raise exception 'INVALID_FORM' using errcode = 'P0001';
  end;
end;
$$;

-- ---------------------------------------------------------------------------
-- Qualification et annulation
-- ---------------------------------------------------------------------------

-- p_ranked : équipes qualifiées dans l'ordre du classement préliminaire (rang i = p_ranked[i]).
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
create function public.final_qualify(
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
begin
  perform public._finals_guard(p_tournament_id, true);
  if not exists (
    select 1 from public.tournament_categories c where c.id = p_category_id and c.tournament_id = p_tournament_id
  ) then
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

  -- Équipes éligibles : confirmées ou présentes de la catégorie ET présentes dans les équipes
  -- du planning publié (published_snapshot -> 'teams', la liste que le navigateur classe) ;
  -- une équipe inscrite sur place après la publication n'est pas classée : elle ne se qualifie
  -- pas et ne bloque pas la qualification. Effectif attendu (qualifiersFor) borné à ces équipes.
  select coalesce(array_agg(tm.id), '{}') into v_eligible_ids
  from public.teams tm
  where tm.tournament_id = p_tournament_id and tm.category_id = p_category_id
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

-- Supprime le tableau de la catégorie. Sans tableau : rien. FINAL_STARTED si une période a
-- été lancée ou saisie, ou si une rencontre est terminée (forfait).
create function public.final_cancel(p_tournament_id uuid, p_category_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public._finals_guard(p_tournament_id, true);
  if not exists (
    select 1 from public.final_brackets fb where fb.tournament_id = p_tournament_id and fb.category_id = p_category_id
  ) then
    return;
  end if;
  if exists (
    select 1 from public.final_matches fm
    where fm.tournament_id = p_tournament_id and fm.category_id = p_category_id
      and public._final_match_started(fm.id)
  ) then
    raise exception 'FINAL_STARTED' using errcode = 'P0001';
  end if;
  delete from public.final_brackets where tournament_id = p_tournament_id and category_id = p_category_id;
  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    auth.uid(), 'finals.cancelled', 'tournament', p_tournament_id::text,
    jsonb_build_object('tournament_id', p_tournament_id, 'category_id', p_category_id)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Composition et saisie d'une rencontre
-- ---------------------------------------------------------------------------

-- p_periods : [{ label, minutes (1..30), mode ('score' | 'winner_point'), workshopId }], 1..6.
create function public.final_set_periods(p_match_id uuid, p_periods jsonb) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_m public.final_matches;
begin
  v_m := public._final_match_for_update(p_match_id);
  if public._final_match_started(v_m.id) then
    raise exception 'FINAL_STARTED' using errcode = 'P0001';
  end if;
  perform public._final_write_periods(v_m.id, p_periods, true);
end;
$$;

-- Saisie d'une période p_idx (0..) : mode « score » = p_score_a et p_score_b (p_winner_side
-- null) ; « point au vainqueur » = p_winner_side ('a' | 'b'), ou deux scores (vainqueur
-- déduit, p_winner_side null ou identique ; égalité = période nulle). Les trois à null :
-- saisie effacée (rencontre non terminée). Rencontre terminée : correction (motif exigé),
-- vainqueur recalculé ; si la règle d'égalité ne désigne plus de vainqueur, la rencontre est
-- rouverte (à terminer de nouveau par final_finish).
create function public.final_save_period(
  p_match_id uuid,
  p_idx int,
  p_score_a int,
  p_score_b int,
  p_winner_side text,
  p_reason text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_m public.final_matches;
  v_p public.final_periods;
  v_reason text := public._final_reason(p_reason);
  v_clear boolean := p_score_a is null and p_score_b is null and p_winner_side is null;
  v_side text := p_winner_side;
  v_before jsonb;
  v_score record;
  v_decision text;
  v_rule text;
  v_winner uuid;
  v_decided text;
begin
  v_m := public._final_match_for_update(p_match_id);
  select * into v_p from public.final_periods p where p.match_id = v_m.id and p.idx = p_idx;
  if not found then
    raise exception 'INVALID_FORM' using errcode = 'P0001';
  end if;
  if v_m.team_a is null or v_m.team_b is null then
    raise exception 'FINAL_NOT_READY' using errcode = 'P0001';
  end if;

  if not v_clear then
    if (p_winner_side is not null and p_winner_side not in ('a', 'b'))
       or p_score_a < 0 or p_score_b < 0 or p_score_a > 999 or p_score_b > 999
       or ((p_score_a is null) <> (p_score_b is null)) then
      raise exception 'INVALID_FORM' using errcode = 'P0001';
    end if;
    if v_p.mode = 'score' then
      if p_score_a is null or p_winner_side is not null then
        raise exception 'INVALID_FORM' using errcode = 'P0001';
      end if;
    elsif p_score_a is not null then
      v_side := case when p_score_a > p_score_b then 'a' when p_score_b > p_score_a then 'b' end;
      if p_winner_side is not null and p_winner_side is distinct from v_side then
        raise exception 'INVALID_FORM' using errcode = 'P0001';
      end if;
    end if;
  end if;

  -- Rejeu : saisie identique à la période enregistrée.
  if v_p.score_a is not distinct from p_score_a and v_p.score_b is not distinct from p_score_b
     and v_p.winner_side is not distinct from v_side
     and (v_p.entered_at is not null) = not v_clear then
    return;
  end if;

  if v_m.done then
    if v_clear then
      raise exception 'INVALID_FORM' using errcode = 'P0001';
    end if;
    if v_reason is null then
      raise exception 'CORRECTION_REASON_REQUIRED' using errcode = 'P0001';
    end if;
    v_before := public._final_match_state(v_m.id);
  end if;

  update public.final_periods set
    score_a = p_score_a,
    score_b = p_score_b,
    winner_side = v_side,
    entered_at = case when v_clear then null else now() end,
    entered_by = case when v_clear then null else v_uid end
  where match_id = v_m.id and idx = p_idx;

  if v_m.done then
    select * into v_score from public._final_score(v_m.id);
    if v_m.stage = 'pool' then
      update public.final_matches set
        winner = case when v_score.score_a > v_score.score_b then team_a
          when v_score.score_b > v_score.score_a then team_b end,
        decided_by = 'score'
      where id = v_m.id;
    elsif v_m.decided_by is distinct from 'forfeit' then
      v_rule := public._final_tie_rule(v_m.tournament_id);
      v_decision := public._final_decide(
        v_score.score_a, v_score.score_b, v_rule,
        public._final_prelim_rank(v_m.id, v_m.team_a), public._final_prelim_rank(v_m.id, v_m.team_b),
        case when v_m.decided_by = 'table' then case when v_m.winner = v_m.team_a then 'a' else 'b' end end,
        exists (select 1 from public.final_periods p where p.match_id = v_m.id and p.extra)
      );
      if v_decision in ('a', 'b') then
        v_winner := case when v_decision = 'a' then v_m.team_a else v_m.team_b end;
        v_decided := case when v_score.score_a <> v_score.score_b then 'score'
          when v_rule = 'preliminary_rank' then 'prelim' else 'table' end;
        update public.final_matches set
          winner = v_winner,
          decided_by = v_decided,
          shootout_a = case when v_decided = 'table' then shootout_a end,
          shootout_b = case when v_decided = 'table' then shootout_b end
        where id = v_m.id;
      else
        update public.final_matches set
          winner = null, decided_by = null, shootout_a = null, shootout_b = null, done = false
        where id = v_m.id;
      end if;
    end if;
    perform public._final_propagate(v_m.id);
    insert into public.final_corrections (match_id, author, before, after, reason)
    values (v_m.id, v_uid, v_before, public._final_match_state(v_m.id), v_reason);
  end if;

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    v_uid, 'final.period_saved', 'final_match', v_m.id::text,
    jsonb_build_object(
      'tournament_id', v_m.tournament_id, 'category_id', v_m.category_id, 'match_id', v_m.id,
      'idx', p_idx, 'correction', v_m.done, 'cleared', v_clear
    )
  );
end;
$$;

-- Prolongation (règle 'extra_time') : rencontre à élimination non terminée, équipes connues,
-- toutes les périodes saisies, cumul égal, aucune prolongation ; sinon FINAL_EXTRA_INVALID.
create function public.final_add_extra(p_match_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_m public.final_matches;
  v_score record;
begin
  v_m := public._final_match_for_update(p_match_id);
  select * into v_score from public._final_score(v_m.id);
  if public._final_tie_rule(v_m.tournament_id) <> 'extra_time'
     or v_m.stage = 'pool'
     or v_m.done
     or v_m.team_a is null or v_m.team_b is null
     or not v_score.complete
     or v_score.score_a <> v_score.score_b
     or exists (select 1 from public.final_periods p where p.match_id = v_m.id and p.extra) then
    raise exception 'FINAL_EXTRA_INVALID' using errcode = 'P0001';
  end if;
  insert into public.final_periods (match_id, idx, label, workshop_id, minutes, mode, extra)
  select v_m.id, coalesce(max(p.idx), -1) + 1, 'Prolongation',
    (select p2.workshop_id from public.final_periods p2 where p2.match_id = v_m.id order by p2.idx desc limit 1),
    3, 'score', true
  from public.final_periods p where p.match_id = v_m.id;
end;
$$;

-- Termine la rencontre (toutes les périodes saisies, sinon FINAL_NOT_READY). Élimination :
-- règle de decideWinner ; p_winner = vainqueur désigné par la table (pris en compte
-- seulement si la règle le demande, sinon ignoré), FINAL_WINNER_REQUIRED si la règle
-- demande une prolongation ou la table ; tirs au but (p_shootout_*) gardés seulement pour
-- un vainqueur désigné par la table. Poule : vainqueur = cumul le plus haut, nul permis.
-- Rappel sur une rencontre terminée : correction (motif exigé).
create function public.final_finish(
  p_match_id uuid,
  p_winner uuid,
  p_shootout_a int,
  p_shootout_b int,
  p_reason text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_m public.final_matches;
  v_reason text := public._final_reason(p_reason);
  v_score record;
  v_rule text;
  v_decision text;
  v_winner uuid;
  v_decided text;
  v_shoot_a int;
  v_shoot_b int;
  v_before jsonb;
begin
  v_m := public._final_match_for_update(p_match_id);
  if v_m.team_a is null or v_m.team_b is null then
    raise exception 'FINAL_NOT_READY' using errcode = 'P0001';
  end if;
  if p_winner is not null and p_winner is distinct from v_m.team_a and p_winner is distinct from v_m.team_b then
    raise exception 'INVALID_TEAM' using errcode = 'P0001';
  end if;
  if p_shootout_a not between 0 and 99 or p_shootout_b not between 0 and 99 then
    raise exception 'INVALID_FORM' using errcode = 'P0001';
  end if;
  select * into v_score from public._final_score(v_m.id);
  if not v_score.complete then
    raise exception 'FINAL_NOT_READY' using errcode = 'P0001';
  end if;

  if v_m.stage = 'pool' then
    v_winner := case when v_score.score_a > v_score.score_b then v_m.team_a
      when v_score.score_b > v_score.score_a then v_m.team_b end;
    v_decided := 'score';
  else
    v_rule := public._final_tie_rule(v_m.tournament_id);
    v_decision := public._final_decide(
      v_score.score_a, v_score.score_b, v_rule,
      public._final_prelim_rank(v_m.id, v_m.team_a), public._final_prelim_rank(v_m.id, v_m.team_b),
      case when p_winner = v_m.team_a then 'a' when p_winner = v_m.team_b then 'b' end,
      exists (select 1 from public.final_periods p where p.match_id = v_m.id and p.extra)
    );
    if coalesce(v_decision, '') not in ('a', 'b') then
      raise exception 'FINAL_WINNER_REQUIRED' using errcode = 'P0001';
    end if;
    v_winner := case when v_decision = 'a' then v_m.team_a else v_m.team_b end;
    v_decided := case when v_score.score_a <> v_score.score_b then 'score'
      when v_rule = 'preliminary_rank' then 'prelim' else 'table' end;
    if v_decided = 'table' then
      v_shoot_a := p_shootout_a;
      v_shoot_b := p_shootout_b;
    end if;
  end if;

  if v_m.done then
    if v_m.winner is not distinct from v_winner and v_m.decided_by is not distinct from v_decided
       and v_m.forfeit_team is null
       and v_m.shootout_a is not distinct from v_shoot_a and v_m.shootout_b is not distinct from v_shoot_b then
      return;
    end if;
    if v_reason is null then
      raise exception 'CORRECTION_REASON_REQUIRED' using errcode = 'P0001';
    end if;
    v_before := public._final_match_state(v_m.id);
  end if;

  update public.final_matches set
    winner = v_winner, decided_by = v_decided, forfeit_team = null,
    shootout_a = v_shoot_a, shootout_b = v_shoot_b, done = true
  where id = v_m.id;
  perform public._final_propagate(v_m.id);

  if v_m.done then
    insert into public.final_corrections (match_id, author, before, after, reason)
    values (v_m.id, v_uid, v_before, public._final_match_state(v_m.id), v_reason);
  end if;
  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    v_uid, 'final.finished', 'final_match', v_m.id::text,
    jsonb_build_object(
      'tournament_id', v_m.tournament_id, 'category_id', v_m.category_id, 'match_id', v_m.id,
      'winner', v_winner, 'decided_by', v_decided, 'correction', v_m.done
    )
  );
end;
$$;

-- Forfait de p_team_id : l'adversaire gagne, rencontre terminée (decided_by 'forfeit').
-- Forfait de l'autre équipe sur une rencontre déjà gagnée par forfait : les deux équipes
-- sont forfait (forfeit_team null), la mieux classée au préliminaire avance. Sur une
-- rencontre terminée : correction (motif exigé), sauf rejeu identique.
create function public.final_forfeit(p_match_id uuid, p_team_id uuid, p_reason text default null) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_m public.final_matches;
  v_reason text := public._final_reason(p_reason);
  v_other uuid;
  v_winner uuid;
  v_forfeit uuid;
  v_before jsonb;
begin
  v_m := public._final_match_for_update(p_match_id);
  if v_m.team_a is null or v_m.team_b is null then
    raise exception 'FINAL_NOT_READY' using errcode = 'P0001';
  end if;
  if p_team_id is null or (p_team_id <> v_m.team_a and p_team_id <> v_m.team_b) then
    raise exception 'INVALID_TEAM' using errcode = 'P0001';
  end if;
  v_other := case when p_team_id = v_m.team_a then v_m.team_b else v_m.team_a end;

  if v_m.done and v_m.decided_by = 'forfeit' then
    if v_m.forfeit_team is null or v_m.forfeit_team = p_team_id then
      return; -- rejeu
    end if;
    -- Double forfait : meilleur rang préliminaire.
    v_winner := case
      when public._final_prelim_rank(v_m.id, v_m.team_a) < public._final_prelim_rank(v_m.id, v_m.team_b)
        then v_m.team_a else v_m.team_b end;
    v_forfeit := null;
  else
    v_winner := v_other;
    v_forfeit := p_team_id;
  end if;

  if v_m.done then
    if v_reason is null then
      raise exception 'CORRECTION_REASON_REQUIRED' using errcode = 'P0001';
    end if;
    v_before := public._final_match_state(v_m.id);
  end if;

  update public.final_matches set
    winner = v_winner, decided_by = 'forfeit', forfeit_team = v_forfeit,
    shootout_a = null, shootout_b = null, done = true
  where id = v_m.id;
  perform public._final_propagate(v_m.id);

  if v_m.done then
    insert into public.final_corrections (match_id, author, before, after, reason)
    values (v_m.id, v_uid, v_before, public._final_match_state(v_m.id), v_reason);
  end if;
  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    v_uid, 'final.forfeit', 'final_match', v_m.id::text,
    jsonb_build_object(
      'tournament_id', v_m.tournament_id, 'category_id', v_m.category_id, 'match_id', v_m.id,
      'team_id', p_team_id, 'double', v_forfeit is null, 'correction', v_m.done
    )
  );
end;
$$;

-- Rouvre une rencontre terminée (forfait de la mauvaise équipe, double forfait, résultat à
-- reprendre) : vainqueur, mode de décision, forfait et tirs au but effacés, périodes saisies
-- conservées ; la rencontre se termine de nouveau par final_finish ou final_forfeit. Motif
-- exigé (CORRECTION_REASON_REQUIRED), tracé dans final_corrections (avant / après). Les
-- rencontres alimentées perdent l'équipe placée, sauf si l'une d'elles a commencé :
-- FINAL_NEXT_STARTED, rien n'est écrit. Rencontre non terminée (rejeu) : rien.
create function public.final_reopen(p_match_id uuid, p_reason text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_m public.final_matches;
  v_reason text := public._final_reason(p_reason);
  v_before jsonb;
begin
  v_m := public._final_match_for_update(p_match_id);
  if not v_m.done then
    return; -- rejeu (rencontre déjà rouverte)
  end if;
  if v_reason is null then
    raise exception 'CORRECTION_REASON_REQUIRED' using errcode = 'P0001';
  end if;
  v_before := public._final_match_state(v_m.id);
  update public.final_matches set
    winner = null, decided_by = null, forfeit_team = null, shootout_a = null, shootout_b = null, done = false
  where id = v_m.id;
  perform public._final_propagate(v_m.id);
  insert into public.final_corrections (match_id, author, before, after, reason)
  values (v_m.id, v_uid, v_before, public._final_match_state(v_m.id), v_reason);
  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    v_uid, 'final.reopened', 'final_match', v_m.id::text,
    jsonb_build_object('tournament_id', v_m.tournament_id, 'category_id', v_m.category_id, 'match_id', v_m.id)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Lecture publique
-- ---------------------------------------------------------------------------

-- { categories: [{ categoryId, seeds: [{ seed, teamId, prelimRank }], matches: [{ id, idx,
-- round, stage, label, teamA, teamB, sourceA, sourceB, places, winner, decidedBy, forfeitTeam,
-- shootoutA, shootoutB, done, periods: [{ idx, label, workshopId, minutes, mode, extra,
-- scoreA, scoreB, winnerSide, launchedAt, entered }] }] }] } ; null si tournoi brouillon ou
-- planning non publié (mêmes conditions que public_results). Ni auteur, ni motif.
create function public.public_finals(p_slug text) returns jsonb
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
    'categories', coalesce((
    select jsonb_agg(jsonb_build_object(
        'categoryId', fb.category_id,
        'seeds', (
          select coalesce(jsonb_agg(jsonb_build_object(
              'seed', s.ord, 'teamId', s.team_id, 'prelimRank', fb.prelim_ranks[s.ord]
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
      ) order by c.sort_order, c.label, c.id)
    from public.final_brackets fb
    join public.tournament_categories c on c.id = fb.category_id
    where fb.tournament_id = v_id
  ), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------
-- Bonus qualificatifs : _results_payload redéfinie (même signature)
-- ---------------------------------------------------------------------------

-- Redéfinie depuis 20261210001000 : clé « bonus » ({ [teamId]: points }, équipes classées
-- dont le bonus est > 0) ajoutée, le reste à l'identique.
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
    select m.id, m.phase, m.round, b.idx, m.workshop_id, m.category_id,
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
      select jsonb_object_agg(d.category_id, to_jsonb(d.team_ids))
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
-- Chrono des périodes, bloc « Phase finale », mode d'écran « finals » (module 4b étendu)
-- ---------------------------------------------------------------------------

-- Créneau « final » : périodes de rencontres lancées ensemble (final_slots = [{ matchId,
-- idx }], non vide), sans entrée du déroulé (slot_round et slot_break_index null) ; les
-- autres créneaux n'en ont pas.
alter table public.live_state drop constraint live_state_slot_kind_check;
alter table public.live_state add constraint live_state_slot_kind_check
  check (slot_kind in ('round', 'break', 'final'));
alter table public.live_state add column final_slots jsonb not null default '[]'
  constraint live_state_final_slots_type_check check (jsonb_typeof(final_slots) = 'array');
alter table public.live_state drop constraint live_state_slot_check;
alter table public.live_state add constraint live_state_slot_check check (status = 'idle' or (
  day_index is not null and slot_kind is not null and started_at is not null
  and play_seconds is not null and slot_seconds is not null
  and (slot_kind = 'final') = (jsonb_array_length(final_slots) > 0)
  and (slot_kind <> 'final' or (slot_round is null and slot_break_index is null))
));

alter table public.live_state drop constraint live_state_screen_mode_check;
alter table public.live_state add constraint live_state_screen_mode_check
  check (screen_mode in ('rotation', 'announcement', 'podium', 'finals'));

-- Bloc « Phase finale » du déroulé : se lance comme un autre bloc, sans rencontre.
alter table public.schedule_breaks drop constraint schedule_breaks_kind_check;
alter table public.schedule_breaks add constraint schedule_breaks_kind_check
  check (kind in ('rupture', 'story', 'show', 'ceremony', 'snack', 'pause', 'finals'));

-- Redéfinie (même signature) : un créneau du déroulé remplace aussi un créneau « final »
-- (final_slots vidé).
create or replace function public.live_launch(
  p_tournament_id uuid,
  p_day_index int,
  p_kind text,
  p_round int,
  p_break_index int,
  p_play_seconds int,
  p_slot_seconds int
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_state public.live_state;
  v_entry jsonb;
  v_start timestamptz;
  v_slot jsonb;
begin
  perform public._live_guard(p_tournament_id);
  v_entry := public._live_slot_entry(p_tournament_id, p_day_index, p_kind, p_round, p_break_index);
  v_start := (v_entry ->> 'start')::timestamptz;
  -- Durée du créneau = sa longueur prévue ; début prévu à 6 h au plus de maintenant (un
  -- créneau d'un autre jour lancé par erreur n'enregistre pas un retard de ±24 h).
  if v_entry is null
     or p_play_seconds is null or p_slot_seconds is null
     or p_slot_seconds < 1
     or p_slot_seconds <> round(extract(epoch from (v_entry ->> 'end')::timestamptz - v_start))
     or p_play_seconds not between 0 and p_slot_seconds
     or abs(extract(epoch from now() - v_start)) > 21600 then
    raise exception 'LIVE_INVALID_SLOT' using errcode = 'P0001';
  end if;
  v_slot := jsonb_build_object(
    'dayIndex', p_day_index, 'kind', p_kind, 'round', p_round, 'breakIndex', p_break_index
  );

  v_state := public._live_lock(p_tournament_id);
  if v_state.status = 'running'
     and v_state.day_index = p_day_index
     and v_state.slot_kind = p_kind
     and v_state.slot_round is not distinct from p_round
     and v_state.slot_break_index is not distinct from p_break_index
     and v_state.started_at > now() - interval '5 seconds' then
    return;
  end if;

  update public.live_state set
    status = 'running',
    day_index = p_day_index,
    slot_kind = p_kind,
    slot_round = p_round,
    slot_break_index = p_break_index,
    final_slots = '[]',
    started_at = now(),
    paused_at = null,
    paused_seconds = 0,
    play_seconds = p_play_seconds,
    slot_seconds = p_slot_seconds,
    launched = case when launched @> jsonb_build_array(v_slot) then launched else launched || v_slot end,
    updated_at = now()
  where tournament_id = p_tournament_id;

  insert into public.day_delays (tournament_id, day_index, seconds, from_start, updated_at)
  values (p_tournament_id, p_day_index, round(extract(epoch from now() - v_start))::int, v_start, now())
  on conflict (tournament_id, day_index) do update set
    seconds = excluded.seconds,
    from_start = excluded.from_start,
    updated_at = excluded.updated_at;
end;
$$;

-- Lance des périodes de phase finale : p_slots = [{ "matchId": uuid, "idx": int }, …], une
-- rencontre au plus une fois, deux rencontres lancées ensemble sans équipe commune ;
-- "relaunch" (booléen, false par défaut) facultatif. Chaque couple désigne la prochaine
-- période d'une rencontre du tournoi prête (deux équipes connues) et non terminée : sa
-- période non saisie de plus petit indice (une période saisie ne se lance ni ne se relance
-- jamais). Sans "relaunch", elle ne doit pas avoir été lancée (un double envoi, un second
-- onglet ou une relecture périmée est refusé). Avec "relaunch": true, elle doit avoir été
-- lancée et ne plus être en jeu : refusée tant que le créneau en cours (running ou paused,
-- temps non écoulé, même calcul que clockAt) la contient ; la table l'arrête d'abord. Une
-- pause ne suffit pas : la reprise (live_resume) est le chemin d'une période en pause, et
-- relancer depuis la pause effacerait son temps sans arrêt explicite. launched_at est remis
-- au nouveau lancement. p_day_index un jour du planning publié. Sinon LIVE_INVALID_SLOT.
-- Jeu = créneau = la plus longue de ces périodes ; launched_at posé ; le créneau en cours
-- est remplacé (pause remise à zéro) comme par live_launch. Ni le retard du jour
-- (day_delays) ni les créneaux lancés du déroulé (launched) ne changent. Pause, reprise et
-- arrêt : live_pause, live_resume, live_stop.
create function public.live_launch_final(p_tournament_id uuid, p_day_index int, p_slots jsonb) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_slots jsonb;
  v_relaunch jsonb;
  v_count int;
  v_valid int;
  v_minutes int;
  v_state public.live_state;
begin
  perform public._finals_guard(p_tournament_id, false);
  begin
    if jsonb_typeof(p_slots) is distinct from 'array'
       or jsonb_array_length(p_slots) not between 1 and 200
       or exists (
         select 1 from jsonb_array_elements(p_slots) e
         where jsonb_typeof(e.value) <> 'object'
            or jsonb_typeof(e.value -> 'matchId') is distinct from 'string'
            or jsonb_typeof(e.value -> 'idx') is distinct from 'number'
            or coalesce(jsonb_typeof(e.value -> 'relaunch'), 'boolean') <> 'boolean'
       )
       or not exists (
         select 1
         from public.schedules s
         cross join lateral jsonb_array_elements(s.published_snapshot -> 'days') d
         where s.tournament_id = p_tournament_id
           and jsonb_typeof(s.published_snapshot -> 'days') = 'array'
           and d.value ->> 'dayIndex' = p_day_index::text
       ) then
      raise exception 'LIVE_INVALID_SLOT' using errcode = 'P0001';
    end if;
    select jsonb_agg(jsonb_build_object('matchId', (e.value ->> 'matchId')::uuid, 'idx', (e.value ->> 'idx')::int)
        order by e.ord),
      jsonb_agg(coalesce((e.value ->> 'relaunch')::boolean, false) order by e.ord),
      count(*), count(distinct (e.value ->> 'matchId')::uuid)
      into v_slots, v_relaunch, v_count, v_valid
    from jsonb_array_elements(p_slots) with ordinality as e(value, ord);
  exception
    when sqlstate 'P0001' then
      raise;
    when data_exception then
      raise exception 'LIVE_INVALID_SLOT' using errcode = 'P0001';
  end;
  if v_valid <> v_count then
    raise exception 'LIVE_INVALID_SLOT' using errcode = 'P0001';
  end if;

  -- Rencontres verrouillées (ordre stable) avant de lire leurs périodes.
  perform 1 from public.final_matches fm
  where fm.tournament_id = p_tournament_id
    and fm.id in (select (e.value ->> 'matchId')::uuid from jsonb_array_elements(v_slots) e)
  order by fm.id
  for update;

  -- Créneau en cours (verrouillé par _live_lock) : périodes encore en jeu.
  select * into v_state from public.live_state ls where ls.tournament_id = p_tournament_id;

  select count(*), max(p.minutes) into v_valid, v_minutes
  from jsonb_array_elements(v_slots) with ordinality as e(value, ord)
  join public.final_matches fm on fm.id = (e.value ->> 'matchId')::uuid
  join public.final_periods p on p.match_id = fm.id and p.idx = (e.value ->> 'idx')::int
  where fm.tournament_id = p_tournament_id
    and fm.team_a is not null and fm.team_b is not null and not fm.done
    and p.entered_at is null
    and p.idx = (select min(q.idx) from public.final_periods q where q.match_id = fm.id and q.entered_at is null)
    and case when (v_relaunch ->> (e.ord - 1)::int)::boolean
      then p.launched_at is not null
        and not (
          coalesce(v_state.status, 'idle') in ('running', 'paused')
          and v_state.slot_kind = 'final'
          and v_state.final_slots @> jsonb_build_array(jsonb_build_object('matchId', fm.id, 'idx', p.idx))
          and extract(epoch from (
            case when v_state.status = 'paused' then coalesce(v_state.paused_at, now()) else now() end
            - v_state.started_at
          )) - v_state.paused_seconds < v_state.slot_seconds
        )
      else p.launched_at is null end;
  if v_valid <> v_count then
    raise exception 'LIVE_INVALID_SLOT' using errcode = 'P0001';
  end if;
  -- Une équipe ne joue qu'une rencontre à la fois (poule finale, rencontres de tours différents).
  if exists (
    select 1
    from jsonb_array_elements(v_slots) e
    join public.final_matches fm on fm.id = (e.value ->> 'matchId')::uuid
    cross join lateral (values (fm.team_a), (fm.team_b)) as t(team_id)
    group by t.team_id
    having count(*) > 1
  ) then
    raise exception 'LIVE_INVALID_SLOT' using errcode = 'P0001';
  end if;

  update public.final_periods p set launched_at = now()
  from jsonb_array_elements(v_slots) e
  where p.match_id = (e.value ->> 'matchId')::uuid and p.idx = (e.value ->> 'idx')::int;

  update public.live_state set
    status = 'running',
    day_index = p_day_index,
    slot_kind = 'final',
    slot_round = null,
    slot_break_index = null,
    final_slots = v_slots,
    started_at = now(),
    paused_at = null,
    paused_seconds = 0,
    play_seconds = v_minutes * 60,
    slot_seconds = v_minutes * 60,
    updated_at = now()
  where tournament_id = p_tournament_id;
end;
$$;

-- Redéfinie (même signature) : mode « finals » (tableau et rencontres en cours).
create or replace function public.set_screen(p_tournament_id uuid, p_mode text, p_announcement text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_text text := nullif(btrim(p_announcement), '');
begin
  if not public._can_score_table(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  perform 1 from public.tournaments t where t.id = p_tournament_id for share;
  if not exists (
    select 1
    from public.tournaments t
    join public.schedules s on s.tournament_id = t.id
    where t.id = p_tournament_id
      and t.status in ('in_progress', 'finished')
      and s.status = 'published'
      and s.published_snapshot is not null
  ) then
    raise exception 'RESULTS_CLOSED' using errcode = 'P0001';
  end if;
  if p_mode is null or p_mode not in ('rotation', 'announcement', 'podium', 'finals')
     or (p_mode = 'announcement' and (v_text is null or char_length(v_text) > 280)) then
    raise exception 'SCREEN_INVALID' using errcode = 'P0001';
  end if;
  perform public._live_lock(p_tournament_id);
  update public.live_state set
    screen_mode = p_mode,
    announcement = case when p_mode = 'announcement' then v_text end,
    updated_at = now()
  where tournament_id = p_tournament_id;
end;
$$;

-- Redéfinie (même signature) : state.slot.kind peut valoir 'final' (round et breakIndex
-- null), state.finalSlots = [{ matchId, idx }] ; screen.mode peut valoir 'finals'.
create or replace function public.public_live(p_slug text) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_state public.live_state;
begin
  select t.id into v_id
  from public.tournaments t
  join public.schedules s on s.tournament_id = t.id
  where t.slug = p_slug and t.status <> 'draft' and s.published_snapshot is not null;
  if v_id is null then
    return null;
  end if;
  select * into v_state from public.live_state where tournament_id = v_id;
  return jsonb_build_object(
    'tournamentId', v_id,
    'serverNow', now(),
    'state', jsonb_build_object(
      'status', coalesce(v_state.status, 'idle'),
      'slot', case when v_state.slot_kind is not null then jsonb_build_object(
        'dayIndex', v_state.day_index,
        'kind', v_state.slot_kind,
        'round', v_state.slot_round,
        'breakIndex', v_state.slot_break_index
      ) end,
      'finalSlots', coalesce(v_state.final_slots, '[]'::jsonb),
      'startedAt', v_state.started_at,
      'pausedAt', v_state.paused_at,
      'pausedSeconds', coalesce(v_state.paused_seconds, 0),
      'playSeconds', coalesce(v_state.play_seconds, 0),
      'slotSeconds', coalesce(v_state.slot_seconds, 0)
    ),
    'launched', coalesce(v_state.launched, '[]'::jsonb),
    'delays', coalesce((
      select jsonb_agg(jsonb_build_object(
          'dayIndex', d.day_index, 'seconds', d.seconds, 'fromStart', d.from_start
        ) order by d.day_index)
      from public.day_delays d where d.tournament_id = v_id
    ), '[]'::jsonb),
    'closedWorkshopIds', coalesce((
      select jsonb_agg(w.id order by w.id)
      from public.workshops w where w.tournament_id = v_id and w.closed_at is not null
    ), '[]'::jsonb),
    'screen', jsonb_build_object(
      'mode', coalesce(v_state.screen_mode, 'rotation'),
      'announcement', v_state.announcement
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Droits d'exécution
-- ---------------------------------------------------------------------------

revoke all on function public._category_qualified(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public._finals_lock_by_match() from public, anon, authenticated, service_role;
revoke all on function public._finals_lock_by_team() from public, anon, authenticated, service_role;
revoke all on function public._finals_lock_by_category() from public, anon, authenticated, service_role;
revoke all on function public._finals_lock_team_row() from public, anon, authenticated, service_role;
revoke all on function public._finals_lock_workshop() from public, anon, authenticated, service_role;
revoke all on function public._finals_lock_new_match() from public, anon, authenticated, service_role;
revoke all on function public._live_signal_by_final_match() from public, anon, authenticated, service_role;
revoke all on function public._finals_guard(uuid, boolean) from public, anon, authenticated, service_role;
revoke all on function public._final_tie_rule(uuid) from public, anon, authenticated, service_role;
revoke all on function public._final_score(uuid) from public, anon, authenticated, service_role;
revoke all on function public._final_decide(int, int, text, int, int, text, boolean) from public, anon, authenticated, service_role;
revoke all on function public._final_prelim_rank(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public._final_match_state(uuid) from public, anon, authenticated, service_role;
revoke all on function public._final_match_started(uuid) from public, anon, authenticated, service_role;
revoke all on function public._final_propagate(uuid) from public, anon, authenticated, service_role;
revoke all on function public._final_match_for_update(uuid) from public, anon, authenticated, service_role;
revoke all on function public._final_reason(text) from public, anon, authenticated, service_role;
revoke all on function public._final_default_templates() from public, anon, authenticated, service_role;
revoke all on function public._final_write_periods(uuid, jsonb, boolean) from public, anon, authenticated, service_role;
revoke all on function public._final_check_plan(jsonb, int, text) from public, anon, authenticated, service_role;
revoke all on function public.final_qualify(uuid, uuid, uuid[], jsonb) from public, anon, authenticated, service_role;
revoke all on function public.final_cancel(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.final_set_periods(uuid, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.final_save_period(uuid, int, int, int, text, text) from public, anon, authenticated, service_role;
revoke all on function public.final_add_extra(uuid) from public, anon, authenticated, service_role;
revoke all on function public.final_finish(uuid, uuid, int, int, text) from public, anon, authenticated, service_role;
revoke all on function public.final_forfeit(uuid, uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.final_reopen(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.public_finals(text) from public, anon, authenticated, service_role;
revoke all on function public.live_launch_final(uuid, int, jsonb) from public, anon, authenticated, service_role;

grant execute on function public.final_qualify(uuid, uuid, uuid[], jsonb) to authenticated;
grant execute on function public.final_cancel(uuid, uuid) to authenticated;
grant execute on function public.final_set_periods(uuid, jsonb) to authenticated;
grant execute on function public.final_save_period(uuid, int, int, int, text, text) to authenticated;
grant execute on function public.final_add_extra(uuid) to authenticated;
grant execute on function public.final_finish(uuid, uuid, int, int, text) to authenticated;
grant execute on function public.final_forfeit(uuid, uuid, text) to authenticated;
grant execute on function public.final_reopen(uuid, text) to authenticated;
grant execute on function public.public_finals(text) to anon, authenticated;
grant execute on function public.live_launch_final(uuid, int, jsonb) to authenticated;
