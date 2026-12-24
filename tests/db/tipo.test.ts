import { beforeAll, describe, expect, it } from "vitest";
import { asServiceRole, asUser, beginAsServiceRole, beginAsUser, createUser, db, expectRaise, type Query } from "./harness";

// Titre fédéral TIPO (spec module 6b § 6.1) : affiliation « tipo », sans numéro ; satisfait le
// réglage « affiliation obligatoire » (§ 6.7). Une valeur inconnue reste refusée (INVALID_PLAYER).

type Seeded = { id: string; slug: string; categoryId: string };

let c54: string;
let manager54: string;

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<T>(sql, params))[0];
}

async function seedTournament(registration: Record<string, unknown> = {}, status = "registration_open"): Promise<Seeded> {
  const programId = (await one<{ id: string }>("select id from programs where slug = 'ufostreet'")).id;
  const seasonId = (await one<{ id: string }>("select id from seasons where is_current")).id;
  const slug = `t-${crypto.randomUUID().slice(0, 12)}`;
  const settings = {
    registration: {
      online: true,
      closesAt: null,
      maxTeams: null,
      waitlist: true,
      minPlayers: 1,
      maxPlayers: 8,
      requireImageConsent: false,
      requireAffiliation: false,
      requireReferentPhone: false,
      ...registration,
    },
  };
  const t = await one<{ id: string }>(
    `insert into tournaments (committee_id, program_id, season_id, slug, name, event_type,
       starts_on, ends_on, settings, finals, status)
     values ($1, $2, $3, $4, 'Tournoi TIPO', 'rdv', '2027-04-10', '2027-04-10', $5, '{"mode":"final"}', $6)
     returning id`,
    [c54, programId, seasonId, slug, JSON.stringify(settings), status],
  );
  const c = await one<{ id: string }>(
    "insert into tournament_categories (tournament_id, label) values ($1, '11-14 ans') returning id",
    [t.id],
  );
  return { id: t.id, slug, categoryId: c.id };
}

function player(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    last_name: "Martin",
    first_name: "Lina",
    birth_date: "2014-05-12",
    street: "rue des Lilas",
    postal_code: "54000",
    city: "Nancy",
    parental_consent: true,
    image_consent: true,
    affiliation: "none",
    licence_number: null,
    ...over,
  };
}

function team(t: Seeded, name = `Équipe ${crypto.randomUUID().slice(0, 8)}`): Record<string, unknown> {
  return {
    category_id: t.categoryId,
    name,
    organization: "MJC",
    referent_name: "Sam Durand",
    referent_email: "sam@example.org",
    consent_attestation: true,
  };
}

const tipo = (over: Record<string, unknown> = {}) => player({ affiliation: "tipo", licence_number: "T-999", ...over });

/** Transaction validée (les tests relisent les lignes), annulée en cas d'erreur. */
async function committed<T>(user: string | "service", sql: string, params: unknown[]): Promise<T> {
  const tx = user === "service" ? await beginAsServiceRole() : await beginAsUser(user);
  try {
    const rows = await (tx.q as Query)<{ r: T }>(sql, params);
    await tx.commit();
    return rows[0].r;
  } finally {
    await tx.rollback();
  }
}

/** Inscription en ligne (rôle de service, comme la server action), validée. */
async function submitOnline(t: Seeded, players: unknown[]): Promise<string> {
  const r = await committed<{ team_id: string }>("service", "select public.submit_team_registration($1, $2, $3, $4) r", [
    t.slug,
    crypto.randomUUID(),
    JSON.stringify(team(t)),
    JSON.stringify(players),
  ]);
  return r.team_id;
}

const storedPlayers = (teamId: string) =>
  db.query<{ affiliation: string; licence_number: string | null }>(
    "select affiliation, licence_number from players where team_id = $1 order by first_name",
    [teamId],
  );

beforeAll(async () => {
  c54 = (await one<{ id: string }>("select id from committees where code = '54'")).id;
  manager54 = await createUser();
  await db.query("insert into role_assignments (user_id, role, committee_id) values ($1, 'tournament_manager', $2)", [
    manager54,
    c54,
  ]);
});

describe("TIPO : inscription d'équipe", () => {
  it("en ligne : TIPO accepté, numéro jamais enregistré ; licence et UFOPASS gardent leur numéro", async () => {
    const t = await seedTournament();
    const teamId = await submitOnline(t, [
      tipo({ first_name: "Ali" }),
      player({ first_name: "Bea", affiliation: "licence", licence_number: "54-1" }),
      player({ first_name: "Cyd", affiliation: "ufopass", licence_number: "U-2" }),
      player({ first_name: "Dan", affiliation: "none", licence_number: "X-3" }),
    ]);
    expect(await storedPlayers(teamId)).toEqual([
      { affiliation: "tipo", licence_number: null },
      { affiliation: "licence", licence_number: "54-1" },
      { affiliation: "ufopass", licence_number: "U-2" },
      { affiliation: "none", licence_number: null },
    ]);
  });

  it("sur place (add_onsite_team) : TIPO accepté, numéro effacé", async () => {
    const t = await seedTournament({}, "in_progress");
    const r = await committed<{ team_id: string; status: string }>(
      manager54,
      "select public.add_onsite_team($1, $2, $3, $4) r",
      [t.id, crypto.randomUUID(), JSON.stringify(team(t)), JSON.stringify([tipo()])],
    );
    expect(r.status).toBe("present");
    expect(await storedPlayers(r.team_id)).toEqual([{ affiliation: "tipo", licence_number: null }]);
  });

  it("affiliation obligatoire : TIPO la satisfait, « Aucune » reste refusée", async () => {
    const t = await seedTournament({ requireAffiliation: true });
    await expectRaise(submitOnline(t, [player()]), "AFFILIATION_REQUIRED");
    const teamId = await submitOnline(t, [tipo()]);
    expect(await storedPlayers(teamId)).toEqual([{ affiliation: "tipo", licence_number: null }]);
  });

  it("valeur inconnue (« autre ») : INVALID_PLAYER", async () => {
    const t = await seedTournament();
    await expectRaise(submitOnline(t, [player({ affiliation: "autre" })]), "INVALID_PLAYER");
  });

  it("import Excel (import_teams) : TIPO accepté, numéro effacé ; « autre » refusé", async () => {
    const t = await seedTournament();
    const item = (name: string, p: Record<string, unknown>) => ({ team: team(t, name), players: [p] });
    const out = await committed<{ created: number }>(manager54, "select public.import_teams($1, $2) r", [
      t.id,
      JSON.stringify([item("Lions", tipo())]),
    ]);
    expect(out.created).toBe(1);
    const { id } = await one<{ id: string }>("select id from teams where tournament_id = $1 and name = 'Lions'", [t.id]);
    expect(await storedPlayers(id)).toEqual([{ affiliation: "tipo", licence_number: null }]);
    await expectRaise(
      asUser(manager54, (q) => q("select public.import_teams($1, $2)", [t.id, JSON.stringify([item("Ours", player({ affiliation: "autre" }))])])),
      "INVALID_PLAYER|Ours",
    );
  });

  it("contrainte de la table players : tipo admis, autre valeur refusée", async () => {
    const t = await seedTournament();
    const teamId = await submitOnline(t, [player()]);
    await db.query("update players set affiliation = 'tipo' where team_id = $1", [teamId]);
    await expect(db.query("update players set affiliation = 'autre' where team_id = $1", [teamId])).rejects.toMatchObject({
      code: "23514",
    });
  });
});

describe("TIPO : joueur·se seul·e", () => {
  const SUBMIT_AGENT = "select public.submit_free_agent($1, $2, $3) r";
  const agent = (t: Seeded, over: Record<string, unknown> = {}) =>
    JSON.stringify({
      category_id: t.categoryId,
      ...player({ birth_date: "2000-05-12", parental_consent: false }),
      contact_name: "Lina Martin",
      contact_email: "lina@example.org",
      ...over,
    });

  it("submit_free_agent accepte TIPO (numéro effacé), y compris avec affiliation obligatoire ; « autre » refusé", async () => {
    const t = await seedTournament({ requireAffiliation: true });
    const r = await committed<{ free_agent_id: string }>("service", SUBMIT_AGENT, [
      t.slug,
      crypto.randomUUID(),
      agent(t, { affiliation: "tipo", licence_number: "T-1" }),
    ]);
    const stored = await one<{ affiliation: string; licence_number: string | null }>(
      "select affiliation, licence_number from free_agents where id = $1",
      [r.free_agent_id],
    );
    expect(stored).toEqual({ affiliation: "tipo", licence_number: null });
    await expectRaise(
      asServiceRole((q) => q(SUBMIT_AGENT, [t.slug, crypto.randomUUID(), agent(t, { affiliation: "autre" })])),
      "INVALID_PLAYER",
    );
    await expectRaise(
      asServiceRole((q) => q(SUBMIT_AGENT, [t.slug, crypto.randomUUID(), agent(t, { affiliation: "none" })])),
      "AFFILIATION_REQUIRED",
    );
  });
});
