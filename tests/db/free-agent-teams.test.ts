import { beforeAll, describe, expect, it } from "vitest";
import { asUser, beginAsUser, createUser, db, expectDenied, expectRaise, waitForLockWait } from "./harness";

type Seeded = { id: string; categoryId: string; otherCategoryId: string };

let c54: string;
let manager54: string;
let manager57: string;

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<T>(sql, params))[0];
}

async function seedTournament(status = "registration_open", maxPlayers = 8): Promise<Seeded> {
  const programId = (await one<{ id: string }>("select id from programs where slug = 'ufostreet'")).id;
  const seasonId = (await one<{ id: string }>("select id from seasons where is_current")).id;
  const slug = `t-${crypto.randomUUID().slice(0, 12)}`;
  const settings = { registration: { online: true, minPlayers: 3, maxPlayers, maxTeams: 1 } };
  const t = await one<{ id: string }>(
    `insert into tournaments (committee_id, program_id, season_id, slug, name, event_type,
       starts_on, ends_on, settings, finals, status)
     values ($1, $2, $3, $4, 'Tournoi libres', 'rdv', '2027-04-10', '2027-04-10', $5, '{"mode":"final"}', $6)
     returning id`,
    [c54, programId, seasonId, slug, JSON.stringify(settings), status],
  );
  const c1 = await one<{ id: string }>(
    "insert into tournament_categories (tournament_id, label, sort_order) values ($1, '11-14 ans', 1) returning id",
    [t.id],
  );
  const c2 = await one<{ id: string }>(
    "insert into tournament_categories (tournament_id, label, sort_order) values ($1, '15-17 ans', 2) returning id",
    [t.id],
  );
  return { id: t.id, categoryId: c1.id, otherCategoryId: c2.id };
}

let seq = 0;
/** Inscription individuelle directe (la RPC publique est testée ailleurs). Adulte par défaut. */
async function agent(t: Seeded, over: Record<string, unknown> = {}): Promise<string> {
  seq += 1;
  const row = {
    category_id: t.categoryId,
    last_name: `Nom${seq}`,
    first_name: `Prenom${seq}`,
    birth_date: "2000-05-12",
    contact_name: `Contact ${seq}`,
    contact_email: `c${seq}@example.org`,
    contact_phone: "0612345678",
    in_qpv: true,
    qpv_code: "QN000001",
    in_frr: false,
    longitude: 6.18,
    latitude: 48.69,
    insee_code: "54395",
    ...over,
  };
  const r = await one<{ id: string }>(
    `insert into free_agents (tournament_id, category_id, last_name, first_name, birth_date, street, postal_code, city,
       longitude, latitude, insee_code, in_qpv, qpv_code, in_frr, parental_consent, image_consent,
       contact_name, contact_email, contact_phone, consent_attested_at, idempotency_key, created_at)
     values ($1, $2, $3, $4, $5, 'rue des Lilas', '54000', 'Nancy', $6, $7, $8, $9, $10, $11, $12, true,
       $13, $14, $15, $16, gen_random_uuid(), now() + ($17 || ' seconds')::interval)
     returning id`,
    [
      t.id, row.category_id, row.last_name, row.first_name, row.birth_date,
      row.longitude, row.latitude, row.insee_code, row.in_qpv, row.qpv_code, row.in_frr,
      row.birth_date > "2009-04-10",
      row.contact_name, row.contact_email, row.contact_phone,
      row.birth_date > "2009-04-10" ? new Date().toISOString() : null,
      String(seq),
    ],
  );
  return r.id;
}

async function createAs(userId: string, t: Seeded, groups: unknown): Promise<number> {
  const tx = await beginAsUser(userId);
  try {
    const rows = await tx.q<{ n: number }>("select public.create_teams_from_free_agents($1, $2) n", [
      t.id,
      JSON.stringify(groups),
    ]);
    await tx.commit();
    return rows[0].n;
  } catch (err) {
    await tx.rollback();
    throw err;
  }
}

const teamCount = async (t: Seeded) =>
  (await one<{ n: number }>("select count(*)::int n from teams where tournament_id = $1", [t.id])).n;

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

describe("create_teams_from_free_agents", () => {
  it("crée les équipes, copie les joueur·ses (QPV/FRR compris), place les inscriptions, hors plafond maxTeams", async () => {
    const t = await seedTournament();
    const a = await agent(t, { in_qpv: true, in_frr: false });
    const b = await agent(t, { in_qpv: false, qpv_code: null, in_frr: true });
    const c = await agent(t);
    const d = await agent(t, { category_id: t.otherCategoryId });
    expect(
      await createAs(manager54, t, [
        { category_id: t.categoryId, members: [a, b] },
        { category_id: t.categoryId, members: [c] },
        { category_id: t.otherCategoryId, name: "Les Rapides", members: [d] },
      ]),
    ).toBe(3);

    const teams = await db.query<{ name: string; status: string; registered_via: string; number: number; n: number }>(
      `select tm.name, tm.status, tm.registered_via, tm.number, (select count(*)::int from players p where p.team_id = tm.id) n
       from teams tm where tm.tournament_id = $1 order by tm.number`,
      [t.id],
    );
    expect(teams).toEqual([
      { name: "Équipe libre 1", status: "confirmed", registered_via: "free_agents", number: 1, n: 2 },
      { name: "Équipe libre 2", status: "confirmed", registered_via: "free_agents", number: 2, n: 1 },
      { name: "Les Rapides", status: "confirmed", registered_via: "free_agents", number: 3, n: 1 },
    ]);

    const players = await db.query<{ in_qpv: boolean; in_frr: boolean; insee_code: string; first_name: string }>(
      `select p.in_qpv, p.in_frr, p.insee_code, p.first_name from players p
       join teams tm on tm.id = p.team_id where tm.tournament_id = $1 and tm.number = 1 order by p.created_at, p.first_name`,
      [t.id],
    );
    expect(players).toHaveLength(2);
    expect(players.map((p) => [p.in_qpv, p.in_frr]).sort()).toEqual([[false, true], [true, false]]);
    expect(players.every((p) => p.insee_code === "54395")).toBe(true);

    const agents = await db.query<{ status: string; has_team: boolean }>(
      "select status, team_id is not null has_team from free_agents where tournament_id = $1",
      [t.id],
    );
    expect(agents).toHaveLength(4);
    expect(agents.every((r) => r.status === "assigned" && r.has_team)).toBe(true);
  });

  it("prochain « Équipe libre N » libre, noms existants respectés", async () => {
    const t = await seedTournament();
    await db.query(
      `insert into teams (tournament_id, category_id, name, referent_name, referent_email, registered_via)
       values ($1, $2, 'Équipe libre 1', 'X', 'x@example.org', 'onsite'),
              ($1, $2, 'Équipe libre 3', 'X', 'x@example.org', 'onsite')`,
      [t.id, t.categoryId],
    );
    const a = await agent(t);
    const b = await agent(t);
    const c = await agent(t);
    await createAs(manager54, t, [
      { category_id: t.categoryId, members: [a] },
      { category_id: t.categoryId, members: [b] },
      { category_id: t.categoryId, name: "Équipe libre 4", members: [c] },
    ]);
    const names = (await db.query<{ name: string }>("select name from teams where tournament_id = $1 order by name", [t.id])).map(
      (r) => r.name,
    );
    // Les noms par défaut évitent aussi un nom choisi dans le même envoi.
    expect(names).toEqual(["Équipe libre 1", "Équipe libre 2", "Équipe libre 3", "Équipe libre 4", "Équipe libre 5"]);
  });

  it("référent·e : un·e adulte d'abord, sinon le responsable légal du premier mineur ; attestation reprise", async () => {
    const t = await seedTournament();
    const minor1 = await agent(t, { birth_date: "2014-05-12", contact_name: "Parent A", contact_email: "a@example.org" });
    const adult = await agent(t, { contact_name: "Adulte B", contact_email: "b@example.org" });
    const minor2 = await agent(t, { birth_date: "2015-05-12", contact_name: "Parent C", contact_email: "c@example.org" });
    await createAs(manager54, t, [
      { category_id: t.categoryId, members: [minor1, adult] },
      { category_id: t.categoryId, members: [minor2] },
    ]);
    const rows = await db.query<{ referent_name: string; referent_email: string; attested: boolean }>(
      "select referent_name, referent_email, consent_attested_at is not null attested from teams where tournament_id = $1 order by number",
      [t.id],
    );
    expect(rows).toEqual([
      { referent_name: "Adulte B", referent_email: "b@example.org", attested: true },
      { referent_name: "Parent C", referent_email: "c@example.org", attested: true },
    ]);
  });

  it("attestation de l'équipe : absente si un·e mineur·e du groupe n'en a pas, sinon la plus récente", async () => {
    const t = await seedTournament();
    const minor = await agent(t, { birth_date: "2014-05-12" });
    const adult = await agent(t);
    const other = await agent(t, { birth_date: "2014-06-12" });
    await db.query("update free_agents set consent_attested_at = null where id = $1", [minor]);
    await createAs(manager54, t, [
      { category_id: t.categoryId, name: "Sans", members: [minor, adult] },
      { category_id: t.categoryId, name: "Avec", members: [other] },
    ]);
    const rows = await db.query<{ name: string; attested: boolean }>(
      "select name, consent_attested_at is not null attested from teams where tournament_id = $1 order by name",
      [t.id],
    );
    expect(rows).toEqual([
      { name: "Avec", attested: true },
      { name: "Sans", attested: false },
    ]);
  });

  it("réglages invalides : plafond de repli de 8 joueur·ses comme l'application", async () => {
    const t = await seedTournament();
    await db.query("update tournaments set settings = '{}' where id = $1", [t.id]);
    const ids: string[] = [];
    for (let i = 0; i < 9; i += 1) ids.push(await agent(t));
    await expectRaise(createAs(manager54, t, [{ category_id: t.categoryId, members: ids }]), "PLAYER_COUNT");
    expect(await createAs(manager54, t, [{ category_id: t.categoryId, members: ids.slice(0, 8) }])).toBe(1);
  });

  it("joueur·se déjà « assigned » : FREE_AGENT_UNAVAILABLE, aucun changement", async () => {
    const t = await seedTournament();
    const a = await agent(t);
    const b = await agent(t);
    await createAs(manager54, t, [{ category_id: t.categoryId, members: [a] }]);
    const before = await teamCount(t);
    await expectRaise(
      createAs(manager54, t, [{ category_id: t.categoryId, members: [b, a] }]),
      "FREE_AGENT_UNAVAILABLE",
    );
    expect(await teamCount(t)).toBe(before);
    expect((await one<{ status: string }>("select status from free_agents where id = $1", [b])).status).toBe("available");
  });

  it("retirée, inconnue, d'un autre tournoi, ou en double : FREE_AGENT_UNAVAILABLE, tout ou rien", async () => {
    const t = await seedTournament();
    const other = await seedTournament();
    const ok = await agent(t);
    const withdrawn = await agent(t, {});
    await db.query("update free_agents set status = 'withdrawn' where id = $1", [withdrawn]);
    const foreign = await agent(other);
    for (const bad of [withdrawn, foreign, crypto.randomUUID()]) {
      await expectRaise(
        createAs(manager54, t, [{ category_id: t.categoryId, members: [ok, bad] }]),
        "FREE_AGENT_UNAVAILABLE",
      );
    }
    await expectRaise(
      createAs(manager54, t, [
        { category_id: t.categoryId, members: [ok] },
        { category_id: t.categoryId, members: [ok] },
      ]),
      "FREE_AGENT_UNAVAILABLE",
    );
    expect(await teamCount(t)).toBe(0);
    expect((await one<{ status: string }>("select status from free_agents where id = $1", [ok])).status).toBe("available");
  });

  it("catégorie différente de celle du groupe, groupes vides ou mal formés : INVALID_GROUP / CATEGORY_NOT_FOUND", async () => {
    const t = await seedTournament();
    const a = await agent(t);
    await expectRaise(createAs(manager54, t, [{ category_id: t.otherCategoryId, members: [a] }]), "INVALID_GROUP");
    await expectRaise(createAs(manager54, t, []), "INVALID_GROUP");
    await expectRaise(createAs(manager54, t, { not: "an array" }), "INVALID_GROUP");
    await expectRaise(createAs(manager54, t, [{ category_id: t.categoryId, members: ["pas-un-uuid"] }]), "INVALID_GROUP");
    await expectRaise(createAs(manager54, t, [{ category_id: t.categoryId }]), "INVALID_GROUP");
    await expectRaise(createAs(manager54, t, [{ category_id: t.categoryId, members: [] }]), "PLAYER_COUNT");
    await expectRaise(createAs(manager54, t, [{ category_id: crypto.randomUUID(), members: [a] }]), "CATEGORY_NOT_FOUND");
    expect(await teamCount(t)).toBe(0);
  });

  it("plus de maxPlayers dans un groupe : PLAYER_COUNT ; moins que minPlayers accepté", async () => {
    const t = await seedTournament("registration_open", 2);
    const [a, b, c] = [await agent(t), await agent(t), await agent(t)];
    await expectRaise(createAs(manager54, t, [{ category_id: t.categoryId, members: [a, b, c] }]), "PLAYER_COUNT");
    expect(await createAs(manager54, t, [{ category_id: t.categoryId, members: [a] }])).toBe(1);
  });

  it("nom déjà pris (équipe existante ou dans l'envoi) : TEAM_NAME_TAKEN, rien créé", async () => {
    const t = await seedTournament();
    const [a, b] = [await agent(t), await agent(t)];
    await db.query(
      `insert into teams (tournament_id, category_id, name, referent_name, referent_email, registered_via)
       values ($1, $2, 'Les Rapides', 'X', 'x@example.org', 'onsite')`,
      [t.id, t.categoryId],
    );
    await expectRaise(
      createAs(manager54, t, [{ category_id: t.categoryId, name: "les rapides", members: [a] }]),
      "TEAM_NAME_TAKEN",
    );
    await expectRaise(
      createAs(manager54, t, [
        { category_id: t.categoryId, name: "Doublon", members: [a] },
        { category_id: t.categoryId, name: "DOUBLON", members: [b] },
      ]),
      "TEAM_NAME_TAKEN",
    );
    expect(await teamCount(t)).toBe(1);
  });

  it("tournoi brouillon ou terminé : REGISTRATION_CLOSED", async () => {
    for (const status of ["draft", "finished"]) {
      const t = await seedTournament(status);
      const a = await agent(t);
      await expectRaise(createAs(manager54, t, [{ category_id: t.categoryId, members: [a] }]), "REGISTRATION_CLOSED");
    }
  });

  it("chargé d'un autre comité (57), connecté·e sans rôle, anon : FORBIDDEN / refusé", async () => {
    const t = await seedTournament();
    const a = await agent(t);
    const groups = [{ category_id: t.categoryId, members: [a] }];
    await expectRaise(createAs(manager57, t, groups), "FORBIDDEN");
    await expectRaise(createAs(await createUser(), t, groups), "FORBIDDEN");
    await expectDenied(
      asUser(null, (q) => q("select public.create_teams_from_free_agents($1, $2)", [t.id, JSON.stringify(groups)])),
    );
    expect(await teamCount(t)).toBe(0);
  });

  it("journal sans donnée personnelle", async () => {
    const t = await seedTournament();
    const a = await agent(t, { last_name: "Dupontel", first_name: "Zoé", contact_email: "zoe.d@example.org" });
    await createAs(manager54, t, [{ category_id: t.categoryId, members: [a] }]);
    const audit = await db.query<{ details: Record<string, unknown> }>(
      "select details from audit_log where action = 'team.created_from_free_agents' and details ->> 'tournament_id' = $1",
      [t.id],
    );
    expect(audit).toHaveLength(1);
    const text = JSON.stringify(audit[0].details);
    for (const personal of ["Dupontel", "Zoé", "example.org", "Lilas", "2000-05-12", "0612"]) {
      expect(text).not.toContain(personal);
    }
    expect(audit[0].details).toMatchObject({ name: "Équipe libre 1", player_count: 1 });
  });

  it("deux validations simultanées : un seul placement, l'autre reçoit FREE_AGENT_UNAVAILABLE", async () => {
    const t = await seedTournament();
    const a = await agent(t);
    const groups = JSON.stringify([{ category_id: t.categoryId, members: [a] }]);
    const tx1 = await beginAsUser(manager54);
    const tx2 = await beginAsUser(manager54);
    try {
      await tx1.q("select public.create_teams_from_free_agents($1, $2)", [t.id, groups]);
      const second = tx2.q("select public.create_teams_from_free_agents($1, $2)", [t.id, groups]);
      const outcome = second.then(
        () => "ok",
        (err: { message?: string }) => err.message,
      );
      await waitForLockWait();
      await tx1.commit();
      expect(await outcome).toBe("FREE_AGENT_UNAVAILABLE");
    } finally {
      await tx1.rollback();
      await tx2.rollback();
    }
    expect(await teamCount(t)).toBe(1);
  });

  it("supprimer l'équipe libère les joueur·ses ; la composition peut être refaite", async () => {
    const t = await seedTournament();
    const a = await agent(t);
    await createAs(manager54, t, [{ category_id: t.categoryId, members: [a] }]);
    await db.query("delete from teams where tournament_id = $1", [t.id]);
    expect((await one<{ status: string }>("select status from free_agents where id = $1", [a])).status).toBe("available");
    expect(await createAs(manager54, t, [{ category_id: t.categoryId, members: [a] }])).toBe(1);
  });
});
