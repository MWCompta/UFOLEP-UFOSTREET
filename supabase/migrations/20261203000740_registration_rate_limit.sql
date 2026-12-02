-- Limitation de débit des inscriptions en ligne : au plus 5 tentatives par
-- empreinte d'adresse IP et par tournoi sur 10 minutes. Seule l'empreinte
-- (SHA-256 salé, calculée côté serveur) est stockée, jamais l'adresse IP.
-- Table réservée au rôle de service ; la fonction security definer est le seul
-- point d'entrée pour anon/authenticated.

create table public.registration_attempts (
  ip_hash text not null check (char_length(ip_hash) between 1 and 128),
  slug text not null check (char_length(slug) between 1 and 80),
  created_at timestamptz not null default now()
);
create index registration_attempts_lookup_idx
  on public.registration_attempts (ip_hash, slug, created_at);
create index registration_attempts_created_idx
  on public.registration_attempts (created_at);

alter table public.registration_attempts enable row level security;

revoke all on public.registration_attempts from public, anon, authenticated;
grant select, insert, delete on public.registration_attempts to service_role;

-- Enregistre une tentative et renvoie false au-delà de 5 tentatives sur 10 minutes
-- (la tentative courante comprise). Purge les tentatives de plus d'un jour.
create function public.check_registration_rate(p_ip_hash text, p_slug text) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  if p_ip_hash is null or char_length(p_ip_hash) not between 1 and 128
     or p_slug is null or char_length(p_slug) not between 1 and 80 then
    raise exception 'INVALID_FORM' using errcode = 'P0001';
  end if;
  delete from public.registration_attempts where created_at < now() - interval '1 day';
  insert into public.registration_attempts (ip_hash, slug) values (p_ip_hash, p_slug);
  select count(*) into v_count from public.registration_attempts a
  where a.ip_hash = p_ip_hash and a.slug = p_slug
    and a.created_at > now() - interval '10 minutes';
  return v_count <= 5;
end;
$$;
revoke all on function public.check_registration_rate(text, text) from public, anon, authenticated, service_role;
grant execute on function public.check_registration_rate(text, text) to anon, authenticated;
