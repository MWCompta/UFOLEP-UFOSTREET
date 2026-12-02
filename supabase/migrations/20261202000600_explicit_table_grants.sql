-- Droits explicites sur les tables.
-- Les projets Supabase récents n'accordent plus automatiquement les droits aux rôles
-- anon / authenticated / service_role sur les nouvelles tables. Sans ces grants,
-- l'API ne peut rien lire (42501) avant même l'évaluation de la RLS.
-- Principe : n'accorder que le nécessaire ; la RLS décide ensuite ligne par ligne.
-- Les écritures sensibles (role_assignments, audit_log, access_requests) restent
-- réservées aux fonctions security definer : aucun droit d'écriture direct.

-- Lecture publique (visiteurs sans compte) : la RLS ne laisse voir que l'actif / l'officiel.
grant select on
  public.programs,
  public.committees,
  public.activity_families,
  public.activities,
  public.platform_settings
to anon;

-- Lecture pour les utilisateurs connectés (filtrée par la RLS).
grant select on
  public.programs,
  public.committees,
  public.profiles,
  public.role_assignments,
  public.platform_settings,
  public.audit_log,
  public.access_requests,
  public.activity_families,
  public.activities
to authenticated;

-- Écritures directes autorisées (la RLS les restreint aux architectes / chargés du comité).
grant insert, update, delete on
  public.programs,
  public.committees,
  public.activity_families,
  public.activities
to authenticated;
grant update on public.platform_settings to authenticated;
-- profiles : seules les colonnes prénom / nom sont modifiables (déjà accordé, rappelé ici).
grant update (first_name, last_name) on public.profiles to authenticated;

-- Rôle de service (scripts d'amorçage, notifications serveur) : contourne la RLS,
-- mais a besoin des droits de table.
grant select, insert, update, delete on
  public.programs,
  public.committees,
  public.profiles,
  public.role_assignments,
  public.platform_settings,
  public.audit_log,
  public.access_requests,
  public.activity_families,
  public.activities
to service_role;
grant usage on sequence public.audit_log_id_seq to service_role;
