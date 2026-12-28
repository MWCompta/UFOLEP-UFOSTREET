-- Module 10 : bucket privé « backups » pour les sauvegardes nocturnes de la base
-- (workflow GitHub « Sauvegarde », fichiers AAAA-MM-JJ.dump, 14 jours gardés).
-- Aucune politique : ni les visiteurs (anon) ni les comptes connectés (authenticated)
-- ne peuvent lister, lire ou écrire ; seuls la clé de service et le tableau de bord
-- Supabase y accèdent. Le schéma `storage` n'existe que sur Supabase.

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public)
    values ('backups', 'backups', false)
    on conflict (id) do update set public = false;
  end if;
end $$;
