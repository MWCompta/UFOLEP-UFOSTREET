-- Module 9 : mémoire du didacticiel (spec
-- docs/superpowers/specs/2026-12-27-module-9-documents-didacticiel-aide-design.md). Une ligne par
-- compte et par parcours vu (terminé ou passé). Chaque personne connectée lit et ajoute ses seules
-- lignes ; ni modification ni suppression ; rien pour les visiteurs anonymes. Les rôles requis
-- (parcours réservés) sont contrôlés par l'action serveur. Aucun objet existant n'est modifié.

create table public.tutorial_views (
  user_id uuid not null references public.profiles on delete cascade,
  tour text not null check (tour in ('decouverte', 'administration', 'premier_tournoi')),
  seen_at timestamptz not null default now(),
  primary key (user_id, tour)
);

revoke all on public.tutorial_views from public, anon, authenticated, service_role;
grant select, insert on public.tutorial_views to authenticated;
grant select on public.tutorial_views to service_role;

alter table public.tutorial_views enable row level security;

create policy tutorial_views_select_own on public.tutorial_views
  for select to authenticated using (user_id = (select auth.uid()));
create policy tutorial_views_insert_own on public.tutorial_views
  for insert to authenticated with check (user_id = (select auth.uid()));
