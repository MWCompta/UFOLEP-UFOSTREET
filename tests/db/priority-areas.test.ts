import { beforeAll, describe, expect, it } from "vitest";
import { parseFrrCsv, parseQpvGeoJson } from "../../scripts/lib/priority-areas";
import { asServiceRole, asUser, beginAsServiceRole, createUser, db, expectDenied, expectRaise, type Query } from "./harness";

// Périmètres fictifs (océan Indien, loin de toute donnée réelle) chargés par les
// mêmes fonctions que scripts/load-priority-areas.ts.
const square = (x0: number, y0: number, x1: number, y1: number) => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
  [x0, y0],
];

const geojson = {
  type: "FeatureCollection",
  features: [
    {
      // Carré 70..71 × -30..-29 percé d'un trou 70.4..70.6 × -29.6..-29.4.
      type: "Feature",
      properties: { code_qp: "QPTEST01", lib_qp: "Quartier Test 1", insee_com: "54395" },
      geometry: { type: "Polygon", coordinates: [square(70, -30, 71, -29), square(70.4, -29.6, 70.6, -29.4)] },
    },
    {
      // Multipolygone : deux carrés disjoints.
      type: "Feature",
      properties: { code_qp: "QPTEST02", lib_qp: "Quartier Test 2", insee_com: "57463" },
      geometry: {
        type: "MultiPolygon",
        coordinates: [[square(72, -30, 72.2, -29.8)], [square(72.8, -29.2, 73, -29)]],
      },
    },
    {
      // En L : le rectangle englobant 74..75 × -30..-29 contient le coin vide 74.5..75 × -29.5..-29.
      type: "Feature",
      properties: { code_qp: "QPTEST03", lib_qp: "Quartier Test 3", insee_com: "54395" },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [74, -30],
            [75, -30],
            [75, -29.5],
            [74.5, -29.5],
            [74.5, -29],
            [74, -29],
            [74, -30],
          ],
        ],
      },
    },
  ],
};

const frrCsv = "insee_com;nom_com\n88001;Commune FRR test\n";

type Location = { in_qpv: boolean | null; qpv_code: string | null; in_frr: boolean | null };

async function locate(q: Query, lon: number | null, lat: number | null, insee: string | null): Promise<Location> {
  const rows = await q<Location>("select * from public.locate_priority_areas($1, $2, $3)", [lon, lat, insee]);
  expect(rows).toHaveLength(1);
  return rows[0];
}

const su: Query = (sql, params) => db.query(sql, params);

type Seeded = { id: string; slug: string; categoryId: string };
let manager54: string;

async function seedTournament(): Promise<Seeded> {
  const c54 = (await db.query<{ id: string }>("select id from committees where code = '54'"))[0].id;
  const programId = (await db.query<{ id: string }>("select id from programs where slug = 'ufostreet'"))[0].id;
  const seasonId = (await db.query<{ id: string }>("select id from seasons where is_current"))[0].id;
  const slug = `t-${crypto.randomUUID().slice(0, 12)}`;
  const settings = { registration: { online: true, minPlayers: 1, maxPlayers: 8, requireReferentPhone: false } };
  const [t] = await db.query<{ id: string }>(
    `insert into tournaments (committee_id, program_id, season_id, slug, name, event_type,
       starts_on, ends_on, settings, finals, status)
     values ($1, $2, $3, $4, 'Tournoi QPV', 'rdv', '2027-04-10', '2027-04-10', $5, '{"mode":"final"}', 'registration_open')
     returning id`,
    [c54, programId, seasonId, slug, JSON.stringify(settings)],
  );
  const [c] = await db.query<{ id: string }>(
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
    ...over,
  };
}

async function submit(q: Query, t: Seeded, players: unknown[]): Promise<string> {
  const team = {
    category_id: t.categoryId,
    name: `Équipe ${crypto.randomUUID().slice(0, 8)}`,
    referent_name: "Sam Durand",
    referent_email: "sam@example.org",
    consent_attestation: true,
  };
  const rows = await q<{ r: { team_id: string } }>("select public.submit_team_registration($1, $2, $3, $4) r", [
    t.slug,
    crypto.randomUUID(),
    JSON.stringify(team),
    JSON.stringify(players),
  ]);
  return rows[0].r.team_id;
}

type PlayerGeo = {
  first_name: string;
  longitude: number | null;
  latitude: number | null;
  insee_code: string | null;
  in_qpv: boolean | null;
  qpv_code: string | null;
  in_frr: boolean | null;
};
const GEO = "select first_name, longitude, latitude, insee_code, in_qpv, qpv_code, in_frr from players";

beforeAll(async () => {
  for (const r of parseQpvGeoJson(geojson)) {
    await db.query(
      `insert into qpv_areas (code, name, commune_insee, min_lon, min_lat, max_lon, max_lat, rings)
       values ($1, $2, $3, $4, $5, $6, $7, $8)
       on conflict (code) do update set rings = excluded.rings, min_lon = excluded.min_lon, min_lat = excluded.min_lat,
         max_lon = excluded.max_lon, max_lat = excluded.max_lat`,
      [r.code, r.name, r.commune_insee, r.min_lon, r.min_lat, r.max_lon, r.max_lat, JSON.stringify(r.rings)],
    );
  }
  for (const r of parseFrrCsv(frrCsv)) {
    await db.query("insert into frr_communes (insee_code, name) values ($1, $2) on conflict do nothing", [
      r.insee_code,
      r.name,
    ]);
  }
  manager54 = await createUser();
  await db.query(
    `insert into role_assignments (user_id, role, committee_id)
     select $1, 'tournament_manager', id from committees where code = '54'`,
    [manager54],
  );
});

describe("locate_priority_areas", () => {
  it("point à l'intérieur d'un quartier → in_qpv vrai et code", async () => {
    expect(await locate(su, 70.1, -29.9, null)).toEqual({ in_qpv: true, qpv_code: "QPTEST01", in_frr: null });
  });

  it("point dans un trou (anneau intérieur) → faux", async () => {
    expect(await locate(su, 70.5, -29.5, null)).toEqual({ in_qpv: false, qpv_code: null, in_frr: null });
  });

  it("multipolygone : le second polygone compte aussi", async () => {
    expect((await locate(su, 72.9, -29.1, null)).qpv_code).toBe("QPTEST02");
    expect((await locate(su, 72.5, -29.5, null)).in_qpv).toBe(false);
  });

  it("dans le rectangle englobant mais hors du polygone → faux", async () => {
    expect((await locate(su, 74.8, -29.2, null)).in_qpv).toBe(false);
    expect((await locate(su, 74.2, -29.2, null)).qpv_code).toBe("QPTEST03");
  });

  it("point hors de tout rectangle → faux", async () => {
    expect(await locate(su, 2.35, 48.85, null)).toEqual({ in_qpv: false, qpv_code: null, in_frr: null });
  });

  it("coordonnées nulles → in_qpv inconnu (null)", async () => {
    expect((await locate(su, null, null, null)).in_qpv).toBeNull();
    expect((await locate(su, 70.1, null, null)).in_qpv).toBeNull();
  });

  it("commune FRR → in_frr vrai ; commune absente → faux ; code nul → null", async () => {
    expect((await locate(su, null, null, "88001")).in_frr).toBe(true);
    expect((await locate(su, null, null, "54395")).in_frr).toBe(false);
    expect((await locate(su, null, null, null)).in_frr).toBeNull();
  });

  it("utilisateur connecté : lecture et appel permis ; anon : refusés", async () => {
    const user = await createUser();
    expect((await asUser(user, (q) => locate(q, 70.1, -29.9, "88001"))).in_frr).toBe(true);
    await asUser(user, async (q) => {
      expect((await q("select code from qpv_areas where code = 'QPTEST01'")).length).toBe(1);
      expect((await q("select insee_code from frr_communes where insee_code = '88001'")).length).toBe(1);
    });
    await expectDenied(asUser(user, (q) => q("delete from qpv_areas")));
    await expectDenied(asUser(user, (q) => q("insert into frr_communes (insee_code) values ('99999')")));
    await expectDenied(asUser(null, (q) => q("select code from qpv_areas")));
    await expectDenied(asUser(null, (q) => q("select insee_code from frr_communes")));
    await expectDenied(asUser(null, (q) => locate(q, 70.1, -29.9, null)));
  });
});

describe("inscription : QPV / ZRR déterminés depuis l'adresse", () => {
  it("avec coordonnées → colonnes renseignées ; sans → inconnues (null)", async () => {
    const t = await seedTournament();
    const teamId = await asServiceRole(async (q) => {
      const id = await submit(q, t, [
        player({ first_name: "Qpv", longitude: 70.1, latitude: -29.9, insee_code: "54395" }),
        player({ first_name: "Frr", longitude: 2.35, latitude: 48.85, insee_code: "88001" }),
        player({ first_name: "Sans" }),
        player({ first_name: "Moitie", longitude: 70.1, latitude: null, insee_code: null }),
      ]);
      const rows = await q<PlayerGeo>(`${GEO} where team_id = $1 order by first_name`, [id]);
      expect(rows).toEqual([
        { first_name: "Frr", longitude: 2.35, latitude: 48.85, insee_code: "88001", in_qpv: false, qpv_code: null, in_frr: true },
        { first_name: "Moitie", longitude: null, latitude: null, insee_code: null, in_qpv: null, qpv_code: null, in_frr: null },
        { first_name: "Qpv", longitude: 70.1, latitude: -29.9, insee_code: "54395", in_qpv: true, qpv_code: "QPTEST01", in_frr: false },
        { first_name: "Sans", longitude: null, latitude: null, insee_code: null, in_qpv: null, qpv_code: null, in_frr: null },
      ]);
      return id;
    });
    expect(teamId).toBeTruthy();
  });

  it("coordonnées ou code INSEE invalides → INVALID_PLAYER", async () => {
    const t = await seedTournament();
    for (const bad of [
      { longitude: 181, latitude: 48 },
      { longitude: 6, latitude: -91 },
      { longitude: "6.1", latitude: 48 },
      { insee_code: "5439" },
      { insee_code: "ABCDE" },
      { insee_code: 54395 },
    ]) {
      await expectRaise(asServiceRole((q) => submit(q, t, [player(bad)])), "INVALID_PLAYER");
    }
    // Corse : codes 2A / 2B acceptés.
    await asServiceRole(async (q) => {
      const id = await submit(q, t, [player({ insee_code: "2A004" })]);
      expect(await q(`select insee_code, in_frr from players where team_id = $1`, [id])).toEqual([
        { insee_code: "2A004", in_frr: false },
      ]);
    });
  });

  it("anon ne lit pas les colonnes de localisation des joueur·ses", async () => {
    await expectDenied(asUser(null, (q) => q("select in_qpv, qpv_code, in_frr, latitude from players")));
  });
});

describe("correction de l'adresse par le chargé", () => {
  async function seededPlayer(): Promise<string> {
    const t = await seedTournament();
    const teamId = await submitAndCommit(t);
    return (await db.query<{ id: string }>("select id from players where team_id = $1", [teamId]))[0].id;
  }

  async function submitAndCommit(t: Seeded): Promise<string> {
    const tx = await beginAsServiceRole();
    try {
      const id = await submit(tx.q, t, [player({ longitude: 70.1, latitude: -29.9, insee_code: "88001" })]);
      await tx.commit();
      return id;
    } finally {
      await tx.rollback();
    }
  }

  it("adresse saisie à la main (sans coordonnées) → localisation remise à inconnu", async () => {
    const id = await seededPlayer();
    await asUser(manager54, async (q) => {
      await q("update players set street = 'rue Neuve', city = 'Metz' where id = $1", [id]);
      expect(await q(`${GEO} where id = $1`, [id])).toEqual([
        { first_name: "Lina", longitude: null, latitude: null, insee_code: null, in_qpv: null, qpv_code: null, in_frr: null },
      ]);
    });
  });

  it("adresse saisie à la main → identifiant BAN effacé ; nouvel identifiant BAN fourni → conservé avec la localisation", async () => {
    const id = await seededPlayer();
    await db.query("update players set ban_id = 'ban-ancien' where id = $1", [id]);
    await db.query("update players set street = 'rue Neuve', city = 'Metz' where id = $1", [id]);
    expect(await db.query("select ban_id, longitude, insee_code from players where id = $1", [id])).toEqual([
      { ban_id: null, longitude: null, insee_code: null },
    ]);
    // Adresse BAN fournie : l'identifiant change (non nul) sans nouvelles coordonnées → pas de remise à inconnu.
    await db.query("update players set longitude = 70.1, latitude = -29.9, insee_code = '88001' where id = $1", [id]);
    await db.query("update players set street = 'rue Verte', ban_id = 'ban-nouveau' where id = $1", [id]);
    expect(await db.query("select ban_id, longitude, insee_code from players where id = $1", [id])).toEqual([
      { ban_id: "ban-nouveau", longitude: 70.1, insee_code: "88001" },
    ]);
  });

  it("adresse corrigée avec coordonnées → localisation recalculée", async () => {
    const id = await seededPlayer();
    await asUser(manager54, async (q) => {
      await q(
        "update players set street = 'rue Neuve', longitude = 72.9, latitude = -29.1, insee_code = '54395' where id = $1",
        [id],
      );
      expect(await q(`${GEO} where id = $1`, [id])).toEqual([
        { first_name: "Lina", longitude: 72.9, latitude: -29.1, insee_code: "54395", in_qpv: true, qpv_code: "QPTEST02", in_frr: false },
      ]);
    });
  });

  it("autre correction (nom) → localisation inchangée", async () => {
    const id = await seededPlayer();
    await asUser(manager54, async (q) => {
      await q("update players set last_name = 'Durand' where id = $1", [id]);
      const [row] = await q<PlayerGeo>(`${GEO} where id = $1`, [id]);
      expect(row).toMatchObject({ in_qpv: true, qpv_code: "QPTEST01", in_frr: true });
    });
  });

  it("le chargé ne modifie pas directement in_qpv / qpv_code / in_frr", async () => {
    const id = await seededPlayer();
    for (const sql of [
      "update players set in_qpv = false where id = $1",
      "update players set qpv_code = 'X' where id = $1",
      "update players set in_frr = false where id = $1",
    ]) {
      await expectDenied(asUser(manager54, (q) => q(sql, [id])));
    }
  });
});
