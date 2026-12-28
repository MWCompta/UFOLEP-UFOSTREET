-- Début de la restauration (scripts/ops/restore.sh) : efface les données du schéma public et les
-- comptes (auth.users, avec leurs identités et sessions), puis désactive les déclencheurs le temps
-- de recharger la copie. Exécuté dans la même transaction que le rechargement.
do $$
begin
  execute (
    select 'truncate ' || string_agg(format('%I.%I', schemaname, tablename), ', ') || ' restart identity cascade'
    from pg_tables
    where schemaname = 'public'
  );
end $$;
delete from auth.users;
set session_replication_role = replica;
