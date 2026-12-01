-- Catalogue d'activités : familles (lecture publique, écriture architecte)
-- et activités (officielles : committee_id null ; personnalisées : par comité).

create table public.activity_families (
  id text primary key,
  label text not null,
  sort_order int not null,
  in_rotation boolean not null
);

create table public.activities (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.programs,
  family_id text not null references public.activity_families,
  committee_id uuid references public.committees, -- null = catalogue officiel
  name text not null,
  description text,
  default_rule jsonb not null,
  default_duration_minutes int not null default 10,
  is_archived boolean not null default false,
  created_by uuid default auth.uid() references public.profiles on delete set null,
  created_at timestamptz default now(),
  constraint activities_duration_check check (default_duration_minutes >= 1),
  constraint activities_rule_type_check check (
    default_rule->>'type' in ('versus', 'cooperation', 'winners', 'ranking', 'contract')
  ),
  constraint activities_name_unique unique nulls not distinct (program_id, committee_id, name)
);

create index activities_committee_idx on public.activities (committee_id);
create index activities_family_idx on public.activities (family_id);

-- Privilèges de table
revoke truncate, references, trigger on
  public.activity_families, public.activities
  from anon, authenticated;
revoke insert, update, delete on public.activity_families, public.activities from anon;

-- RLS
alter table public.activity_families enable row level security;
alter table public.activities enable row level security;

create policy activity_families_select on public.activity_families
  for select to anon, authenticated
  using (true);
create policy activity_families_insert on public.activity_families
  for insert to authenticated
  with check ((select public.is_architect()));
create policy activity_families_update on public.activity_families
  for update to authenticated
  using ((select public.is_architect()))
  with check ((select public.is_architect()));
create policy activity_families_delete on public.activity_families
  for delete to authenticated
  using ((select public.is_architect()));

-- Lecture : officielles non archivées pour tous ; activités d'un comité pour
-- ses chargés de tournoi / responsables ; tout pour l'architecte.
create policy activities_select on public.activities
  for select to anon, authenticated
  using (
    (committee_id is null and not is_archived)
    or (select public.is_architect())
    or (
      committee_id is not null
      and (select public.has_committee_role(
        committee_id,
        array['tournament_manager', 'committee_manager']::public.app_role[]
      ))
    )
  );

-- Écriture : architecte (tout) ; chargé de tournoi pour son comité uniquement.
create policy activities_insert on public.activities
  for insert to authenticated
  with check (
    (select public.is_architect())
    or (
      committee_id is not null
      and created_by = (select auth.uid())
      and (select public.has_committee_role(
        committee_id, array['tournament_manager']::public.app_role[]
      ))
    )
  );
create policy activities_update on public.activities
  for update to authenticated
  using (
    (select public.is_architect())
    or (
      committee_id is not null
      and (select public.has_committee_role(
        committee_id, array['tournament_manager']::public.app_role[]
      ))
    )
  )
  with check (
    (select public.is_architect())
    or (
      committee_id is not null
      and (select public.has_committee_role(
        committee_id, array['tournament_manager']::public.app_role[]
      ))
    )
  );
create policy activities_delete on public.activities
  for delete to authenticated
  using ((select public.is_architect()));

-- L'auteur d'une activité ne change pas, sauf par l'architecte (ou un traitement
-- interne sans utilisateur, par ex. la suppression d'un profil : set null).
create function public.activities_protect_created_by()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.created_by is distinct from old.created_by
     and (select auth.uid()) is not null
     and not (select public.is_architect()) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke execute on function public.activities_protect_created_by() from public, anon, authenticated;

create trigger activities_protect_created_by
  before update on public.activities
  for each row execute function public.activities_protect_created_by();
