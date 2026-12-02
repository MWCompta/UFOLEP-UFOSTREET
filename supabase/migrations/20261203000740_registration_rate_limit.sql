-- Limitation de débit des inscriptions en ligne : au plus 5 tentatives par
-- empreinte d'adresse IP et par tournoi sur 10 minutes. Seule l'empreinte
-- (SHA-256 salé, calculée côté serveur) est stockée, jamais l'adresse IP.
-- Table et fonction réservées au rôle de service (appelé par la server action).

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

-- Vérifie la limite et, si elle n'est pas atteinte, enregistre la tentative.
-- Renvoie false (sans rien enregistrer) à partir de 5 tentatives sur 10 minutes ;
-- la table ne grossit donc pas au-delà de 5 lignes par IP et par tournoi.
-- Tournoi inconnu ou en brouillon : REGISTRATION_CLOSED, rien n'est enregistré.
-- Purge les tentatives de plus d'un jour. Appelée par le serveur uniquement.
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
  if not exists (
    select 1 from public.tournaments t where t.slug = p_slug and t.status <> 'draft'
  ) then
    raise exception 'REGISTRATION_CLOSED' using errcode = 'P0001';
  end if;
  delete from public.registration_attempts where created_at < now() - interval '1 day';
  -- Appels concurrents d'une même IP sur un même tournoi : sérialisés.
  perform pg_advisory_xact_lock(hashtextextended(p_ip_hash || '|' || p_slug, 0));
  select count(*) into v_count from public.registration_attempts a
  where a.ip_hash = p_ip_hash and a.slug = p_slug
    and a.created_at > now() - interval '10 minutes';
  if v_count >= 5 then
    return false;
  end if;
  insert into public.registration_attempts (ip_hash, slug) values (p_ip_hash, p_slug);
  return true;
end;
$$;
revoke all on function public.check_registration_rate(text, text) from public, anon, authenticated, service_role;
grant execute on function public.check_registration_rate(text, text) to service_role;
