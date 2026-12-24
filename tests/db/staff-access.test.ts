import { beforeAll, describe, expect, it } from "vitest";
import { generateStaffToken, hashStaffToken } from "@/domain/staff/token";
import { decryptStaffToken, encryptStaffToken } from "@/lib/staff/token-crypto";
import {
  asUser,
  beginAsUser,
  createUser,
  db,
  expectDenied,
  expectRaise,
  type Query,
} from "./harness";

type Fixtures = {
  architect: string;
  manager54: string;
  manager57: string;
  c54: string;
  c57: string;
  programId: string;
  seasonId: string;
  activityId: string;
};

let f: Fixtures;

type Seeded = { id: string; categoryId: string };

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<T>(sql, params))[0];
}

/** Tournoi (2027-04-10, un jour) avec une catégorie. */
async function seedTournament(
  opts: { status?: string; committee?: string; registration?: Record<string, unknown> } = {},
): Promise<Seeded> {
  const settings = {
    registration: {
      online: true,
      closesAt: null,
      maxTeams: null,
      waitlist: true,
      minPlayers: 3,
      maxPlayers: 8,
      requireImageConsent: false,
      requireAffiliation: false,
      requireReferentPhone: false,
      ...opts.registration,
    },
    defaultDurationMinutes: 10,
    ruptures: 2,
    storyChallenge: true,
    coachCards: true,
    forfeitPoints: 0,
    tieBreakers: ["points"],
  };
  const t = await one<{ id: string }>(
    `insert into tournaments (committee_id, program_id, season_id, slug, name, event_type,
       starts_on, ends_on, settings, finals, status)
     values ($1, $2, $3, $4, 'Tournoi staff', 'rdv', '2027-04-10', '2027-04-10', $5, '{"mode":"final"}', $6)
     returning id`,
    [
      opts.committee ?? f.c54,
      f.programId,
      f.seasonId,
      `s-${crypto.randomUUID().slice(0, 12)}`,
      JSON.stringify(settings),
      opts.status === "archived" ? "finished" : (opts.status ?? "registration_open"),
    ],
  );
  const c = await one<{ id: string }>(
    "insert into tournament_categories (tournament_id, label) values ($1, '11-14 ans') returning id",
    [t.id],
  );
  // Archivé (module 6c) : plus rien ne s'y ajoute, on archive après la mise en place.
  if (opts.status === "archived") await db.query("update tournaments set status = 'archived' where id = $1", [t.id]);
  return { id: t.id, categoryId: c.id };
}

async function seedWorkshop(tournamentId: string): Promise<string> {
  return (
    await one<{ id: string }>(
      `insert into workshops (tournament_id, activity_id, label, rule, duration_minutes)
       values ($1, $2, 'Foot à 5', '{"type":"versus"}', 10) returning id`,
      [tournamentId, f.activityId],
    )
  ).id;
}

/** Équipe insérée directement (superuser). */
async function seedTeam(t: Seeded, status = "pending"): Promise<string> {
  const number = ["confirmed", "present", "forfeit"].includes(status)
    ? (await one<{ n: number }>("select coalesce(max(number), 0) + 1 n from teams where tournament_id = $1", [t.id])).n
    : null;
  const team = await one<{ id: string }>(
    `insert into teams (tournament_id, category_id, number, name, referent_name, referent_email,
       referent_phone, status, registered_via)
     values ($1, $2, $3, $4, 'Sam Durand', 'sam@example.org', '06 12 34 56 78', $5, 'online') returning id`,
    [t.id, t.categoryId, number, `Équipe ${crypto.randomUUID().slice(0, 8)}`, status],
  );
  await db.query(
    `insert into players (team_id, last_name, first_name, birth_date, street, postal_code, city,
       parental_consent, image_consent)
     values ($1, 'Martin', 'Lina', '2014-05-12', 'rue des Lilas', '54000', 'Nancy', true, true)`,
    [team.id],
  );
  return team.id;
}

function player(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    last_name: "Martin",
    first_name: "Lina",
    birth_date: "2014-05-12",
    gender: "F",
    street: "rue des Lilas",
    postal_code: "54000",
    city: "Nancy",
    parental_consent: true,
    image_consent: true,
    ...over,
  };
}

function team(t: Seeded, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    category_id: t.categoryId,
    name: `Sur place ${crypto.randomUUID().slice(0, 8)}`,
    referent_name: "Sam Durand",
    referent_email: "sam@example.org",
    consent_attestation: true,
    ...over,
  };
}

/** Appel sous un utilisateur, validé (commit). */
async function callCommitted<T>(userId: string, sql: string, params: unknown[] = []): Promise<T[]> {
  const tx = await beginAsUser(userId);
  try {
    const rows = await tx.q<T>(sql, params);
    await tx.commit();
    return rows;
  } finally {
    await tx.rollback();
  }
}

const CREATE = "select public.create_staff_token($1, $2, $3, $4, $5, $6) id";

async function createToken(
  t: Seeded,
  opts: { role?: string; token?: string; workshops?: string[]; expiresAt?: string | null; by?: string } = {},
): Promise<{ id: string; token: string }> {
  const token = opts.token ?? generateStaffToken();
  const rows = await callCommitted<{ id: string }>(opts.by ?? f.manager54, CREATE, [
    t.id,
    await hashStaffToken(token),
    "Accueil",
    opts.role ?? "reception",
    opts.workshops ?? [],
    opts.expiresAt === undefined ? null : opts.expiresAt,
  ]);
  return { id: rows[0].id, token };
}

type Context = { tournament_id: string; tournament_name: string; staff_role: string; workshop_ids: string[] };

const REDEEM = "select public.redeem_staff_token($1, $2) r";

/** Nouvel utilisateur anonyme ayant échangé le jeton (validé). */
async function staffFor(token: string, name = "Samir"): Promise<string> {
  const u = await createUser({ anonymous: true });
  await callCommitted(u, REDEEM, [token, name]);
  return u;
}

const ADD_ONSITE = "select public.add_onsite_team($1, $2, $3, $4) r";

function addOnsite(q: Query, t: Seeded, over: Record<string, unknown> = {}, key = crypto.randomUUID()) {
  return q<{ r: { team_id: string; status: string; reference: string } }>(ADD_ONSITE, [
    t.id,
    key,
    JSON.stringify(team(t, over)),
    JSON.stringify([player(), player({ first_name: "Noé" }), player({ first_name: "Ali" })]),
  ]);
}

beforeAll(async () => {
  const c54 = (await one<{ id: string }>("select id from committees where code = '54'")).id;
  const c57 = (await one<{ id: string }>("select id from committees where code = '57'")).id;
  const programId = (await one<{ id: string }>("select id from programs where slug = 'ufostreet'")).id;
  const seasonId = (await one<{ id: string }>("select id from seasons where is_current")).id;
  const activityId = (await one<{ id: string }>("select id from activities where program_id = $1 limit 1", [programId])).id;
  const architect = await createUser();
  const manager54 = await createUser();
  const manager57 = await createUser();
  await db.query("insert into role_assignments (user_id, role) values ($1, 'architect')", [architect]);
  await db.query(
    `insert into role_assignments (user_id, role, committee_id)
     values ($1, 'tournament_manager', $2), ($3, 'tournament_manager', $4)`,
    [manager54, c54, manager57, c57],
  );
  f = { architect, manager54, manager57, c54, c57, programId, seasonId, activityId };
});

describe("jeton staff : création et échange", () => {
  it("le chargé crée un jeton accueil ; un utilisateur anonyme l'échange avec « Samir »", async () => {
    const t = await seedTournament();
    // Rejouable sans réinitialiser la base : l'empreinte est unique.
    await db.query("delete from staff_tokens where token_hash = $1", [await hashStaffToken("jeton-test")]);
    const { id } = await createToken(t, { token: "jeton-test" });

    const stored = await one<{ token_hash: string; staff_role: string; created_by: string; expires_at: Date }>(
      "select token_hash, staff_role, created_by, expires_at from staff_tokens where id = $1",
      [id],
    );
    // Empreinte identique à hashStaffToken (SHA-256 hex de l'UTF-8).
    expect(stored.token_hash).toBe("8065a01df0516ccc1bc6820cb370beed7fd79437e8925b1b794a1ea473fe57d7");
    expect(stored.staff_role).toBe("reception");
    expect(stored.created_by).toBe(f.manager54);
    // Expiration par défaut : fin du dernier jour, 23:59:59 Europe/Paris (heure d'été : UTC+2).
    expect(stored.expires_at.toISOString()).toBe("2027-04-10T21:59:59.000Z");

    const audit = await db.query<{ actor_id: string; details: Record<string, unknown> }>(
      "select actor_id, details from audit_log where action = 'staff_token.created' and entity_id = $1",
      [id],
    );
    expect(audit).toHaveLength(1);
    expect(audit[0].actor_id).toBe(f.manager54);
    expect(audit[0].details).toMatchObject({ tournament_id: t.id, staff_role: "reception", label: "Accueil" });
    expect(JSON.stringify(audit[0].details)).not.toContain(stored.token_hash);

    const u = await createUser({ anonymous: true });
    const tx = await beginAsUser(u);
    try {
      const ctx = (await tx.q<{ r: Context }>(REDEEM, ["jeton-test", "  Samir "]))[0].r;
      expect(ctx).toEqual({
        tournament_id: t.id,
        tournament_name: "Tournoi staff",
        staff_role: "reception",
        workshop_ids: [],
      });
      const s = await tx.q<{ ok: boolean }>("select public.is_tournament_staff($1, '{reception}') ok", [t.id]);
      expect(s[0].ok).toBe(true);
      const other = await tx.q<{ ok: boolean }>("select public.is_tournament_staff($1, '{scorer}') ok", [t.id]);
      expect(other[0].ok).toBe(false);
      const c = await tx.q<{ c: Array<Record<string, unknown>> }>("select public.staff_context() c");
      expect(c[0].c).toEqual([
        expect.objectContaining({
          tournament_id: t.id,
          tournament_name: "Tournoi staff",
          staff_role: "reception",
          workshop_ids: [],
          display_name: "Samir",
        }),
      ]);
      const grants = await tx.q<{ display_name: string; user_id: string }>(
        "select display_name, user_id from staff_grants",
      );
      expect(grants).toEqual([{ display_name: "Samir", user_id: u }]);
      // Le staff ne lit jamais les jetons (ni leur empreinte).
      expect(await tx.q("select id from staff_tokens")).toEqual([]);
      // Un second échange met à jour le prénom sans dupliquer l'accès.
      await tx.q(REDEEM, ["jeton-test", "Sami"]);
      expect(await tx.q("select display_name from staff_grants")).toEqual([{ display_name: "Sami" }]);
      // Même prénom : rien de nouveau au journal.
      await tx.q(REDEEM, ["jeton-test", "Sami"]);
      await tx.commit();
    } finally {
      await tx.rollback();
    }

    const redeemed = await db.query<{ actor_id: string; details: Record<string, unknown> }>(
      "select actor_id, details from audit_log where action = 'staff_token.redeemed' and entity_id = $1 order by id",
      [id],
    );
    // Accès créé, puis prénom modifié ; le troisième échange (identique) n'est pas journalisé.
    expect(redeemed).toEqual([
      { actor_id: u, details: { tournament_id: t.id, display_name: "Samir" } },
      { actor_id: u, details: { tournament_id: t.id, display_name: "Sami" } },
    ]);
    expect(JSON.stringify(redeemed)).not.toContain("jeton-test");
  });

  it("empreinte SQL identique à hashStaffToken, y compris hors ASCII (UTF-8)", async () => {
    const t = await seedTournament();
    await db.query("delete from staff_tokens where token_hash = $1", [await hashStaffToken("jéton-ü-✓")]);
    await createToken(t, { token: "jéton-ü-✓" });
    const u = await createUser({ anonymous: true });
    const r = await asUser(u, (q) => q<{ r: Context }>(REDEEM, ["jéton-ü-✓", "Samir"]));
    expect(r[0].r.tournament_id).toBe(t.id);
  });

  it("utilisateur non anonyme → ANONYMOUS_SESSION_REQUIRED ; anon sans session → refus", async () => {
    const t = await seedTournament();
    const { token } = await createToken(t);
    const u = await createUser();
    await expectRaise(asUser(u, (q) => q(REDEEM, [token, "Samir"])), "ANONYMOUS_SESSION_REQUIRED");
    await expectRaise(asUser(f.manager54, (q) => q(REDEEM, [token, "Samir"])), "ANONYMOUS_SESSION_REQUIRED");
    await expectDenied(asUser(null, (q) => q(REDEEM, [token, "Samir"])));
  });

  it("prénom vide ou trop long → INVALID_DISPLAY_NAME", async () => {
    const t = await seedTournament();
    const { token } = await createToken(t);
    const u = await createUser({ anonymous: true });
    for (const name of ["", "   ", "x".repeat(41), null]) {
      await expectRaise(asUser(u, (q) => q(REDEEM, [token, name])), "INVALID_DISPLAY_NAME");
    }
  });

  it("jeton inconnu, révoqué ou expiré → INVALID_TOKEN (même code)", async () => {
    const t = await seedTournament();
    const u = await createUser({ anonymous: true });
    await expectRaise(asUser(u, (q) => q(REDEEM, [generateStaffToken(), "Samir"])), "INVALID_TOKEN");
    await expectRaise(asUser(u, (q) => q(REDEEM, [null, "Samir"])), "INVALID_TOKEN");
    await expectRaise(asUser(u, (q) => q(REDEEM, ["x".repeat(1000), "Samir"])), "INVALID_TOKEN");

    const revoked = await createToken(t);
    await callCommitted(f.manager54, "select public.revoke_staff_token($1)", [revoked.id]);
    await expectRaise(asUser(u, (q) => q(REDEEM, [revoked.token, "Samir"])), "INVALID_TOKEN");

    const expired = await createToken(t);
    const staff = await staffFor(expired.token);
    await db.query("update staff_tokens set expires_at = now() - interval '1 minute' where id = $1", [expired.id]);
    await expectRaise(asUser(u, (q) => q(REDEEM, [expired.token, "Samir"])), "INVALID_TOKEN");
    // L'accès déjà ouvert expire aussi.
    const s = await asUser(staff, (q) =>
      q<{ ok: boolean; c: unknown }>("select public.is_tournament_staff($1, '{reception}') ok, public.staff_context() c", [t.id]),
    );
    expect(s[0]).toEqual({ ok: false, c: null });
  });
});

describe("jeton staff : création (validation et droits)", () => {
  it("chargé 57 : create_staff_token sur le tournoi 54 → FORBIDDEN ; revoke idem", async () => {
    const t = await seedTournament();
    const hash = await hashStaffToken(generateStaffToken());
    await expectRaise(
      asUser(f.manager57, (q) => q(CREATE, [t.id, hash, "Accueil", "reception", [], null])),
      "FORBIDDEN",
    );
    const anonymous = await createUser({ anonymous: true });
    await expectRaise(
      asUser(anonymous, (q) => q(CREATE, [t.id, hash, "Accueil", "reception", [], null])),
      "FORBIDDEN",
    );
    await expectRaise(
      asUser(f.manager54, (q) => q(CREATE, [crypto.randomUUID(), hash, "Accueil", "reception", [], null])),
      "FORBIDDEN",
    );
    const { id } = await createToken(t);
    await expectRaise(asUser(f.manager57, (q) => q("select public.revoke_staff_token($1)", [id])), "FORBIDDEN");
    await expectRaise(
      asUser(f.manager54, (q) => q("select public.revoke_staff_token($1)", [crypto.randomUUID()])),
      "FORBIDDEN",
    );
    // L'architecte peut créer.
    await asUser(f.architect, (q) => q(CREATE, [t.id, hash, "Accueil", "reception", [], null]));
  });

  it("expiration passée ou au-delà de la fin du tournoi + 1 jour → INVALID_EXPIRY", async () => {
    const t = await seedTournament();
    const call = (expires: string) =>
      asUser(f.manager54, async (q) =>
        q(CREATE, [t.id, await hashStaffToken(generateStaffToken()), "Accueil", "reception", [], expires]),
      );
    await expectRaise(call(new Date(Date.now() - 60_000).toISOString()), "INVALID_EXPIRY");
    // Borne : 2027-04-11 23:59:59 Europe/Paris = 21:59:59Z.
    await expectRaise(call("2027-04-11T22:00:00Z"), "INVALID_EXPIRY");
    await call("2027-04-11T21:59:59Z");
    await call(new Date(Date.now() + 3_600_000).toISOString());

    const ended = await seedTournament();
    await db.query("update tournaments set starts_on = '2020-01-01', ends_on = '2020-01-01' where id = $1", [ended.id]);
    await expectRaise(
      asUser(f.manager54, async (q) =>
        q(CREATE, [ended.id, await hashStaffToken(generateStaffToken()), "Accueil", "reception", [], null]),
      ),
      "INVALID_EXPIRY",
    );
  });

  it("ateliers d'un autre tournoi → INVALID_WORKSHOP ; ateliers du tournoi stockés", async () => {
    const t = await seedTournament();
    const other = await seedTournament();
    const w1 = await seedWorkshop(t.id);
    const wOther = await seedWorkshop(other.id);
    const call = (ids: (string | null)[]) =>
      asUser(f.manager54, async (q) =>
        q<{ id: string }>(CREATE, [t.id, await hashStaffToken(generateStaffToken()), "Foot", "scorer", ids, null]),
      );
    await expectRaise(call([w1, wOther]), "INVALID_WORKSHOP");
    await expectRaise(call([crypto.randomUUID()]), "INVALID_WORKSHOP");
    await expectRaise(call([null]), "INVALID_WORKSHOP");
    const { id } = await createToken(t, { role: "scorer", workshops: [w1] });
    const row = await one<{ workshop_ids: string[] }>("select workshop_ids from staff_tokens where id = $1", [id]);
    expect(row.workshop_ids).toEqual([w1]);
  });

  it("rôle, libellé ou empreinte invalides", async () => {
    const t = await seedTournament();
    const call = (hash: string | null, label: string | null, role: string | null) =>
      asUser(f.manager54, (q) => q(CREATE, [t.id, hash, label, role, [], null]));
    const hash = await hashStaffToken(generateStaffToken());
    await expectRaise(call(hash, "Accueil", "boss"), "INVALID_ROLE");
    await expectRaise(call(hash, "Accueil", null), "INVALID_ROLE");
    await expectRaise(call(hash, " ", "reception"), "INVALID_LABEL");
    await expectRaise(call(hash, "x".repeat(81), "reception"), "INVALID_LABEL");
    await expectRaise(call("abc", "Accueil", "reception"), "INVALID_TOKEN_HASH");
    await expectRaise(call(hash.toUpperCase(), "Accueil", "reception"), "INVALID_TOKEN_HASH");
    await expectRaise(call(null, "Accueil", "reception"), "INVALID_TOKEN_HASH");
  });

  it("aucun insert / update / delete direct sur staff_tokens et staff_grants", async () => {
    const t = await seedTournament();
    const { id, token } = await createToken(t);
    const staff = await staffFor(token);
    await expectDenied(
      asUser(f.manager54, (q) =>
        q(
          `insert into staff_tokens (tournament_id, token_hash, label, staff_role, expires_at)
           values ($1, repeat('a', 64), 'x', 'reception', now() + interval '1 hour')`,
          [t.id],
        ),
      ),
    );
    await expectDenied(asUser(f.manager54, (q) => q("update staff_tokens set revoked_at = null where id = $1", [id])));
    await expectDenied(asUser(f.manager54, (q) => q("delete from staff_tokens where id = $1", [id])));
    await expectDenied(asUser(staff, (q) => q("update staff_grants set display_name = 'X'")));
    await expectDenied(
      asUser(staff, (q) =>
        q("insert into staff_grants (token_id, user_id, display_name) values ($1, $2, 'X')", [id, staff]),
      ),
    );
  });
});

describe("visibilité des accès", () => {
  it("le chargé voit jetons et prénoms de son tournoi ; chargé 57 et autre staff : rien", async () => {
    const t = await seedTournament();
    const { id, token } = await createToken(t);
    const samir = await staffFor(token, "Samir");
    await staffFor(token, "Léa");

    const managerView = await asUser(f.manager54, (q) =>
      q<{ display_name: string }>("select display_name from staff_grants where token_id = $1 order by 1", [id]),
    );
    expect(managerView).toEqual([{ display_name: "Léa" }, { display_name: "Samir" }]);
    expect(
      await asUser(f.manager54, (q) => q("select id from staff_tokens where id = $1", [id])),
    ).toEqual([{ id }]);

    expect(await asUser(f.manager57, (q) => q("select * from staff_grants where token_id = $1", [id]))).toEqual([]);
    expect(await asUser(f.manager57, (q) => q("select id from staff_tokens where id = $1", [id]))).toEqual([]);
    const samirView = await asUser(samir, (q) =>
      q<{ user_id: string }>("select user_id from staff_grants where token_id = $1", [id]),
    );
    expect(samirView).toEqual([{ user_id: samir }]);
  });
});

describe("accueil : staff reception", () => {
  it("ne lit ni joueur·ses ni contact référent ; liste sans donnée personnelle", async () => {
    const t = await seedTournament();
    const teamId = await seedTeam(t, "confirmed");
    const { token } = await createToken(t);
    const staff = await staffFor(token);

    const rows = await asUser(staff, async (q) => ({
      players: await q("select * from players"),
      referent: await q("select referent_email from teams"),
      teams: await q("select * from teams"),
    }));
    expect(rows).toEqual({ players: [], referent: [], teams: [] });
    // Contrôle : les données existent bien.
    expect((await one<{ n: number }>("select count(*)::int n from players where team_id = $1", [teamId])).n).toBe(1);

    const list = await asUser(staff, (q) => q<Record<string, unknown>>("select * from public.staff_team_list($1)", [t.id]));
    expect(list).toHaveLength(1);
    expect(Object.keys(list[0]).sort()).toEqual(["category_label", "id", "name", "number", "player_count", "status"]);
    expect(list[0]).toMatchObject({ id: teamId, number: 1, category_label: "11-14 ans", status: "confirmed", player_count: 1 });
    const text = JSON.stringify(list);
    for (const personal of ["Martin", "Lina", "sam@example.org", "06 12", "Sam Durand", "Lilas"]) {
      expect(text).not.toContain(personal);
    }
    // Le chargé y a aussi accès ; un autre chargé, non.
    expect(await asUser(f.manager54, (q) => q("select * from public.staff_team_list($1)", [t.id]))).toHaveLength(1);
    await expectRaise(asUser(f.manager57, (q) => q("select * from public.staff_team_list($1)", [t.id])), "FORBIDDEN");
  });

  it("add_onsite_team → present, numéro attribué, inscrit sur place ; journal avec acteur", async () => {
    const t = await seedTournament({ status: "in_progress" });
    await seedTeam(t, "confirmed");
    const { token } = await createToken(t);
    const staff = await staffFor(token);
    const key = crypto.randomUUID();
    const tx = await beginAsUser(staff);
    let teamId: string;
    try {
      const r = (await addOnsite(tx.q, t, { name: "Les Lynx" }, key))[0].r;
      expect(r.status).toBe("present");
      teamId = r.team_id;
      // Rejeu : même résultat.
      expect((await addOnsite(tx.q, t, { name: "Autre" }, key))[0].r.team_id).toBe(teamId);
      await tx.commit();
    } finally {
      await tx.rollback();
    }
    const row = await one<{ status: string; number: number; registered_via: string; attested: boolean }>(
      "select status, number, registered_via, consent_attested_at is not null attested from teams where id = $1",
      [teamId],
    );
    expect(row).toEqual({ status: "present", number: 2, registered_via: "onsite", attested: true });
    expect((await one<{ n: number }>("select count(*)::int n from players where team_id = $1", [teamId])).n).toBe(3);
    const audit = await one<{ actor_id: string; details: Record<string, unknown> }>(
      "select actor_id, details from audit_log where action = 'team.registered' and entity_id = $1",
      [teamId],
    );
    expect(audit.actor_id).toBe(staff);
    expect(audit.details).toMatchObject({ via: "onsite", status: "present", number: 2, staff_name: "Samir" });
  });

  it("add_onsite_team : mêmes validations que l'inscription en ligne, hors fenêtre et hors plafond", async () => {
    const t = await seedTournament({ status: "registration_closed", registration: { online: false } });
    const { token } = await createToken(t);
    const staff = await staffFor(token);
    await asUser(staff, (q) => addOnsite(q, t));
    await expectRaise(
      asUser(staff, (q) =>
        q(ADD_ONSITE, [t.id, crypto.randomUUID(), JSON.stringify(team(t)), JSON.stringify([player({ parental_consent: false }), player(), player()])]),
      ),
      "PARENTAL_CONSENT_REQUIRED",
    );
    await expectRaise(
      asUser(staff, (q) => q(ADD_ONSITE, [t.id, crypto.randomUUID(), JSON.stringify(team(t)), JSON.stringify([player()])])),
      "PLAYER_COUNT",
    );
    await expectRaise(asUser(staff, (q) => addOnsite(q, t, { referent_email: "pas-un-mail" })), "INVALID_TEAM");
    // Attestation globale d'autorisation parentale : cochée sur place par le staff.
    for (const consent_attestation of [false, "true", undefined]) {
      await expectRaise(asUser(staff, (q) => addOnsite(q, t, { consent_attestation })), "CONSENT_ATTESTATION_REQUIRED");
    }

    // Plafond maxTeams atteint (en ligne : complet) : l'inscription sur place reste possible.
    const full = await seedTournament({ status: "in_progress", registration: { maxTeams: 1, waitlist: false } });
    await seedTeam(full, "present");
    const onsite = await asUser(f.manager54, (q) => addOnsite(q, full));
    expect(onsite[0].r.status).toBe("present");

    for (const status of ["draft", "finished", "archived"]) {
      const closed = await seedTournament({ status });
      await expectRaise(asUser(f.manager54, (q) => addOnsite(q, closed)), "REGISTRATION_CLOSED");
    }
  });

  it("le chargé peut aussi inscrire sur place (journal sans prénom) ; chargé 57 → FORBIDDEN", async () => {
    const t = await seedTournament();
    const r = await callCommitted<{ r: { team_id: string; status: string } }>(f.manager54, ADD_ONSITE, [
      t.id,
      crypto.randomUUID(),
      JSON.stringify(team(t)),
      JSON.stringify([player(), player({ first_name: "Noé" }), player({ first_name: "Ali" })]),
    ]);
    expect(r[0].r.status).toBe("present");
    const audit = await one<{ actor_id: string; details: Record<string, unknown> }>(
      "select actor_id, details from audit_log where action = 'team.registered' and entity_id = $1",
      [r[0].r.team_id],
    );
    expect(audit.actor_id).toBe(f.manager54);
    expect(audit.details).not.toHaveProperty("staff_name");
    await expectRaise(asUser(f.manager57, (q) => addOnsite(q, t)), "FORBIDDEN");
    await expectDenied(asUser(null, (q) => addOnsite(q, t)));
  });

  it("check_in_team et mark_forfeit : transitions et journal avec le prénom", async () => {
    const t = await seedTournament({ status: "in_progress" });
    const pending = await seedTeam(t, "pending");
    const confirmed = await seedTeam(t, "confirmed");
    const rejected = await seedTeam(t, "rejected");
    const waitlisted = await seedTeam(t, "waitlisted");
    const { token } = await createToken(t);
    const staff = await staffFor(token, "Samir");

    await callCommitted(staff, "select public.check_in_team($1)", [pending]);
    await callCommitted(staff, "select public.check_in_team($1)", [confirmed]);
    // Déjà présente : sans effet.
    await callCommitted(staff, "select public.check_in_team($1)", [confirmed]);
    const st = await db.query<{ id: string; status: string; number: number | null }>(
      "select id, status, number from teams where id = any($1)",
      [[pending, confirmed]],
    );
    expect(st.find((r) => r.id === pending)).toMatchObject({ status: "present", number: 2 });
    expect(st.find((r) => r.id === confirmed)).toMatchObject({ status: "present", number: 1 });

    await expectRaise(asUser(staff, (q) => q("select public.check_in_team($1)", [rejected])), "INVALID_STATUS_TRANSITION");
    await expectRaise(asUser(staff, (q) => q("select public.check_in_team($1)", [waitlisted])), "INVALID_STATUS_TRANSITION");
    await expectRaise(asUser(staff, (q) => q("select public.mark_forfeit($1)", [rejected])), "INVALID_STATUS_TRANSITION");

    await callCommitted(staff, "select public.mark_forfeit($1)", [pending]);
    await callCommitted(staff, "select public.mark_forfeit($1)", [waitlisted]);
    await expectRaise(asUser(staff, (q) => q("select public.check_in_team($1)", [pending])), "INVALID_STATUS_TRANSITION");
    expect((await one<{ status: string }>("select status from teams where id = $1", [pending])).status).toBe("forfeit");

    const audit = await db.query<{ actor_id: string; details: Record<string, unknown> }>(
      `select actor_id, details from audit_log where action = 'team.status_changed' and entity_id = $1 order by id`,
      [pending],
    );
    expect(audit).toHaveLength(2);
    expect(audit[0]).toEqual({
      actor_id: staff,
      details: expect.objectContaining({ from: "pending", to: "present", number: 2, staff_name: "Samir", tournament_id: t.id }),
    });
    expect(audit[1].details).toMatchObject({ from: "present", to: "forfeit", staff_name: "Samir" });
    // Le chargé : pas de prénom staff.
    const other = await seedTeam(t, "confirmed");
    await callCommitted(f.manager54, "select public.mark_forfeit($1)", [other]);
    const m = await one<{ actor_id: string; details: Record<string, unknown> }>(
      "select actor_id, details from audit_log where action = 'team.status_changed' and entity_id = $1",
      [other],
    );
    expect(m.actor_id).toBe(f.manager54);
    expect(m.details).not.toHaveProperty("staff_name");
  });

  it("après revoke_staff_token, la session déjà ouverte : check_in_team → FORBIDDEN", async () => {
    const t = await seedTournament();
    const teamId = await seedTeam(t, "confirmed");
    const { id, token } = await createToken(t);
    const staff = await staffFor(token);
    expect(
      (await asUser(staff, (q) => q<{ ok: boolean }>("select public.is_tournament_staff($1, '{reception}') ok", [t.id])))[0].ok,
    ).toBe(true);

    await callCommitted(f.manager54, "select public.revoke_staff_token($1)", [id]);
    // Révoquer deux fois : sans effet, un seul événement.
    await callCommitted(f.manager54, "select public.revoke_staff_token($1)", [id]);
    const audit = await db.query("select 1 from audit_log where action = 'staff_token.revoked' and entity_id = $1", [id]);
    expect(audit).toHaveLength(1);

    await expectRaise(asUser(staff, (q) => q("select public.check_in_team($1)", [teamId])), "FORBIDDEN");
    await expectRaise(asUser(staff, (q) => q("select public.mark_forfeit($1)", [teamId])), "FORBIDDEN");
    await expectRaise(asUser(staff, (q) => q("select * from public.staff_team_list($1)", [t.id])), "FORBIDDEN");
    await expectRaise(asUser(staff, (q) => addOnsite(q, t)), "FORBIDDEN");
    const ctx = await asUser(staff, (q) => q<{ c: unknown }>("select public.staff_context() c"));
    expect(ctx[0].c).toBeNull();
  });
});

describe("cloisonnement des rôles et des tournois", () => {
  it("staff scorer : add_onsite_team, check_in_team, staff_team_list → FORBIDDEN", async () => {
    const t = await seedTournament();
    const teamId = await seedTeam(t, "confirmed");
    const { token } = await createToken(t, { role: "scorer" });
    const staff = await staffFor(token);
    expect(
      (await asUser(staff, (q) => q<{ ok: boolean }>("select public.is_tournament_staff($1, '{scorer,scorekeeper}') ok", [t.id])))[0].ok,
    ).toBe(true);
    await expectRaise(asUser(staff, (q) => addOnsite(q, t)), "FORBIDDEN");
    await expectRaise(asUser(staff, (q) => q("select public.check_in_team($1)", [teamId])), "FORBIDDEN");
    await expectRaise(asUser(staff, (q) => q("select public.mark_forfeit($1)", [teamId])), "FORBIDDEN");
    await expectRaise(asUser(staff, (q) => q("select * from public.staff_team_list($1)", [t.id])), "FORBIDDEN");
    await expectRaise(asUser(staff, (q) => q("select public.set_team_status($1, 'present')", [teamId])), "FORBIDDEN");
  });

  it("staff du tournoi A n'agit pas sur une équipe du tournoi B → FORBIDDEN", async () => {
    const a = await seedTournament();
    const b = await seedTournament();
    const teamB = await seedTeam(b, "confirmed");
    const { token } = await createToken(a);
    const staff = await staffFor(token);
    expect(
      (await asUser(staff, (q) => q<{ ok: boolean }>("select public.is_tournament_staff($1, '{reception}') ok", [b.id])))[0].ok,
    ).toBe(false);
    await expectRaise(asUser(staff, (q) => q("select public.check_in_team($1)", [teamB])), "FORBIDDEN");
    await expectRaise(asUser(staff, (q) => q("select public.mark_forfeit($1)", [teamB])), "FORBIDDEN");
    await expectRaise(asUser(staff, (q) => addOnsite(q, b)), "FORBIDDEN");
    await expectRaise(asUser(staff, (q) => q("select * from public.staff_team_list($1)", [b.id])), "FORBIDDEN");
    await expectRaise(asUser(staff, (q) => q("select public.check_in_team($1)", [crypto.randomUUID()])), "FORBIDDEN");
    expect((await one<{ status: string }>("select status from teams where id = $1", [teamB])).status).toBe("confirmed");
  });
});

describe("staff complet (rôle full)", () => {
  it("is_tournament_staff vrai quel que soit le rôle demandé ; accueil complet ; contexte « full »", async () => {
    const t = await seedTournament({ status: "in_progress" });
    const pending = await seedTeam(t, "pending");
    const other = await seedTeam(t, "confirmed");
    const { token } = await createToken(t, { role: "full" });
    const staff = await staffFor(token, "Inès");

    const roles = await asUser(staff, (q) =>
      q<{ scorer: boolean; keeper: boolean; reception: boolean; none: boolean; other: boolean }>(
        `select public.is_tournament_staff($1, '{scorer}') scorer,
                public.is_tournament_staff($1, '{scorekeeper}') keeper,
                public.is_tournament_staff($1, '{reception}') reception,
                public.is_tournament_staff($1, '{}') none,
                public.is_tournament_staff($2, '{reception}') other`,
        [t.id, crypto.randomUUID()],
      ),
    );
    expect(roles[0]).toEqual({ scorer: true, keeper: true, reception: true, none: true, other: false });

    await callCommitted(staff, "select public.check_in_team($1)", [pending]);
    expect((await one<{ status: string }>("select status from teams where id = $1", [pending])).status).toBe("present");
    await callCommitted(staff, "select public.mark_forfeit($1)", [other]);
    const onsite = await callCommitted<{ r: { status: string; team_id: string } }>(staff, ADD_ONSITE, [
      t.id,
      crypto.randomUUID(),
      JSON.stringify(team(t)),
      JSON.stringify([player(), player({ first_name: "Noé" }), player({ first_name: "Ali" })]),
    ]);
    expect(onsite[0].r.status).toBe("present");
    const audit = await one<{ details: Record<string, unknown> }>(
      "select details from audit_log where action = 'team.registered' and entity_id = $1",
      [onsite[0].r.team_id],
    );
    expect(audit.details).toMatchObject({ staff_name: "Inès" });
    expect(await asUser(staff, (q) => q("select * from public.staff_team_list($1)", [t.id]))).toHaveLength(3);
    // Toujours aucune donnée personnelle ni chargé : set_team_status reste réservé au chargé.
    expect(await asUser(staff, (q) => q("select * from players"))).toEqual([]);
    await expectRaise(asUser(staff, (q) => q("select public.set_team_status($1, 'pending')", [pending])), "FORBIDDEN");

    const ctx = await asUser(staff, (q) => q<{ c: Array<{ staff_role: string }> }>("select public.staff_context() c"));
    expect(ctx[0].c.map((a) => a.staff_role)).toEqual(["full"]);
  });

  it("staff complet d'un autre tournoi ou révoqué → FORBIDDEN", async () => {
    const a = await seedTournament();
    const b = await seedTournament();
    const teamB = await seedTeam(b, "confirmed");
    const { id, token } = await createToken(a, { role: "full" });
    const staff = await staffFor(token);
    await expectRaise(asUser(staff, (q) => q("select public.check_in_team($1)", [teamB])), "FORBIDDEN");
    await expectRaise(asUser(staff, (q) => addOnsite(q, b)), "FORBIDDEN");
    await callCommitted(f.manager54, "select public.revoke_staff_token($1)", [id]);
    const teamA = await seedTeam(a, "confirmed");
    await expectRaise(asUser(staff, (q) => q("select public.check_in_team($1)", [teamA])), "FORBIDDEN");
    const ok = await asUser(staff, (q) => q<{ ok: boolean }>("select public.is_tournament_staff($1, '{}') ok", [a.id]));
    expect(ok[0].ok).toBe(false);
  });
});

describe("lien staff réaffichable (chiffré)", () => {
  const KEY = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
  const CREATE_FULL = "select public.create_staff_token($1, $2, $3, $4, $5, $6, $7, $8) id";
  const CIPHERTEXT = "select public.staff_token_ciphertext($1) c";

  async function createEncrypted(t: Seeded, by = f.manager54): Promise<{ id: string; token: string; ciphertext: string }> {
    const token = generateStaffToken();
    const id = crypto.randomUUID();
    const ciphertext = await encryptStaffToken(token, KEY, id);
    const rows = await callCommitted<{ id: string }>(by, CREATE_FULL, [
      t.id, await hashStaffToken(token), "Accueil", "reception", [], null, id, ciphertext,
    ]);
    expect(rows[0].id).toBe(id);
    return { id, token, ciphertext };
  }

  it("le chargé relit le chiffré de son accès et le déchiffre ; journal sans chiffré", async () => {
    const t = await seedTournament();
    const { id, token, ciphertext } = await createEncrypted(t);
    const row = await one<{ token_ciphertext: string; has_ciphertext: boolean }>(
      "select token_ciphertext, has_ciphertext from staff_tokens where id = $1",
      [id],
    );
    expect(row).toEqual({ token_ciphertext: ciphertext, has_ciphertext: true });

    const got = await callCommitted<{ c: string }>(f.manager54, CIPHERTEXT, [id]);
    expect(await decryptStaffToken(got[0].c, KEY, id)).toBe(token);

    const audit = await db.query<{ action: string; actor_id: string; details: Record<string, unknown> }>(
      "select action, actor_id, details from audit_log where entity_id = $1 order by id",
      [id],
    );
    expect(audit.map((a) => a.action)).toEqual(["staff_token.created", "staff_token.revealed"]);
    expect(audit[1]).toMatchObject({ actor_id: f.manager54, details: { tournament_id: t.id, label: "Accueil" } });
    expect(JSON.stringify(audit)).not.toContain(ciphertext);
    expect(JSON.stringify(audit)).not.toContain(ciphertext.split(".")[2]);
  });

  it("chargé 57 sur un jeton du 54, staff, inconnu → FORBIDDEN ; anon → refus", async () => {
    const t = await seedTournament();
    const { id, token } = await createEncrypted(t);
    const staff = await staffFor(token);
    await expectRaise(asUser(f.manager57, (q) => q(CIPHERTEXT, [id])), "FORBIDDEN");
    await expectRaise(asUser(staff, (q) => q(CIPHERTEXT, [id])), "FORBIDDEN");
    await expectRaise(asUser(f.manager54, (q) => q(CIPHERTEXT, [crypto.randomUUID()])), "FORBIDDEN");
    await expectRaise(asUser(f.manager54, (q) => q(CIPHERTEXT, [null])), "FORBIDDEN");
    await expectDenied(asUser(null, (q) => q(CIPHERTEXT, [id])));
    // L'architecte (droits sur tous les tournois) peut relire.
    expect((await asUser(f.architect, (q) => q<{ c: string }>(CIPHERTEXT, [id])))[0].c).toMatch(/^v1\./);
  });

  it("colonne token_ciphertext illisible en direct (même par le chargé) ; has_ciphertext lisible", async () => {
    const t = await seedTournament();
    const { id } = await createEncrypted(t);
    await expectDenied(asUser(f.manager54, (q) => q("select token_ciphertext from staff_tokens where id = $1", [id])));
    await expectDenied(asUser(f.manager54, (q) => q("select * from staff_tokens where id = $1", [id])));
    expect(
      await asUser(f.manager54, (q) => q("select has_ciphertext from staff_tokens where id = $1", [id])),
    ).toEqual([{ has_ciphertext: true }]);
  });

  it("accès révoqué (chiffré effacé) ou expiré → null", async () => {
    const t = await seedTournament();
    const revoked = await createEncrypted(t);
    await callCommitted(f.manager54, "select public.revoke_staff_token($1)", [revoked.id]);
    expect(
      await one("select token_ciphertext, has_ciphertext from staff_tokens where id = $1", [revoked.id]),
    ).toEqual({ token_ciphertext: null, has_ciphertext: false });
    expect((await asUser(f.manager54, (q) => q<{ c: string | null }>(CIPHERTEXT, [revoked.id])))[0].c).toBeNull();

    const expired = await createEncrypted(t);
    await db.query("update staff_tokens set expires_at = now() - interval '1 minute' where id = $1", [expired.id]);
    const got = await callCommitted<{ c: string | null }>(f.manager54, CIPHERTEXT, [expired.id]);
    expect(got[0].c).toBeNull();
    // Le chiffré d'un accès expiré est effacé à la relecture.
    expect(
      await one("select token_ciphertext, has_ciphertext from staff_tokens where id = $1", [expired.id]),
    ).toEqual({ token_ciphertext: null, has_ciphertext: false });
  });

  it("identifiant d'accès déjà utilisé → INVALID_TOKEN_ID ; empreinte déjà utilisée → INVALID_TOKEN_HASH", async () => {
    const t = await seedTournament();
    const first = await createEncrypted(t);
    const token = generateStaffToken();
    await expectRaise(
      asUser(f.manager54, async (q) =>
        q(CREATE_FULL, [t.id, await hashStaffToken(token), "Accueil", "reception", [], null, first.id, null]),
      ),
      "INVALID_TOKEN_ID",
    );
    await expectRaise(
      asUser(f.manager54, async (q) =>
        q(CREATE_FULL, [t.id, await hashStaffToken(first.token), "Accueil", "reception", [], null, crypto.randomUUID(), null]),
      ),
      "INVALID_TOKEN_HASH",
    );
  });

  it("création sans chiffré (clé absente) : rétrocompatible, has_ciphertext faux, relecture null", async () => {
    const t = await seedTournament();
    const { id } = await createToken(t);
    expect(await one("select has_ciphertext from staff_tokens where id = $1", [id])).toEqual({ has_ciphertext: false });
    expect((await asUser(f.manager54, (q) => q<{ c: string | null }>(CIPHERTEXT, [id])))[0].c).toBeNull();
    // Appel nommé à 6 paramètres (ancienne forme, via l'API) : toujours accepté.
    const named = await asUser(f.manager54, async (q) =>
      q<{ id: string }>(
        `select public.create_staff_token(p_tournament_id => $1, p_token_hash => $2, p_label => 'Accueil',
           p_role => 'full', p_workshop_ids => '{}', p_expires_at => null) id`,
        [t.id, await hashStaffToken(generateStaffToken())],
      ),
    );
    expect(named[0].id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("chiffré mal formé, ou sans identifiant fourni → INVALID_TOKEN_CIPHERTEXT", async () => {
    const t = await seedTournament();
    const token = generateStaffToken();
    const id = crypto.randomUUID();
    const good = await encryptStaffToken(token, KEY, id);
    const call = async (tokenId: string | null, ciphertext: string) =>
      asUser(f.manager54, async (q) =>
        q(CREATE_FULL, [t.id, await hashStaffToken(generateStaffToken()), "Accueil", "reception", [], null, tokenId, ciphertext]),
      );
    for (const bad of ["", "v2.abc.def", "v1.abc.def", `${good}=`, `v1.${"A".repeat(16)}.${"A".repeat(600)}`]) {
      await expectRaise(call(id, bad), "INVALID_TOKEN_CIPHERTEXT");
    }
    await expectRaise(call(null, good), "INVALID_TOKEN_CIPHERTEXT");
  });
});
