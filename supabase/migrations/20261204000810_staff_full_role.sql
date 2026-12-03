-- Module 2 bis : rôle « Staff complet » (full) et lien staff réaffichable.
-- La migration 20261203000720 est déjà en production : rien n'y est modifié, tout
-- passe par ALTER / CREATE OR REPLACE (ou DROP + CREATE pour un changement de
-- signature, avec ses droits).
--
-- Rôle full : accueil + saisie des scores + table de marque. is_tournament_staff
-- le reconnaît quel que soit le rôle demandé ; _can_receive (accueil) en hérite.
--
-- Lien réaffichable : le serveur chiffre le jeton (AES-GCM 256, clé STAFF_TOKEN_KEY,
-- identifiant de l'accès en données associées ; src/lib/staff/token-crypto.ts) et
-- ne stocke que le chiffré « v1.<iv>.<chiffré> ». L'empreinte SHA-256 reste la clé
-- de recherche. La colonne n'est lisible que par staff_token_ciphertext (chargé du
-- tournoi, accès actif) ; elle est effacée à la révocation. La base ne voit jamais
-- la clé : sans elle, le chiffré est inutilisable.

alter table public.staff_tokens drop constraint staff_tokens_staff_role_check;
alter table public.staff_tokens add constraint staff_tokens_staff_role_check
  check (staff_role in ('scorer', 'scorekeeper', 'reception', 'full'));

alter table public.staff_tokens add column token_ciphertext text
  check (char_length(token_ciphertext) <= 420 and token_ciphertext ~ '^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22,}$');
alter table public.staff_tokens add column has_ciphertext boolean
  generated always as (token_ciphertext is not null) stored;

-- Lecture authenticated colonne par colonne : tout sauf token_ciphertext.
revoke select on public.staff_tokens from authenticated;
grant select (
  id, tournament_id, token_hash, label, staff_role, workshop_ids, expires_at,
  revoked_at, created_by, created_at, has_ciphertext
) on public.staff_tokens to authenticated;

-- ---------------------------------------------------------------------------
-- Rôle full
-- ---------------------------------------------------------------------------

-- Vrai si la session courante a ouvert un accès staff actif de ce tournoi, pour
-- l'un de ces rôles ; un staff complet (full) a tous les rôles.
create or replace function public.is_tournament_staff(p_tournament_id uuid, p_roles text[]) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.staff_grants g
    join public.staff_tokens k on k.id = g.token_id
    where g.user_id = auth.uid()
      and k.tournament_id = p_tournament_id
      and (k.staff_role = 'full' or k.staff_role = any (p_roles))
      and k.revoked_at is null
      and k.expires_at > now()
  );
$$;

-- ---------------------------------------------------------------------------
-- Création : rôle full, identifiant et chiffré facultatifs (appel à 6 paramètres
-- toujours accepté). Le chiffré exige l'identifiant (données associées).
-- ---------------------------------------------------------------------------

drop function public.create_staff_token(uuid, text, text, text, uuid[], timestamptz);

create function public.create_staff_token(
  p_tournament_id uuid,
  p_token_hash text,
  p_label text,
  p_role text,
  p_workshop_ids uuid[],
  p_expires_at timestamptz,
  p_token_id uuid default null,
  p_token_ciphertext text default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_t public.tournaments;
  v_label text := btrim(p_label);
  v_workshops uuid[] := coalesce(p_workshop_ids, '{}');
  v_expires timestamptz;
  v_max_expiry timestamptz;
  v_id uuid;
  v_constraint text;
begin
  if v_uid is null or not public.can_manage_tournament(p_tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v_t from public.tournaments t where t.id = p_tournament_id;
  if not found then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  if p_role is null or p_role not in ('scorer', 'scorekeeper', 'reception', 'full') then
    raise exception 'INVALID_ROLE' using errcode = 'P0001';
  end if;
  if v_label is null or char_length(v_label) not between 1 and 80 then
    raise exception 'INVALID_LABEL' using errcode = 'P0001';
  end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'INVALID_TOKEN_HASH' using errcode = 'P0001';
  end if;
  if p_token_ciphertext is not null and (
    p_token_id is null
    or char_length(p_token_ciphertext) > 420
    or p_token_ciphertext !~ '^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22,}$'
  ) then
    raise exception 'INVALID_TOKEN_CIPHERTEXT' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from unnest(v_workshops) as w(id)
    where w.id is null or not exists (
      select 1 from public.workshops ws where ws.id = w.id and ws.tournament_id = p_tournament_id
    )
  ) then
    raise exception 'INVALID_WORKSHOP' using errcode = 'P0001';
  end if;
  -- Sans doublon, dans l'ordre donné.
  v_workshops := array(
    select w.id from unnest(v_workshops) with ordinality as w(id, ord)
    group by w.id order by min(w.ord)
  );

  -- Par défaut : fin du dernier jour (23:59:59, Europe/Paris). Au plus tard :
  -- fin du lendemain du dernier jour.
  v_expires := coalesce(p_expires_at, (v_t.ends_on + time '23:59:59') at time zone 'Europe/Paris');
  v_max_expiry := ((v_t.ends_on + 1) + time '23:59:59') at time zone 'Europe/Paris';
  if v_expires <= now() or v_expires > v_max_expiry then
    raise exception 'INVALID_EXPIRY' using errcode = 'P0001';
  end if;

  begin
    insert into public.staff_tokens (
      id, tournament_id, token_hash, label, staff_role, workshop_ids, expires_at, created_by,
      token_ciphertext
    ) values (
      coalesce(p_token_id, gen_random_uuid()), p_tournament_id, p_token_hash, v_label, p_role,
      v_workshops, v_expires, v_uid, p_token_ciphertext
    ) returning id into v_id;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'staff_tokens_pkey' then
      raise exception 'INVALID_TOKEN_ID' using errcode = 'P0001';
    end if;
    raise exception 'INVALID_TOKEN_HASH' using errcode = 'P0001';
  end;

  -- Journal : jamais l'empreinte ni le chiffré.
  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    v_uid,
    'staff_token.created',
    'staff_token',
    v_id::text,
    jsonb_build_object(
      'tournament_id', p_tournament_id,
      'label', v_label,
      'staff_role', p_role,
      'workshop_ids', to_jsonb(v_workshops),
      'expires_at', v_expires
    )
  );
  return v_id;
end;
$$;

-- Révocation : le chiffré, devenu inutile, est effacé.
create or replace function public.revoke_staff_token(p_token_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_tok public.staff_tokens;
begin
  -- Jeton inconnu et absence de droits renvoient le même code.
  select * into v_tok from public.staff_tokens k where k.id = p_token_id;
  if v_uid is null or not found or not public.can_manage_tournament(v_tok.tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  update public.staff_tokens set revoked_at = now(), token_ciphertext = null
  where id = p_token_id and revoked_at is null;
  if not found then
    return; -- déjà révoqué
  end if;

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    v_uid,
    'staff_token.revoked',
    'staff_token',
    p_token_id::text,
    jsonb_build_object(
      'tournament_id', v_tok.tournament_id,
      'label', v_tok.label,
      'staff_role', v_tok.staff_role
    )
  );
end;
$$;

-- Chiffré du lien d'un accès actif (non révoqué, non expiré), pour réaffichage par
-- le chargé du tournoi ; null sinon. Jeton inconnu et absence de droits : même code.
-- Chaque relecture est journalisée (sans le chiffré).
create function public.staff_token_ciphertext(p_token_id uuid) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_tok public.staff_tokens;
begin
  select * into v_tok from public.staff_tokens k where k.id = p_token_id;
  if v_uid is null or not found or not public.can_manage_tournament(v_tok.tournament_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_tok.revoked_at is null and v_tok.expires_at <= now() and v_tok.token_ciphertext is not null then
    -- Accès expiré : le chiffré, devenu inutile, est effacé.
    update public.staff_tokens set token_ciphertext = null where id = p_token_id;
    return null;
  end if;
  if v_tok.revoked_at is not null or v_tok.expires_at <= now() or v_tok.token_ciphertext is null then
    return null;
  end if;

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    v_uid,
    'staff_token.revealed',
    'staff_token',
    p_token_id::text,
    jsonb_build_object('tournament_id', v_tok.tournament_id, 'label', v_tok.label)
  );
  return v_tok.token_ciphertext;
end;
$$;

-- ---------------------------------------------------------------------------
-- Droits d'exécution
-- ---------------------------------------------------------------------------

revoke all on function public.create_staff_token(uuid, text, text, text, uuid[], timestamptz, uuid, text)
  from public, anon, authenticated, service_role;
revoke all on function public.staff_token_ciphertext(uuid) from public, anon, authenticated, service_role;

grant execute on function public.create_staff_token(uuid, text, text, text, uuid[], timestamptz, uuid, text)
  to authenticated;
grant execute on function public.staff_token_ciphertext(uuid) to authenticated;
