import { beforeAll, describe, expect, it } from "vitest";
import {
  asUser,
  beginAsServiceRole,
  beginAsUser,
  createUser,
  db,
  expectDenied,
  expectRaise,
  type Query,
} from "./harness";

type Seeded = { id: string; slug: string; categoryId: string };
type Result = { free_agent_id: string; status: string; reference: string };

let c54: string;
let manager54: string;
let manager57: string;

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<T>(sql, params))[0];
}

async function seedTournament(
  opts: { status?: string; registration?: Record<string, unknown> } = {},
): Promise<Seeded> {
  const programId = (await one<{ id: string }>("select id from programs where slug = 'ufostreet'")).id;
  const seasonId = (await one<{ id: string }>("select id from seasons where is_current")).id;
  const slug = `t-${crypto.randomUUID().slice(0, 12)}`;
  const settings = {
    registration: {
      online: true,
      closesAt: null,
      maxTeams: null,
      waitlist: false,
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
     values ($1, $2, $3, $4, 'Tournoi test', 'rdv', '2027-04-10', '2027-04-10', $5, '{"mode":"final"}', $6)
     returning id`,
    [c54, programId, seasonId, slug, JSON.stringify(settings), opts.status ?? "registration_open"],
  );
  const c = await one<{ id: string }>(
    "insert into tournament_categories (tournament_id, label) values ($1, '11-14 ans') returning id",
    [t.id],
  );
  return { id: t.id, slug, categoryId: c.id };
}

/** Adulte (né·e en 2000) par défaut ; passer birth_date 2014 pour un·e mineur·e. */
function agent(t: Seeded, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    category_id: t.categoryId,
    last_name: "Martin",
    first_name: "Lina",
    birth_date: "2000-05-12",
    gender: "F",
    street_number: "12",
    street: "rue des Lilas",
    postal_code: "54000",
    city: "Nancy",
    ban_id: "54395_1234_00012",
    parental_consent: false,
    image_consent: true,
    affiliation: "none",
    licence_number: null,
    contact_name: "Lina Martin",
    contact_email: "Lina@Example.org",
    contact_phone: "06 12 34 56 78",
    consent_attestation: false,
    ...over,
  };
}

const minor = (over: Record<string, unknown> = {}) => ({
  birth_date: "2014-05-12",
  parental_consent: true,
  consent_attestation: true,
  contact_name: "Sam Martin",
  ...over,
});

async function submit(q: Query, t: Seeded, a: unknown, key: string = crypto.randomUUID()): Promise<Result> {
  const rows = await q<{ r: Result }>("select public.submit_free_agent($1, $2, $3) r", [
    t.slug,
    key,
    JSON.stringify(a),
  ]);
  return rows[0].r;
}

/** Soumission publique (la server action passe par le rôle de service), validée (commit). */
async function asService(t: Seeded, a: unknown, key?: string): Promise<Result> {
  const tx = await beginAsServiceRole();
  try {
    const r = await submit(tx.q, t, a, key);
    await tx.commit();
    return r;
  } finally {
    await tx.rollback();
  }
}

/** Requête sous un utilisateur, validée (commit). */
async function committedAs<T>(userId: string, sql: string, params: unknown[] = []): Promise<T[]> {
  const tx = await beginAsUser(userId);
  try {
    const rows = await tx.q<T>(sql, params);
    await tx.commit();
    return rows;
  } finally {
    await tx.rollback();
  }
}

beforeAll(async () => {
  c54 = (await one<{ id: string }>("select id from committees where code = '54'")).id;
  const c57 = (await one<{ id: string }>("select id from committees where code = '57'")).id;
  manager54 = await createUser();
  manager57 = await createUser();
  await db.query(
    `insert into role_assignments (user_id, role, committee_id)
     values ($1, 'tournament_manager', $2), ($3, 'tournament_manager', $4)`,
    [manager54, c54, manager57, c57],
  );
});

describe("submit_free_agent : cas nominal", () => {
  it("inscription valide : available, contact normalisé, audit sans donnée personnelle", async () => {
    const t = await seedTournament();
    const r = await asService(t, agent(t));
    expect(r.status).toBe("available");
    expect(r.reference).toBe(r.free_agent_id.slice(0, 8).toUpperCase());

    const row = await one<{ status: string; team_id: string | null; contact_email: string; consent_attested_at: string | null }>(
      "select status, team_id, contact_email, consent_attested_at from free_agents where id = $1",
      [r.free_agent_id],
    );
    expect(row).toEqual({ status: "available", team_id: null, contact_email: "lina@example.org", consent_attested_at: null });

    const audit = await db.query<{ actor_id: string | null; details: Record<string, unknown> }>(
      "select actor_id, details from audit_log where action = 'free_agent.registered' and entity_id = $1",
      [r.free_agent_id],
    );
    expect(audit).toHaveLength(1);
    expect(audit[0].actor_id).toBeNull();
    const text = JSON.stringify(audit[0].details);
    for (const personal of ["Martin", "Lina", "example.org", "06 12", "Lilas", "2000-05-12"]) {
      expect(text).not.toContain(personal);
    }
  });

  it("mineur·e avec contact, autorisation et attestation : acceptée, attestation horodatée", async () => {
    const t = await seedTournament();
    const r = await asService(t, agent(t, minor()));
    const row = await one<{ consent_attested_at: string | null; contact_name: string }>(
      "select consent_attested_at, contact_name from free_agents where id = $1",
      [r.free_agent_id],
    );
    expect(row.consent_attested_at).not.toBeNull();
    expect(row.contact_name).toBe("Sam Martin");
  });

  it("est idempotente : même clé, même résultat, une seule ligne", async () => {
    const t = await seedTournament();
    const key = crypto.randomUUID();
    const a = await asService(t, agent(t), key);
    const b = await asService(t, agent(t), key);
    expect(b).toEqual(a);
    const n = await one<{ n: number }>("select count(*)::int n from free_agents where tournament_id = $1", [t.id]);
    expect(n.n).toBe(1);
  });

  it("clé déjà utilisée pour un autre tournoi : IDEMPOTENCY_CONFLICT", async () => {
    const t1 = await seedTournament();
    const t2 = await seedTournament();
    const key = crypto.randomUUID();
    await asService(t1, agent(t1), key);
    await expectRaise(asService(t2, agent(t2), key), "IDEMPOTENCY_CONFLICT");
  });

  it("ne compte pas dans maxTeams", async () => {
    const t = await seedTournament({ registration: { maxTeams: 1, waitlist: false } });
    await asService(t, agent(t));
    await asService(t, agent(t, { last_name: "Autre" }));
    const n = await one<{ n: number }>("select count(*)::int n from free_agents where tournament_id = $1", [t.id]);
    expect(n.n).toBe(2);
  });

  it("calcule QPV / ZRR depuis les coordonnées et le code INSEE", async () => {
    await db.query("insert into frr_communes (insee_code, name) values ('88001', 'Test') on conflict do nothing");
    const t = await seedTournament();
    const r = await asService(t, agent(t, { longitude: 2.35, latitude: 48.85, insee_code: "88001" }));
    const row = await one<{ in_qpv: boolean | null; in_frr: boolean | null; insee_code: string }>(
      "select in_qpv, in_frr, insee_code from free_agents where id = $1",
      [r.free_agent_id],
    );
    expect(row).toEqual({ in_qpv: false, in_frr: true, insee_code: "88001" });
    const unknown = await asService(t, agent(t));
    const u = await one<{ in_qpv: boolean | null; in_frr: boolean | null }>(
      "select in_qpv, in_frr from free_agents where id = $1",
      [unknown.free_agent_id],
    );
    expect(u).toEqual({ in_qpv: null, in_frr: null });
  });
});

describe("submit_free_agent : refus", () => {
  it("mineur·e sans attestation : CONSENT_ATTESTATION_REQUIRED", async () => {
    const t = await seedTournament();
    await expectRaise(
      asService(t, agent(t, minor({ consent_attestation: false }))),
      "CONSENT_ATTESTATION_REQUIRED",
    );
  });

  it("mineur·e sans autorisation parentale : PARENTAL_CONSENT_REQUIRED", async () => {
    const t = await seedTournament();
    await expectRaise(asService(t, agent(t, minor({ parental_consent: false }))), "PARENTAL_CONSENT_REQUIRED");
  });

  it("mineur·e (ou adulte) sans contact : INVALID_PLAYER", async () => {
    const t = await seedTournament();
    await expectRaise(asService(t, agent(t, minor({ contact_name: null }))), "INVALID_PLAYER");
    await expectRaise(asService(t, agent(t, minor({ contact_email: null }))), "INVALID_PLAYER");
    await expectRaise(asService(t, agent(t, minor({ contact_email: "pas-un-mail" }))), "INVALID_PLAYER");
    await expectRaise(asService(t, agent(t, { contact_email: null })), "INVALID_PLAYER");
  });

  it("mineur·e le premier jour du tournoi (18 ans le lendemain) : attestation exigée", async () => {
    const t = await seedTournament();
    await expectRaise(
      asService(t, agent(t, { birth_date: "2009-04-11", parental_consent: true })),
      "CONSENT_ATTESTATION_REQUIRED",
    );
    await asService(t, agent(t, { birth_date: "2009-04-10" }));
  });

  it("téléphone, droit à l'image, affiliation selon les réglages", async () => {
    const t = await seedTournament({
      registration: { requireReferentPhone: true, requireImageConsent: true, requireAffiliation: true },
    });
    await expectRaise(
      asService(t, agent(t, { contact_phone: null, affiliation: "ufopass" })),
      "INVALID_PLAYER",
    );
    await expectRaise(
      asService(t, agent(t, { image_consent: false, affiliation: "ufopass" })),
      "IMAGE_CONSENT_REQUIRED",
    );
    await expectRaise(asService(t, agent(t)), "AFFILIATION_REQUIRED");
    await asService(t, agent(t, { affiliation: "ufopass" }));
  });

  it("données invalides : INVALID_PLAYER ; catégorie étrangère : CATEGORY_NOT_FOUND", async () => {
    const t = await seedTournament();
    const other = await seedTournament();
    await expectRaise(asService(t, agent(t, { postal_code: "5400" })), "INVALID_PLAYER");
    await expectRaise(asService(t, agent(t, { birth_date: "2999-01-01" })), "INVALID_PLAYER");
    await expectRaise(asService(t, agent(t, { affiliation: "licence" })), "INVALID_PLAYER");
    await expectRaise(asService(t, agent(t, { insee_code: "xx" })), "INVALID_PLAYER");
    await expectRaise(asService(t, agent(t, { category_id: other.categoryId })), "CATEGORY_NOT_FOUND");
    await expectRaise(asService(t, agent(t, { category_id: "pas-un-uuid" })), "CATEGORY_NOT_FOUND");
    await expectRaise(asService(t, "texte"), "INVALID_PLAYER");
  });

  it("inscriptions fermées, brouillon, tournoi inconnu, date limite passée : REGISTRATION_CLOSED", async () => {
    for (const opts of [
      { status: "draft" },
      { status: "registration_closed" },
      { registration: { online: false } },
      { registration: { closesAt: "2020-01-01T00:00:00Z" } },
    ]) {
      const t = await seedTournament(opts);
      await expectRaise(asService(t, agent(t)), "REGISTRATION_CLOSED");
    }
    const t = await seedTournament();
    await expectRaise(asService({ ...t, slug: "inconnu-xyz" }, agent(t)), "REGISTRATION_CLOSED");
  });

  it("une inscription déjà enregistrée reste lisible après fermeture", async () => {
    const t = await seedTournament();
    const key = crypto.randomUUID();
    const a = await asService(t, agent(t), key);
    await db.query("update tournaments set status = 'registration_closed' where id = $1", [t.id]);
    expect(await asService(t, agent(t), key)).toEqual(a);
  });
});

describe("droits", () => {
  it("anon et authenticated ne peuvent pas appeler submit_free_agent (42501)", async () => {
    const t = await seedTournament();
    for (const who of [null, manager54]) {
      await expect(asUser(who, (q) => submit(q, t, agent(t)))).rejects.toMatchObject({ code: "42501" });
    }
  });

  it("anon : aucune lecture ni écriture directe de free_agents (42501)", async () => {
    await expect(asUser(null, (q) => q("select id from free_agents"))).rejects.toMatchObject({ code: "42501" });
    await expect(
      asUser(null, (q) => q("insert into free_agents (tournament_id) values (gen_random_uuid())")),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("le chargé du comité lit, corrige et supprime ; un autre comité ne voit rien", async () => {
    const t = await seedTournament();
    const r = await asService(t, agent(t));
    const own = await asUser(manager54, (q) => q("select id from free_agents where id = $1", [r.free_agent_id]));
    expect(own).toHaveLength(1);
    const foreign = await asUser(manager57, (q) => q("select id from free_agents where id = $1", [r.free_agent_id]));
    expect(foreign).toHaveLength(0);

    await committedAs(manager54, "update free_agents set contact_phone = '07 00 00 00 00' where id = $1", [r.free_agent_id]);
    const phone = await one<{ contact_phone: string }>("select contact_phone from free_agents where id = $1", [r.free_agent_id]);
    expect(phone.contact_phone).toBe("07 00 00 00 00");
    // Statut et équipe ne se modifient que par RPC.
    await expectDenied(asUser(manager54, (q) => q("update free_agents set status = 'assigned' where id = $1", [r.free_agent_id])));
    // Un autre comité ne modifie rien (RLS : aucune ligne visible).
    await committedAs(manager57, "update free_agents set contact_phone = 'x' where id = $1", [r.free_agent_id]);
    const still = await one<{ contact_phone: string }>("select contact_phone from free_agents where id = $1", [r.free_agent_id]);
    expect(still.contact_phone).toBe("07 00 00 00 00");

    await committedAs(manager54, "delete from free_agents where id = $1", [r.free_agent_id]);
    expect((await db.query("select 1 from free_agents where id = $1", [r.free_agent_id]))).toHaveLength(0);
  });

  it("la catégorie corrigée doit appartenir au tournoi", async () => {
    const t = await seedTournament();
    const other = await seedTournament();
    const r = await asService(t, agent(t));
    await expectRaise(
      asUser(manager54, (q) => q("update free_agents set category_id = $2 where id = $1", [r.free_agent_id, other.categoryId])),
      "CATEGORY_NOT_FOUND",
    );
  });

  it("statut : le chargé retire ou rétablit, jamais « assigned » ; équipe supprimée → available", async () => {
    const t = await seedTournament();
    const r = await asService(t, agent(t));
    await committedAs(manager54, "update free_agents set status = 'withdrawn' where id = $1", [r.free_agent_id]);
    await committedAs(manager54, "update free_agents set status = 'available' where id = $1", [r.free_agent_id]);
    await expectDenied(
      asUser(manager54, (q) => q("update free_agents set status = 'assigned' where id = $1", [r.free_agent_id])),
    );
    // Cohérence statut / équipe imposée par la base.
    await expect(
      db.query("update free_agents set status = 'assigned' where id = $1", [r.free_agent_id]),
    ).rejects.toMatchObject({ code: "23514" });
    const team = await one<{ id: string }>(
      `insert into teams (tournament_id, category_id, name, referent_name, referent_email, registered_via)
       values ($1, $2, 'Équipe libre 1', 'X', 'x@example.org', 'onsite') returning id`,
      [t.id, t.categoryId],
    );
    await db.query("update free_agents set status = 'assigned', team_id = $2 where id = $1", [r.free_agent_id, team.id]);
    await db.query("delete from teams where id = $1", [team.id]);
    const after = await one<{ status: string; team_id: string | null }>(
      "select status, team_id from free_agents where id = $1",
      [r.free_agent_id],
    );
    expect(after).toEqual({ status: "available", team_id: null });
    await db.query("update free_agents set status = 'assigned', team_id = $2 where id = $1", [r.free_agent_id, (await one<{ id: string }>(
      `insert into teams (tournament_id, category_id, name, referent_name, referent_email, registered_via)
       values ($1, $2, 'Équipe libre 2', 'X', 'x@example.org', 'onsite') returning id`, [t.id, t.categoryId])).id]);
    // Une personne placée ne se retire pas par son statut : le chargé n'y touche plus.
    await expectRaise(
      asUser(manager54, (q) => q("update free_agents set status = 'withdrawn' where id = $1", [r.free_agent_id])),
      "FORBIDDEN",
    );
    await expectRaise(
      asUser(manager54, (q) => q("update free_agents set status = 'available' where id = $1", [r.free_agent_id])),
      "FORBIDDEN",
    );
    expect(
      (await one<{ status: string; team_id: string | null }>("select status, team_id from free_agents where id = $1", [r.free_agent_id])).status,
    ).toBe("assigned");
  });

  it("suppression en cascade du tournoi : équipe et inscription placée partent sans erreur", async () => {
    const t = await seedTournament();
    const r = await asService(t, agent(t));
    const team = await one<{ id: string }>(
      `insert into teams (tournament_id, category_id, name, referent_name, referent_email, registered_via)
       values ($1, $2, 'Équipe libre 1', 'X', 'x@example.org', 'onsite') returning id`,
      [t.id, t.categoryId],
    );
    await db.query("update free_agents set status = 'assigned', team_id = $2 where id = $1", [r.free_agent_id, team.id]);
    // Le garde-fou « brouillon seulement » est levé le temps de la suppression (comme le nettoyage e2e).
    await db.query("alter table tournaments disable trigger tournaments_delete_guard");
    try {
      await db.query("delete from tournaments where id = $1", [t.id]);
    } finally {
      await db.query("alter table tournaments enable trigger tournaments_delete_guard");
    }
    expect(await db.query("select 1 from free_agents where tournament_id = $1", [t.id])).toEqual([]);
  });

  it("une transaction de service annulée n'enregistre rien", async () => {
    const t = await seedTournament();
    const tx = await beginAsServiceRole();
    try {
      await submit(tx.q, t, agent(t));
    } finally {
      await tx.rollback();
    }
    const n = await one<{ n: number }>("select count(*)::int n from free_agents where tournament_id = $1", [t.id]);
    expect(n.n).toBe(0);
  });
});
