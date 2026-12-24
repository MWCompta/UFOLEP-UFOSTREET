import { beforeAll, describe, expect, it } from "vitest";
import { asUser, beginAsUser, createUser, db, expectDenied, expectRaise } from "./harness";

type Seeded = { id: string; categoryId: string };
let manager54: string;
let manager57: string;

async function seedTournament(status = "registration_open"): Promise<Seeded> {
  const c54 = (await db.query<{ id: string }>("select id from committees where code = '54'"))[0].id;
  const programId = (await db.query<{ id: string }>("select id from programs where slug = 'ufostreet'"))[0].id;
  const seasonId = (await db.query<{ id: string }>("select id from seasons where is_current"))[0].id;
  const slug = `t-${crypto.randomUUID().slice(0, 12)}`;
  const settings = { registration: { online: true, minPlayers: 1, maxPlayers: 8, requireReferentPhone: false } };
  const [t] = await db.query<{ id: string }>(
    `insert into tournaments (committee_id, program_id, season_id, slug, name, event_type,
       starts_on, ends_on, settings, finals, status)
     values ($1, $2, $3, $4, 'Tournoi import', 'rdv', '2027-04-10', '2027-04-10', $5, '{"mode":"final"}', $6)
     returning id`,
    [c54, programId, seasonId, slug, JSON.stringify(settings), status === "archived" ? "finished" : status],
  );
  const [c] = await db.query<{ id: string }>(
    "insert into tournament_categories (tournament_id, label) values ($1, '11-14 ans') returning id",
    [t.id],
  );
  // Archivé (module 6c) : plus rien ne s'y ajoute, on archive après la mise en place.
  if (status === "archived") await db.query("update tournaments set status = 'archived' where id = $1", [t.id]);
  return { id: t.id, categoryId: c.id };
}

function item(t: Seeded, name: string, players: Record<string, unknown>[] = [{}]) {
  return {
    team: {
      category_id: t.categoryId,
      name,
      organization: "MJC",
      referent_name: "Sam Durand",
      referent_email: "sam@example.org",
      consent_attestation: true,
    },
    players: players.map((p) => ({
      last_name: "Martin",
      first_name: "Lina",
      birth_date: "2014-05-12",
      street: "rue des Lilas",
      postal_code: "54000",
      city: "Nancy",
      parental_consent: true,
      image_consent: true,
      ...p,
    })),
  };
}

// Transaction validée en cas de succès (les tests relisent les équipes), annulée sinon.
type ImportOutcome = { created: number; skipped: string[] };
async function importAs(user: string, t: Seeded, teams: unknown[]): Promise<ImportOutcome> {
  const tx = await beginAsUser(user);
  try {
    const rows = await tx.q<{ r: ImportOutcome }>("select public.import_teams($1, $2) r", [t.id, JSON.stringify(teams)]);
    await tx.commit();
    return rows[0].r;
  } catch (err) {
    await tx.rollback();
    throw err;
  }
}

const names = async (t: Seeded) =>
  (await db.query<{ name: string }>("select name from teams where tournament_id = $1 order by name", [t.id])).map((r) => r.name);

// Quartier de test (carré) loin de ceux des autres fichiers de tests.
const QPV_LON = 80.1;
const QPV_LAT = -19.9;

beforeAll(async () => {
  await db.query(
    `insert into qpv_areas (code, name, commune_insee, min_lon, min_lat, max_lon, max_lat, rings)
     values ('QPIMPORT1', 'Quartier import', '54395', 80, -20, 80.2, -19.8, $1)
     on conflict (code) do nothing`,
    [JSON.stringify([[[[80, -20], [80.2, -20], [80.2, -19.8], [80, -19.8], [80, -20]]]])],
  );
  manager54 = await createUser();
  manager57 = await createUser();
  await db.query(
    `insert into role_assignments (user_id, role, committee_id)
     select $1, 'tournament_manager', id from committees where code = '54'`,
    [manager54],
  );
  await db.query(
    `insert into role_assignments (user_id, role, committee_id)
     select $1, 'tournament_manager', id from committees where code = '57'`,
    [manager57],
  );
});

describe("import_teams", () => {
  it("crée les équipes confirmées, numérotées, via « import », attestation horodatée", async () => {
    const t = await seedTournament();
    expect((await importAs(manager54, t, [item(t, "Lions", [{}, { first_name: "Léo" }]), item(t, "Ours")])).created).toBe(2);
    const rows = await db.query<{ name: string; status: string; registered_via: string; number: number; attested: boolean; n: number }>(
      `select tm.name, tm.status, tm.registered_via, tm.number, tm.consent_attested_at is not null attested,
         (select count(*)::int from players p where p.team_id = tm.id) n
       from teams tm where tm.tournament_id = $1 order by tm.name`,
      [t.id],
    );
    expect(rows).toEqual([
      { name: "Lions", status: "confirmed", registered_via: "import", number: 1, attested: true, n: 2 },
      { name: "Ours", status: "confirmed", registered_via: "import", number: 2, attested: true, n: 1 },
    ]);
    const players = await db.query<{ in_qpv: boolean | null; in_frr: boolean | null }>(
      "select in_qpv, in_frr from players p join teams tm on tm.id = p.team_id where tm.tournament_id = $1",
      [t.id],
    );
    expect(players.every((p) => p.in_qpv === null && p.in_frr === null)).toBe(true);
  });

  it("tout ou rien : une équipe invalide n'en crée aucune ; le message porte code et nom", async () => {
    const t = await seedTournament();
    await expectRaise(
      importAs(manager54, t, [item(t, "Valide"), item(t, "Cassée", [{ birth_date: "pas une date" }])]),
      "INVALID_PLAYER|Cassée",
    );
    expect(await names(t)).toEqual([]);
    await expectRaise(
      importAs(manager54, t, [item(t, "Valide"), item(t, "Mineure", [{ parental_consent: false }])]),
      "PARENTAL_CONSENT_REQUIRED|Mineure",
    );
    expect(await names(t)).toEqual([]);
  });

  it("rejouer le même fichier ne crée pas de doublon", async () => {
    const t = await seedTournament();
    const file = [item(t, "Lions"), item(t, "Ours")];
    expect(await importAs(manager54, t, file)).toEqual({ created: 2, skipped: [] });
    expect(await importAs(manager54, t, [...file, item(t, "Loups")])).toEqual({ created: 1, skipped: ["Lions", "Ours"] });
    expect(await names(t)).toEqual(["Lions", "Loups", "Ours"]);
  });

  it("nom répété dans l'envoi ou pris par une inscription en ligne → TEAM_NAME_TAKEN, rien créé", async () => {
    const t = await seedTournament();
    await expectRaise(importAs(manager54, t, [item(t, "Lions"), item(t, "LIONS")]), "TEAM_NAME_TAKEN|LIONS");
    expect(await names(t)).toEqual([]);
    const slug = (await db.query<{ slug: string }>("select slug from tournaments where id = $1", [t.id]))[0].slug;
    const online = item(t, "Pris");
    await db.query("select public.submit_team_registration($1, $2, $3, $4)", [
      slug,
      crypto.randomUUID(),
      JSON.stringify(online.team),
      JSON.stringify(online.players),
    ]);
    await expectRaise(importAs(manager54, t, [item(t, "Nouvelle"), item(t, "pris")]), "TEAM_NAME_TAKEN|pris");
    expect(await names(t)).toEqual(["Pris"]);
  });

  it("équipe importée puis renommée : réimporter l'ancien nom est refusé, pas dupliqué", async () => {
    const t = await seedTournament();
    await importAs(manager54, t, [item(t, "Lions")]);
    await db.query("update teams set name = 'Tigres' where tournament_id = $1", [t.id]);
    // Message « TEAM_RENAMED|ancien nom », nouveau nom dans le détail de l'erreur.
    const tx = await beginAsUser(manager54);
    let caught: { message?: string; detail?: string } | null = null;
    try {
      await tx.q("select public.import_teams($1, $2)", [t.id, JSON.stringify([item(t, "Lions")])]);
    } catch (err) {
      caught = err as { message?: string; detail?: string };
    } finally {
      await tx.rollback();
    }
    expect(caught?.message).toBe("TEAM_RENAMED|Lions");
    expect(caught?.detail).toBe("Tigres");
    expect(await names(t)).toEqual(["Tigres"]);
  });

  it("la clé d'idempotence dépend d'un sel du tournoi, non calculable depuis le nom", async () => {
    const t = await seedTournament();
    await importAs(manager54, t, [item(t, "Lions")]);
    const guess = (await db.query<{ k: string }>("select md5('import:' || $1::text || ':' || 'lions')::uuid k", [t.id]))[0].k;
    const real = (await db.query<{ k: string }>("select idempotency_key k from teams where tournament_id = $1", [t.id]))[0].k;
    expect(real).not.toBe(guess);
    await expectDenied(asUser(manager54, (q) => q("select salt from tournament_import_salts")));
  });

  it("clé dérivée déjà portée par une équipe non importée → TEAM_NAME_TAKEN", async () => {
    const t = await seedTournament();
    await db.query("insert into tournament_import_salts (tournament_id) values ($1)", [t.id]);
    const key = (
      await db.query<{ k: string }>(
        "select md5('import:' || salt::text || ':' || 'lions')::uuid k from tournament_import_salts where tournament_id = $1",
        [t.id],
      )
    )[0].k;
    const online = item(t, "Lions");
    const slug = (await db.query<{ slug: string }>("select slug from tournaments where id = $1", [t.id]))[0].slug;
    await db.query("select public.submit_team_registration($1, $2, $3, $4)", [
      slug,
      key,
      JSON.stringify(online.team),
      JSON.stringify(online.players),
    ]);
    await expectRaise(importAs(manager54, t, [item(t, "Lions")]), "TEAM_NAME_TAKEN|Lions");
    expect(await names(t)).toEqual(["Lions"]);
    expect((await db.query<{ v: string }>("select registered_via v from teams where tournament_id = $1", [t.id]))[0].v).toBe("online");
  });

  it("refuse hors chargé du comité, anonyme, brouillon, terminé et plus de 200 équipes", async () => {
    const t = await seedTournament();
    await expectRaise(importAs(manager57, t, [item(t, "Lions")]), "FORBIDDEN");
    await expectDenied(asUser(null, (q) => q("select public.import_teams($1, '[]')", [t.id])));
    for (const status of ["draft", "finished", "archived"]) {
      const closed = await seedTournament(status);
      await expectRaise(importAs(manager54, closed, [item(closed, "Lions")]), "REGISTRATION_CLOSED");
    }
    const many = Array.from({ length: 201 }, (_, i) => item(t, `Équipe ${i}`));
    await expectRaise(importAs(manager54, t, many), "TOO_MANY_TEAMS");
    expect(await names(t)).toEqual([]);
  });

  it("accepte un tournoi en cours ou inscriptions fermées", async () => {
    for (const status of ["registration_closed", "in_progress"]) {
      const t = await seedTournament(status);
      expect((await importAs(manager54, t, [item(t, "Lions")])).created).toBe(1);
    }
  });

  it("attestation absente → CONSENT_ATTESTATION_REQUIRED avec le nom de l'équipe", async () => {
    const t = await seedTournament();
    const bad = item(t, "Sans");
    (bad.team as Record<string, unknown>).consent_attestation = false;
    await expectRaise(importAs(manager54, t, [bad]), "CONSENT_ATTESTATION_REQUIRED|Sans");
  });

  it("coordonnées fournies → QPV calculé comme à l'inscription en ligne ; sans coordonnées → inconnu", async () => {
    const t = await seedTournament();
    await importAs(manager54, t, [
      item(t, "Localisés", [
        { first_name: "Dedans", longitude: QPV_LON, latitude: QPV_LAT, insee_code: "54395" },
        { first_name: "Dehors", longitude: 2.35, latitude: 48.85, insee_code: "54395" },
        { first_name: "Inconnu" },
      ]),
    ]);
    const rows = await db.query<{ first_name: string; in_qpv: boolean | null; qpv_code: string | null }>(
      `select p.first_name, p.in_qpv, p.qpv_code from players p join teams tm on tm.id = p.team_id
       where tm.tournament_id = $1 order by p.first_name`,
      [t.id],
    );
    expect(rows).toEqual([
      { first_name: "Dedans", in_qpv: true, qpv_code: "QPIMPORT1" },
      { first_name: "Dehors", in_qpv: false, qpv_code: null },
      { first_name: "Inconnu", in_qpv: null, qpv_code: null },
    ]);
  });

  it("référent·e obligatoire pour une équipe importée, en ligne ou sur place (contrainte et RPC)", async () => {
    const t = await seedTournament();
    const noReferent = item(t, "Sans référent");
    delete (noReferent.team as Record<string, unknown>).referent_name;
    delete (noReferent.team as Record<string, unknown>).referent_email;
    await expectRaise(importAs(manager54, t, [noReferent]), "INVALID_TEAM|Sans référent");
    for (const via of ["online", "onsite", "import"]) {
      await expect(
        db.query(
          "insert into teams (tournament_id, category_id, name, registered_via) values ($1, $2, $3, $4)",
          [t.id, t.categoryId, `Sans ${via}`, via],
        ),
      ).rejects.toThrow(/teams_referent_required_check/);
    }
    await db.query(
      "insert into teams (tournament_id, category_id, name, registered_via) values ($1, $2, 'Libre', 'free_agents')",
      [t.id, t.categoryId],
    );
  });
});
