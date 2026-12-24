import { beforeAll, describe, expect, it } from "vitest";
import { beginAsUser, createUser, db, expectDenied, expectRaise } from "./harness";

// Identité des personnes et tableau de bord de saison (migration 20261228002200_season, spec
// module 6c § 6.3) : clé nom + prénom + date de naissance normalisés, liens « même personne »
// transitifs, totaux de saison (participation sur les tournois terminés ou archivés seulement).

type Fixtures = {
  c54: string;
  c57: string;
  programId: string;
  manager54: string;
  committeeManager54: string;
  architect: string;
  outsider: string;
};

let f: Fixtures;

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<T>(sql, params))[0];
}

async function callAs<T>(userId: string | null, sql: string, params: unknown[] = []): Promise<T[]> {
  const tx = await beginAsUser(userId);
  try {
    const rows = await tx.q<T>(sql, params);
    await tx.commit();
    return rows;
  } finally {
    await tx.rollback();
  }
}

type Row = Record<string, unknown> & { tournamentId: string };
type SeasonStats = {
  tournaments: { total: number; byStatus: Record<string, number> };
  participation: Record<string, unknown>;
  loyalty: { distinctPersons: number; returningPersons: number };
  rows: Row[];
  cities: { city: string; postalCode: string; players: number }[];
};

const SEASON = "select public.season_stats($1, $2) r";
const seasonStats = async (userId: string | null, seasonId: string, committeeId: string | null) =>
  (await callAs<{ r: SeasonStats }>(userId, SEASON, [seasonId, committeeId]))[0].r;

const newSeason = async () =>
  (
    await one<{ id: string }>(
      "insert into seasons (label, starts_on, ends_on) values ($1, '2040-09-01', '2041-08-31') returning id",
      [`S-${crypto.randomUUID().slice(0, 8)}`],
    )
  ).id;

type P = {
  last: string;
  first: string;
  birth: string;
  gender: string | null;
  city: string;
  postal: string;
  affiliation: string;
  qpv?: boolean;
  frr?: boolean;
  image?: boolean;
};
type T = { status: string; via: string; players: P[] };

/** Tournoi de la saison : une catégorie, ses équipes et joueur·ses ; archivé en dernier. */
async function tournament(o: {
  season: string;
  committee?: string;
  status: string;
  startsOn: string;
  name?: string;
  nationalQualifier?: boolean;
  teams?: T[];
}): Promise<{ id: string; players: string[] }> {
  const settings: Record<string, unknown> = {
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
    },
  };
  if (o.nationalQualifier !== undefined) settings.nationalQualifier = o.nationalQualifier;
  const t = await one<{ id: string }>(
    `insert into tournaments (committee_id, program_id, season_id, slug, name, event_type,
       starts_on, ends_on, settings, finals, status)
     values ($1, $2, $3, $4, $5, 'rdv', $6, $6, $7, '{"mode":"final"}', $8)
     returning id`,
    [
      o.committee ?? f.c54,
      f.programId,
      o.season,
      `se-${crypto.randomUUID().slice(0, 12)}`,
      o.name ?? "Tournoi saison",
      o.startsOn,
      JSON.stringify(settings),
      o.status === "archived" ? "finished" : o.status,
    ],
  );
  const category = (
    await one<{ id: string }>(
      "insert into tournament_categories (tournament_id, label, sort_order) values ($1, 'Mixte', 0) returning id",
      [t.id],
    )
  ).id;
  const players: string[] = [];
  let number = 0;
  for (const team of o.teams ?? []) {
    const tm = await one<{ id: string }>(
      `insert into teams (tournament_id, category_id, number, name, referent_name, referent_email, status, registered_via)
       values ($1, $2, $3, $4, 'Sam Durand', 'sam@example.org', $5, $6) returning id`,
      [t.id, category, ++number, `Equipe ${number}`, team.status, team.via],
    );
    for (const p of team.players) {
      const row = await one<{ id: string }>(
        `insert into players (team_id, last_name, first_name, birth_date, gender, street, postal_code, city,
           parental_consent, image_consent, affiliation, licence_number, in_qpv, in_frr)
         values ($1, $2, $3, $4, $5, '1 rue Cachee', $6, $7, true, $8, $9, $10, $11, $12) returning id`,
        [
          tm.id,
          p.last,
          p.first,
          p.birth,
          p.gender,
          p.postal,
          p.city,
          p.image ?? true,
          p.affiliation,
          p.affiliation === "licence" || p.affiliation === "ufopass" ? "54-123" : null,
          p.qpv ?? false,
          p.frr ?? false,
        ],
      );
      players.push(row.id);
    }
  }
  if (o.status === "archived") await db.query("update tournaments set status = 'archived' where id = $1", [t.id]);
  return { id: t.id, players };
}

// Personnes du jeu de test (âges au 10/10/2040 et au 14/11/2040).
const X1: P = {
  last: "Martin-Durand",
  first: "Élodie",
  birth: "2027-05-05",
  gender: "F",
  city: "Nancy",
  postal: "54000",
  affiliation: "licence",
  qpv: true,
};
const X2: P = { ...X1, last: "martin  durand", first: "elodie", city: "nancy ", postal: "54000" };
const PAUL: P = {
  last: "Lefortnom",
  first: "Paulsecret",
  birth: "2028-02-02",
  gender: "M",
  city: "Metz",
  postal: "57000",
  affiliation: "ufopass",
  frr: true,
  image: false,
};
const Y1: P = {
  last: "Forfaitnom",
  first: "Yanissecret",
  birth: "2026-01-01",
  gender: "M",
  city: "Nancy",
  postal: "54000",
  affiliation: "none",
};
const Y2: P = { ...Y1, city: "Toul", postal: "54200", affiliation: "tipo" };
const Q: P = {
  last: "Absentnom",
  first: "Quentinsecret",
  birth: "2024-07-07",
  gender: "M",
  city: "Nancy",
  postal: "54000",
  affiliation: "none",
};
const OUT: P = {
  last: "Horsnom",
  first: "Horssecret",
  birth: "2027-01-01",
  gender: "F",
  city: "Zville",
  postal: "99000",
  affiliation: "licence",
};
const OPEN: P = {
  last: "Ouvertnom",
  first: "Ouvertsecret",
  birth: "2027-03-03",
  gender: "F",
  city: "Nancy",
  postal: "54000",
  affiliation: "ufopass",
};
const SECRETS = [
  "Martin",
  "martin",
  "lodie",
  "Lefortnom",
  "Paulsecret",
  "Forfaitnom",
  "Yanissecret",
  "Absentnom",
  "Quentinsecret",
  "Horsnom",
  "Ouvertnom",
  "Sam Durand",
  "sam@example.org",
  "rue Cachee",
  "2027-05-05",
  "2028-02-02",
  "2026-01-01",
  "2024-07-07",
  "2027-01-01",
  "2027-03-03",
];

beforeAll(async () => {
  const c54 = (await one<{ id: string }>("select id from committees where code = '54'")).id;
  const c57 = (await one<{ id: string }>("select id from committees where code = '57'")).id;
  const programId = (await one<{ id: string }>("select id from programs where slug = 'ufostreet'")).id;
  const manager54 = await createUser();
  await db.query("insert into role_assignments (user_id, role, committee_id) values ($1, 'tournament_manager', $2)", [
    manager54,
    c54,
  ]);
  const committeeManager54 = await createUser();
  await db.query("insert into role_assignments (user_id, role, committee_id) values ($1, 'committee_manager', $2)", [
    committeeManager54,
    c54,
  ]);
  const architect = await createUser();
  await db.query("insert into role_assignments (user_id, role) values ($1, 'architect')", [architect]);
  const outsider = await createUser();
  f = { c54, c57, programId, manager54, committeeManager54, architect, outsider };
});

describe("identité des personnes", () => {
  it("clé normalisée : majuscules, accents, tirets, apostrophes et espaces", async () => {
    const r = await one<{ a: string; b: string; c: string; k: string }>(
      `select public._person_name_key('Élodie Martin-Durand') a, public._person_name_key('  elodie  martin durand ') b,
         public._person_name_key('N''Diaye’Sow') c, public._person_key('Martin-Durand', 'Élodie', '2027-05-05') k`,
    );
    expect(r.a).toBe("elodie martin durand");
    expect(r.b).toBe(r.a);
    expect(r.c).toBe("n diaye sow");
    expect(r.k).toBe("martin durand|elodie|2027-05-05");
    // ʼ (U+02BC), ‐ (U+2010), – (U+2013), — (U+2014), espace insécable (U+00A0).
    const u = await db.query<{ k: string }>("select public._person_name_key(x) k from unnest($1::text[]) x", [
      ["N\u02BCDiaye", "Martin\u2010Durand", "Martin\u2013Durand", "Martin\u2014Durand", "Martin\u00A0Durand"],
    ]);
    expect(u.map((x) => x.k)).toEqual(["n diaye", "martin durand", "martin durand", "martin durand", "martin durand"]);
  });

  it("lien « même personne » transitif ; « différentes » ne réunit pas", async () => {
    const season = await newSeason();
    const base = { birth: "2027-05-05", gender: "F", city: "Nancy", postal: "54000", affiliation: "none" };
    const t = await tournament({
      season,
      status: "registration_open",
      startsOn: "2040-10-10",
      teams: [
        {
          status: "confirmed",
          via: "online",
          players: [
            { ...base, last: "Lien-Un", first: "A" },
            { ...base, last: "Liendeux", first: "B" },
            { ...base, last: "Lientrois", first: "C" },
            { ...base, last: "Lienquatre", first: "D" },
            { ...base, last: "lien  un", first: "a" },
          ],
        },
      ],
    });
    const [a, b, c, d, a2] = t.players;
    const link = (x: string, y: string, same: boolean) =>
      db.query(
        "insert into person_links (player_a, player_b, same) values (least($1::uuid, $2::uuid), greatest($1::uuid, $2::uuid), $3)",
        [x, y, same],
      );
    await link(a, b, true);
    await link(b, c, true);
    await link(c, d, false);
    const rows = await db.query<{ player_id: string; person_id: string }>(
      "select player_id, person_id from public._person_ids($1)",
      [t.players],
    );
    const id = Object.fromEntries(rows.map((r) => [r.player_id, r.person_id]));
    expect(rows).toHaveLength(5);
    expect(id[a]).toBe(id[b]);
    expect(id[b]).toBe(id[c]);
    expect(id[a2]).toBe(id[a]);
    expect(id[d]).not.toBe(id[a]);
    // Plus petite clé de la composante.
    expect(id[a]).toBe("lien un|a|2027-05-05");
    expect(id[d]).toBe("lienquatre|d|2027-05-05");
    // Un seul joueur demandé : la composante passe par les liens même hors liste.
    const solo = await db.query<{ person_id: string }>("select person_id from public._person_ids($1)", [[c]]);
    expect(solo).toEqual([{ person_id: "lien un|a|2027-05-05" }]);
  });

  it("person_links : lecture architecte seulement, aucune écriture directe", async () => {
    await expectDenied(
      callAs(
        f.manager54,
        "insert into person_links (player_a, player_b, same) values (gen_random_uuid(), gen_random_uuid(), true)",
      ),
    );
    await expectDenied(callAs(null, "select * from person_links"));
    const season = await newSeason();
    const base = { birth: "2027-05-05", gender: "F", city: "Nancy", postal: "54000", affiliation: "none" };
    const t = await tournament({
      season,
      status: "registration_open",
      startsOn: "2040-10-10",
      teams: [
        {
          status: "confirmed",
          via: "online",
          players: [
            { ...base, last: "Rlsun", first: "A" },
            { ...base, last: "Rlsdeux", first: "B" },
          ],
        },
      ],
    });
    await db.query(
      "insert into person_links (player_a, player_b, same) values (least($1::uuid, $2::uuid), greatest($1::uuid, $2::uuid), false)",
      t.players,
    );
    const rows = await db.query<{ n: number }>("select count(*)::int n from person_links");
    const total = rows[0].n;
    expect(total).toBeGreaterThan(0);
    expect(await callAs(f.manager54, "select * from person_links")).toHaveLength(0);
    expect(await callAs(f.architect, "select * from person_links")).toHaveLength(total);
  });

  it("écriture d'un·e joueur·se par le·la chargé·e (index de la clé recalculé)", async () => {
    const season = await newSeason();
    const base = { birth: "2027-01-01", gender: null, city: "Nancy", postal: "54000", affiliation: "none" };
    const t = await tournament({
      season,
      status: "registration_open",
      startsOn: "2040-10-10",
      teams: [{ status: "confirmed", via: "online", players: [{ ...base, last: "Avant", first: "Par" }] }],
    });
    await callAs(f.manager54, "update players set last_name = 'Écrit' where id = $1", [t.players[0]]);
    const k = await one<{ n: number }>(
      "select count(*)::int n from players where public._person_key(last_name, first_name, birth_date) = 'ecrit|par|2027-01-01'",
    );
    expect(k.n).toBeGreaterThan(0);
  });
});

describe("season_stats", () => {
  /**
   * Saison 2040-2041 :
   * - T1 (54, terminé, 10/10/2040) : A présente en ligne (Élodie, Paul), B forfait sur place (Yanis),
   *   C refusée (hors), une en liste d'attente sans joueur·se ;
   * - T2 (54, archivé, 14/11/2040, non qualifiant) : D présente en ligne (« elodie martin durand »,
   *   Yanis), E confirmée sur place (Quentin, absente) ;
   * - T3 (54, inscriptions ouvertes, 01/03/2041) : F en attente (2 inscrit·es), G refusée ;
   * - T4 (57, terminé) et un brouillon (54).
   */
  async function seedSeason() {
    const season = await newSeason();
    const t1 = await tournament({
      season,
      status: "finished",
      startsOn: "2040-10-10",
      name: "Tournoi B",
      teams: [
        { status: "present", via: "online", players: [X1, PAUL] },
        { status: "forfeit", via: "onsite", players: [Y1] },
        { status: "rejected", via: "online", players: [OUT] },
        { status: "waitlisted", via: "online", players: [] },
      ],
    });
    const t2 = await tournament({
      season,
      status: "archived",
      startsOn: "2040-11-14",
      name: "Tournoi A",
      nationalQualifier: false,
      teams: [
        { status: "present", via: "online", players: [X2, Y2] },
        { status: "confirmed", via: "onsite", players: [Q] },
      ],
    });
    const t3 = await tournament({
      season,
      status: "registration_open",
      startsOn: "2041-03-01",
      name: "Tournoi ouvert",
      teams: [
        { status: "pending", via: "online", players: [OPEN, { ...OPEN, affiliation: "none" }] },
        { status: "rejected", via: "online", players: [OUT] },
      ],
    });
    const t4 = await tournament({
      season,
      committee: f.c57,
      status: "finished",
      startsOn: "2040-12-01",
      name: "Tournoi Moselle",
      teams: [{ status: "present", via: "online", players: [{ ...X1 }] }],
    });
    await tournament({
      season,
      status: "draft",
      startsOn: "2040-10-01",
      teams: [{ status: "confirmed", via: "online", players: [OUT] }],
    });
    return { season, t1: t1.id, t2: t2.id, t3: t3.id, t4: t4.id };
  }

  it("comité : participation sur les tournois terminés et archivés, tableau sur tous les non brouillons", async () => {
    const s = await seedSeason();
    const r = await seasonStats(f.manager54, s.season, f.c54);
    expect(r.tournaments).toEqual({
      total: 3,
      byStatus: { registration_open: 1, registration_closed: 0, in_progress: 0, finished: 1, archived: 1 },
    });
    expect(r.participation).toEqual({
      tournamentsCounted: 2,
      // counted (dénominateur des équipes mixtes) : sans la liste d'attente.
      teams: { registered: 5, present: 2, online: 3, onsite: 2, counted: 4, mixed: 2 },
      players: { participants: 6, present: 4 },
      presenceRate: 0.5,
      girls: 2,
      boys: 4,
      averageAge: 13.7,
      byYear: { lt11: 0, "11": 0, "12": 1, "13": 2, "14": 2, "15": 0, "16": 1, "17": 0, gt17: 0 },
      bands: {
        "11-14": { licence: 2, ufopass: 1, tipo: 1, none: 1 },
        "15-17": { licence: 0, ufopass: 0, tipo: 0, none: 1 },
      },
      affiliation: { licence: 2, ufopass: 1, tipo: 1, none: 2 },
      qpv: 2,
      frr: 1,
      imageConsent: 5,
    });
    // Venu·es : Élodie (T1, T2, écrite autrement), Paul (T1), Yanis (T2 ; forfait en T1 non compté).
    expect(r.loyalty).toEqual({ distinctPersons: 3, returningPersons: 1 });
    expect(r.rows).toEqual([
      {
        tournamentId: s.t1,
        name: "Tournoi B",
        committee: "Comité UFOLEP Meurthe-et-Moselle",
        startsOn: "2040-10-10",
        status: "finished",
        nationalQualifier: true,
        teams: 2,
        participants: 3,
        presenceRate: 0.5,
        girlsShare: 0.3333,
        licencesUfopass: 2,
        returningShare: 0,
      },
      {
        tournamentId: s.t2,
        name: "Tournoi A",
        committee: "Comité UFOLEP Meurthe-et-Moselle",
        startsOn: "2040-11-14",
        status: "archived",
        nationalQualifier: false,
        teams: 2,
        participants: 3,
        presenceRate: 0.5,
        girlsShare: 0.3333,
        licencesUfopass: 1,
        returningShare: 0.5,
      },
      {
        tournamentId: s.t3,
        name: "Tournoi ouvert",
        committee: "Comité UFOLEP Meurthe-et-Moselle",
        startsOn: "2041-03-01",
        status: "registration_open",
        nationalQualifier: true,
        teams: 1,
        participants: 2,
        presenceRate: null,
        girlsShare: null,
        licencesUfopass: 1,
        returningShare: null,
      },
    ]);
    expect(r.cities).toEqual([
      { city: "Nancy", postalCode: "54000", players: 4 },
      { city: "Metz", postalCode: "57000", players: 1 },
      { city: "Toul", postalCode: "54200", players: 1 },
    ]);
    const json = JSON.stringify(r);
    for (const secret of SECRETS) expect(json).not.toContain(secret);
  });

  it("vue nationale (architecte) : tous les comités ; responsable de comité sur son comité", async () => {
    const s = await seedSeason();
    const r = await seasonStats(f.architect, s.season, null);
    expect(r.tournaments.total).toBe(4);
    expect(r.participation.tournamentsCounted).toBe(3);
    expect(r.rows.map((x) => x.tournamentId)).toEqual([s.t1, s.t2, s.t4, s.t3]);
    expect(r.rows[2].committee).toBe("Comité UFOLEP Moselle");
    // Élodie en T4 (57) : déjà venue avant (T1, T2) dans la vue nationale.
    expect(r.loyalty).toEqual({ distinctPersons: 3, returningPersons: 1 });
    expect(r.rows[2].returningShare).toBe(1);
    const c = await seasonStats(f.committeeManager54, s.season, f.c54);
    expect(c.tournaments.total).toBe(3);
    const a57 = await seasonStats(f.architect, s.season, f.c57);
    expect(a57.rows.map((x) => x.tournamentId)).toEqual([s.t4]);
    expect(a57.rows[0].returningShare).toBe(0);
  });

  it("saison vide, comité sans tournoi, tournoi sans joueur·se : zéros, taux et moyenne null", async () => {
    const empty = {
      tournaments: {
        total: 0,
        byStatus: { registration_open: 0, registration_closed: 0, in_progress: 0, finished: 0, archived: 0 },
      },
      participation: {
        tournamentsCounted: 0,
        teams: { registered: 0, present: 0, online: 0, onsite: 0, counted: 0, mixed: 0 },
        players: { participants: 0, present: 0 },
        presenceRate: null,
        girls: 0,
        boys: 0,
        averageAge: null,
        byYear: { lt11: 0, "11": 0, "12": 0, "13": 0, "14": 0, "15": 0, "16": 0, "17": 0, gt17: 0 },
        bands: {
          "11-14": { licence: 0, ufopass: 0, tipo: 0, none: 0 },
          "15-17": { licence: 0, ufopass: 0, tipo: 0, none: 0 },
        },
        affiliation: { licence: 0, ufopass: 0, tipo: 0, none: 0 },
        qpv: 0,
        frr: 0,
        imageConsent: 0,
      },
      loyalty: { distinctPersons: 0, returningPersons: 0 },
      rows: [],
      cities: [],
    };
    const season = await newSeason();
    expect(await seasonStats(f.architect, season, null)).toEqual(empty);
    await tournament({ season, committee: f.c57, status: "finished", startsOn: "2040-10-10" });
    expect(await seasonStats(f.manager54, season, f.c54)).toEqual(empty);
    const t = await tournament({ season, status: "finished", startsOn: "2040-10-10", name: "Sans joueur" });
    const r = await seasonStats(f.manager54, season, f.c54);
    expect(r.participation).toEqual({ ...empty.participation, tournamentsCounted: 1 });
    expect(r.rows).toEqual([
      {
        tournamentId: t.id,
        name: "Sans joueur",
        committee: "Comité UFOLEP Meurthe-et-Moselle",
        startsOn: "2040-10-10",
        status: "finished",
        nationalQualifier: true,
        teams: 0,
        participants: 0,
        presenceRate: null,
        girlsShare: null,
        licencesUfopass: 0,
        returningShare: null,
      },
    ]);
  });

  it("revenue : seulement après un tournoi antérieur (même jour : non) ; même règle que returningShare", async () => {
    const season = await newSeason();
    const team = { status: "present", via: "online", players: [X1] };
    const a = await tournament({ season, status: "finished", startsOn: "2040-10-10", name: "Jour A", teams: [team] });
    const b = await tournament({ season, status: "finished", startsOn: "2040-10-10", name: "Jour B", teams: [team] });
    const r = await seasonStats(f.manager54, season, f.c54);
    expect(r.loyalty).toEqual({ distinctPersons: 1, returningPersons: 0 });
    expect(r.rows.map((x) => [x.tournamentId, x.returningShare])).toEqual([
      [a.id, 0],
      [b.id, 0],
    ]);
    // Équipe forfait seulement au tournoi suivant : pas revenue.
    await tournament({ season, status: "finished", startsOn: "2040-11-10", teams: [{ ...team, status: "forfeit" }] });
    expect((await seasonStats(f.manager54, season, f.c54)).loyalty).toEqual({
      distinctPersons: 1,
      returningPersons: 0,
    });
    await tournament({ season, status: "archived", startsOn: "2040-12-10", teams: [team] });
    expect((await seasonStats(f.manager54, season, f.c54)).loyalty).toEqual({
      distinctPersons: 1,
      returningPersons: 1,
    });
  });

  it("accès : autre comité, vue nationale, sans rôle → FORBIDDEN ; anon → refus", async () => {
    const season = await newSeason();
    await expectRaise(seasonStats(f.manager54, season, f.c57), "FORBIDDEN");
    await expectRaise(seasonStats(f.manager54, season, null), "FORBIDDEN");
    await expectRaise(seasonStats(f.committeeManager54, season, null), "FORBIDDEN");
    await expectRaise(seasonStats(f.outsider, season, f.c54), "FORBIDDEN");
    await expectDenied(seasonStats(null, season, f.c54));
  });

  it("droits d'exécution : season_stats aux authentifié·es seulement, fonctions internes fermées", async () => {
    const rows = await db.query<{ fn: string; anon: boolean; auth: boolean }>(
      `select p.fn, has_function_privilege('anon', p.fn, 'execute') anon,
         has_function_privilege('authenticated', p.fn, 'execute') auth
       from (values ('public.season_stats(uuid, uuid)'), ('public._person_ids(uuid[])')) p (fn)`,
    );
    expect(rows).toEqual([
      { fn: "public.season_stats(uuid, uuid)", anon: false, auth: true },
      { fn: "public._person_ids(uuid[])", anon: false, auth: false },
    ]);
  });
});
