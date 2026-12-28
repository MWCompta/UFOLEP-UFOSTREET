-- Limite d'envoi des e-mails de connexion et de création de compte.
-- Seules des empreintes salées (adresse e-mail, adresse IP) sont enregistrées.

create table public.auth_mail_attempts (
  email_hash text not null check (char_length(email_hash) between 1 and 128),
  ip_hash text not null check (char_length(ip_hash) between 1 and 128),
  created_at timestamptz not null default now()
);
create index auth_mail_attempts_email_idx on public.auth_mail_attempts (email_hash, created_at);
create index auth_mail_attempts_ip_idx on public.auth_mail_attempts (ip_hash, created_at);
create index auth_mail_attempts_created_idx on public.auth_mail_attempts (created_at);

alter table public.auth_mail_attempts enable row level security;

revoke all on public.auth_mail_attempts from public, anon, authenticated;
grant select, insert, delete on public.auth_mail_attempts to service_role;

-- Vérifie les limites sur une heure glissante (3 envois par adresse e-mail, 10 par
-- provenance) et, si aucune n'est atteinte, enregistre l'envoi. Renvoie false sans rien
-- enregistrer sinon. Purge les envois de plus d'un jour. Appelée par le serveur uniquement.
create function public.check_auth_mail_rate(p_email_hash text, p_ip_hash text) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_email_hash is null or char_length(p_email_hash) not between 1 and 128
     or p_ip_hash is null or char_length(p_ip_hash) not between 1 and 128 then
    raise exception 'INVALID_FORM' using errcode = 'P0001';
  end if;
  delete from public.auth_mail_attempts where created_at < now() - interval '1 day';
  -- Verrous par provenance puis par adresse (toujours dans cet ordre) : les deux comptes restent
  -- exacts sans sérialiser des demandes sans rapport.
  perform pg_advisory_xact_lock(hashtextextended('auth_mail_rate|ip|' || p_ip_hash, 0));
  perform pg_advisory_xact_lock(hashtextextended('auth_mail_rate|email|' || p_email_hash, 0));
  if (select count(*) from public.auth_mail_attempts a
      where a.email_hash = p_email_hash and a.created_at > now() - interval '1 hour') >= 3
    or (select count(*) from public.auth_mail_attempts a
      where a.ip_hash = p_ip_hash and a.created_at > now() - interval '1 hour') >= 10 then
    return false;
  end if;
  insert into public.auth_mail_attempts (email_hash, ip_hash) values (p_email_hash, p_ip_hash);
  return true;
end;
$$;
revoke all on function public.check_auth_mail_rate(text, text) from public, anon, authenticated, service_role;
grant execute on function public.check_auth_mail_rate(text, text) to service_role;
