import { beforeAll, describe, expect, it } from "vitest";
import { beginAsUser, createUser, db, expectDenied, expectRaise, waitForLockWait } from "./harness";

// Statistiques (migration 20261227001800_statistics, spec module 6b § 6.2, § 6.5) : comptes de
// participation faits par la base (totaux seulement), compteur de consultations, familles d'ateliers.

type Fixtures = {
  c54: string;
  programId: string;
  seasonId: string;
  classicActivity: string;
  manager54: string;
  architect: string;
  outsider: string;
};

type Seeded = { id: string; slug: string; catA: string; catB: string; catC: string };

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

const STATS = "select public.tournament_participation_stats($1) r";
const PUBLIC_STATS = "select public.public_participation_stats($1) r";
const RECORD = "select public.record_page_view($1)";
const VIEWS = "select public.tournament_page_views($1) r";
const FAMILIES = "select public.public_workshop_families($1) r";

const stats = async (userId: string | null, id: string) => (await callAs<{ r: Stats }>(userId, STATS, [id]))[0].r;
const publicStats = async (slug: string) =>
  (await callAs<{ r: Record<string, unknown> | null }>(null, PUBLIC_STATS, [slug]))[0].r;

type Stats = Record<string, unknown> & {
  teams: Record<string, number>;
  players: Record<string, number>;
  presenceRate: number | null;
  age: { average: number | null; byYear: Record<string, number>; bands: unknown[] };
};

// Valeurs personnelles du jeu de test : ne doivent jamais apparaître dans une réponse.
const LAST = "Zorglubnom";
const FIRST = "Prenomsecret";
const STREET = "rue Cachee";
const SECRETS = [LAST, FIRST, STREET, "Sam Durand", "sam@example.org"];

const STARTS_ON = "2030-06-15";

type P = {
  birth: string;
  gender: string | null;
  city: string;
  postal: string;
  qpv: boolean | null;
  frr: boolean | null;
  affiliation: string;
  image?: boolean;
};

/**
 * Tournoi du 15/06/2030, trois catégories (A 11-14, B 15-17, C vide) :
 * - T1 confirmée, en ligne, A, « MJC Nord » : 10 ans (F), 11 ans le jour même (M), 12 ans (X, sans image) ;
 * - T2 présente, sur place, A, « MJC Nord » : 13 ans (F), 14 ans le jour même (genre inconnu) ;
 * - T3 forfait, en ligne, B, sans structure : 15 ans (M), 16 ans (M, sans image) ;
 * - T4 présente, en ligne, B, « Club Sud » : 17 ans (F), 18 ans (F) [+ 14 ans (M) si `tenth`] ;
 * - T5 refusée (A), T6 en liste d'attente (B, en ligne), T7 en attente (A, sur place) : un·e joueur·se
 *   chacune, hors périmètre ;
 * - T8 confirmée importée (A), T9 présente formée de joueur·ses libres (B) : sans joueur·se.
 * « Nancy » et « nancy » (espace final) : une seule commune.
 */
async function seed(opts: { empty?: boolean; tenth?: boolean; status?: string } = {}): Promise<Seeded> {
  const slug = `s-${crypto.randomUUID().slice(0, 12)}`;
  const settings = {
    registration: {
      online: true, closesAt: null, maxTeams: null, waitlist: true, minPlayers: 1, maxPlayers: 8,
      requireImageConsent: false, requireAffiliation: false, requireReferentPhone: false,
    },
  };
  const t = await one<{ id: string }>(
    `insert into tournaments (committee_id, program_id, season_id, slug, name, event_type,
       starts_on, ends_on, settings, finals, status)
     values ($1, $2, $3, $4, 'Tournoi stats', 'rdv', $5, $5, $6, '{"mode":"final"}', $7)
     returning id`,
    [f.c54, f.programId, f.seasonId, slug, STARTS_ON, JSON.stringify(settings), opts.status ?? "registration_closed"],
  );
  const cat = async (label: string, order: number) =>
    (
      await one<{ id: string }>(
        "insert into tournament_categories (tournament_id, label, sort_order) values ($1, $2, $3) returning id",
        [t.id, label, order],
      )
    ).id;
  // Ordre d'insertion inverse de sort_order : le tri doit suivre sort_order.
  const catC = await cat("Vide", 2);
  const catB = await cat("15-17 ans", 1);
  const catA = await cat("11-14 ans", 0);
  const s: Seeded = { id: t.id, slug, catA, catB, catC };

  if (!opts.empty) {
    let number = 0;
    const team = async (categoryId: string, status: string, via: string, organization: string) =>
      (
        await one<{ id: string }>(
          `insert into teams (tournament_id, category_id, number, name, organization, referent_name, referent_email,
             status, registered_via)
           values ($1, $2, $3, $4, $5, 'Sam Durand', 'sam@example.org', $6, $7) returning id`,
          [t.id, categoryId, ++number, `Equipe ${number}`, organization, status, via],
        )
      ).id;
    const player = (teamId: string, p: P) =>
      db.query(
        `insert into players (team_id, last_name, first_name, birth_date, gender, street, postal_code, city,
           parental_consent, image_consent, affiliation, licence_number, in_qpv, in_frr)
         values ($1, $2, $3, $4, $5, $6, $7, $8, true, $9, $10, $11, $12, $13)`,
        [
          teamId, LAST, FIRST, p.birth, p.gender, STREET, p.postal, p.city, p.image ?? true, p.affiliation,
          p.affiliation === "licence" || p.affiliation === "ufopass" ? "54-123" : null, p.qpv, p.frr,
        ],
      );
    const t1 = await team(catA, "confirmed", "online", "MJC Nord");
    await player(t1, { birth: "2019-06-16", gender: "F", city: "Nancy", postal: "54000", qpv: true, frr: false, affiliation: "licence" });
    await player(t1, { birth: "2019-06-15", gender: "M", city: "Nancy", postal: "54000", qpv: false, frr: false, affiliation: "ufopass" });
    await player(t1, { birth: "2018-01-01", gender: "X", city: "Metz", postal: "57000", qpv: null, frr: null, affiliation: "tipo", image: false });
    const t2 = await team(catA, "present", "onsite", "MJC Nord");
    await player(t2, { birth: "2017-03-03", gender: "F", city: "nancy ", postal: "54000", qpv: true, frr: true, affiliation: "none" });
    await player(t2, { birth: "2016-06-15", gender: null, city: "Toul", postal: "54200", qpv: false, frr: true, affiliation: "licence" });
    const t3 = await team(catB, "forfeit", "online", "  ");
    await player(t3, { birth: "2015-06-15", gender: "M", city: "Luneville", postal: "54300", qpv: null, frr: false, affiliation: "licence" });
    await player(t3, { birth: "2014-01-01", gender: "M", city: "Metz", postal: "57000", qpv: false, frr: false, affiliation: "none", image: false });
    const t4 = await team(catB, "present", "online", "Club Sud");
    await player(t4, { birth: "2013-01-01", gender: "F", city: "Metz", postal: "57000", qpv: false, frr: false, affiliation: "ufopass" });
    await player(t4, { birth: "2012-01-01", gender: "F", city: "Epinal", postal: "88000", qpv: false, frr: false, affiliation: "tipo" });
    if (opts.tenth) {
      await player(t4, { birth: "2016-01-01", gender: "M", city: "Nancy", postal: "54000", qpv: false, frr: false, affiliation: "none" });
    }
    const out = { birth: "2018-01-01", gender: "M", city: "Zville", postal: "99000", qpv: true, frr: true, affiliation: "licence", image: false };
    await player(await team(catA, "rejected", "online", "Hors"), out);
    await player(await team(catB, "waitlisted", "online", "Hors"), out);
    await player(await team(catA, "pending", "onsite", "Hors"), out);
    // Importée (confirmée) et formée de joueur·ses libres (présente), sans joueur·se : comptées en ligne.
    await team(catA, "confirmed", "import", "");
    await team(catB, "present", "free_agents", "");
  }
  return s;
}

function expectNoPersonalData(value: unknown) {
  const json = JSON.stringify(value);
  for (const secret of SECRETS) expect(json).not.toContain(secret);
  for (const birth of ["2019-06-16", "2019-06-15", "2018-01-01", "2017-03-03", "2016-06-15", "2015-06-15"]) {
    expect(json).not.toContain(birth);
  }
}

beforeAll(async () => {
  const c54 = (await one<{ id: string }>("select id from committees where code = '54'")).id;
  const programId = (await one<{ id: string }>("select id from programs where slug = 'ufostreet'")).id;
  const seasonId = (await one<{ id: string }>("select id from seasons where is_current")).id;
  const classicActivity = (
    await one<{ id: string }>("select id from activities where program_id = $1 and family_id = 'classic' limit 1", [
      programId,
    ])
  ).id;
  const manager54 = await createUser();
  await db.query("insert into role_assignments (user_id, role, committee_id) values ($1, 'tournament_manager', $2)", [
    manager54,
    c54,
  ]);
  const architect = await createUser();
  await db.query("insert into role_assignments (user_id, role) values ($1, 'architect')", [architect]);
  const outsider = await createUser();
  f = { c54, programId, seasonId, classicActivity, manager54, architect, outsider };
});

describe("tournament_participation_stats", () => {
  it("totaux exacts du jeu de test (périmètre confirmées, présentes, forfaits)", async () => {
    const s = await seed();
    const r = await stats(f.manager54, s.id);
    // En ligne = toutes les voies sauf sur place (import et joueur·ses libres compris).
    expect(r.teams).toEqual({ registered: 8, confirmed: 2, present: 3, forfeit: 1, waitlisted: 1, online: 6, onsite: 2 });
    expect(r.players).toEqual({ participants: 9, present: 4, forfeit: 2, registered: 11, waitlisted: 1 });
    expect(r.presenceRate).toBe(0.5);
    expect(r.byCategory).toEqual([
      { categoryId: s.catA, label: "11-14 ans", teams: 3, players: 5 },
      { categoryId: s.catB, label: "15-17 ans", teams: 3, players: 4 },
      { categoryId: s.catC, label: "Vide", teams: 0, players: 0 },
    ]);
    expect(r.age.average).toBe(14);
    // 11 ans le jour même compté 11 (et non moins de 11) ; 10 ans la veille de ses 11 ans : lt11.
    expect(r.age.byYear).toEqual({ lt11: 1, "11": 1, "12": 1, "13": 1, "14": 1, "15": 1, "16": 1, "17": 1, gt17: 1 });
    // 11-14 : ni le 10 ans ni le 15 ans.
    expect(r.age.bands).toEqual([
      { band: "11-14", total: 4, licence: 1, ufopass: 1, tipo: 1, none: 1 },
      { band: "15-17", total: 3, licence: 1, ufopass: 1, tipo: 0, none: 1 },
    ]);
    expect(r.gender).toEqual({ F: 4, M: 3, X: 1, unknown: 1 });
    expect(r.mixedTeams).toEqual({ mixed: 1, total: 6 });
    expect(r.geography).toEqual({ qpv: 2, frr: 2, neither: 4, unknown: 2 });
    expect(r.topCities).toEqual([
      { city: "Metz", postalCode: "57000", players: 3 },
      { city: "Nancy", postalCode: "54000", players: 3 },
      { city: "Epinal", postalCode: "88000", players: 1 },
      { city: "Luneville", postalCode: "54300", players: 1 },
      { city: "Toul", postalCode: "54200", players: 1 },
    ]);
    expect(r.organizations).toEqual([
      { name: "MJC Nord", teams: 2 },
      { name: "Club Sud", teams: 1 },
    ]);
    expect(r.affiliation).toEqual({ licence: 3, ufopass: 2, tipo: 2, none: 2 });
    expect(r.threshold).toEqual({ count: 5, target: 250 });
    expect(r.image).toEqual({ playersWithout: 2, teamsConcerned: 2 });
    expectNoPersonalData(r);
  });

  it("10 communes au plus", async () => {
    const s = await seed({ empty: true });
    const tm = await one<{ id: string }>(
      `insert into teams (tournament_id, category_id, number, name, referent_name, referent_email, status, registered_via)
       values ($1, $2, 1, 'Equipe villes', 'Sam Durand', 'sam@example.org', 'confirmed', 'online') returning id`,
      [s.id, s.catA],
    );
    for (let i = 0; i < 12; i++) {
      await db.query(
        `insert into players (team_id, last_name, first_name, birth_date, street, postal_code, city, parental_consent, image_consent)
         values ($1, $2, $3, '2017-01-01', $4, $5, $6, true, true)`,
        [tm.id, LAST, FIRST, STREET, `540${String(i).padStart(2, "0")}`, `Ville ${String(i).padStart(2, "0")}`],
      );
    }
    const r = await stats(f.manager54, s.id);
    expect((r.topCities as unknown[]).length).toBe(10);
    expect((r.topCities as { city: string }[])[0].city).toBe("Ville 00");
  });

  it("tournoi vide : zéros, taux de présence et âge moyen null", async () => {
    const s = await seed({ empty: true });
    const r = await stats(f.manager54, s.id);
    expect(r.teams).toEqual({ registered: 0, confirmed: 0, present: 0, forfeit: 0, waitlisted: 0, online: 0, onsite: 0 });
    expect(r.players).toEqual({ participants: 0, present: 0, forfeit: 0, registered: 0, waitlisted: 0 });
    expect(r.presenceRate).toBeNull();
    expect(r.age).toEqual({
      average: null,
      byYear: { lt11: 0, "11": 0, "12": 0, "13": 0, "14": 0, "15": 0, "16": 0, "17": 0, gt17: 0 },
      bands: [
        { band: "11-14", total: 0, licence: 0, ufopass: 0, tipo: 0, none: 0 },
        { band: "15-17", total: 0, licence: 0, ufopass: 0, tipo: 0, none: 0 },
      ],
    });
    expect(r.byCategory).toEqual([
      { categoryId: s.catA, label: "11-14 ans", teams: 0, players: 0 },
      { categoryId: s.catB, label: "15-17 ans", teams: 0, players: 0 },
      { categoryId: s.catC, label: "Vide", teams: 0, players: 0 },
    ]);
    expect(r.gender).toEqual({ F: 0, M: 0, X: 0, unknown: 0 });
    expect(r.mixedTeams).toEqual({ mixed: 0, total: 0 });
    expect(r.geography).toEqual({ qpv: 0, frr: 0, neither: 0, unknown: 0 });
    expect(r.topCities).toEqual([]);
    expect(r.organizations).toEqual([]);
    expect(r.affiliation).toEqual({ licence: 0, ufopass: 0, tipo: 0, none: 0 });
    expect(r.threshold).toEqual({ count: 0, target: 250 });
    expect(r.image).toEqual({ playersWithout: 0, teamsConcerned: 0 });
  });

  it("droits : chargé et architecte lisent ; outsider, anonyme et tournoi inconnu refusés", async () => {
    const s = await seed();
    expect((await stats(f.architect, s.id)).players.participants).toBe(9);
    expect((await stats(f.manager54, s.id)).players.participants).toBe(9);
    await expectRaise(callAs(f.outsider, STATS, [s.id]), "FORBIDDEN");
    await expectDenied(callAs(null, STATS, [s.id]));
    await expectRaise(callAs(f.architect, STATS, [crypto.randomUUID()]), "FORBIDDEN");
  });
});

describe("public_participation_stats", () => {
  it("9 participant·es : null", async () => {
    const s = await seed();
    expect(await publicStats(s.slug)).toBeNull();
  });

  it("10 participant·es : totaux publics seulement (ni QPV/FRR, ni affiliation, ni image)", async () => {
    const s = await seed({ tenth: true });
    const r = await publicStats(s.slug);
    expect(r).toEqual({
      teams: 6,
      players: 10,
      byCategory: [
        { categoryId: s.catA, label: "11-14 ans", teams: 3, players: 5 },
        { categoryId: s.catB, label: "15-17 ans", teams: 3, players: 5 },
        { categoryId: s.catC, label: "Vide", teams: 0, players: 0 },
      ],
      averageAge: 14,
      girls: 4,
      boys: 4,
      cities: 5,
    });
    expectNoPersonalData(r);
  });

  it("brouillon, slug inconnu ou tournoi vide : null", async () => {
    const draft = await seed({ tenth: true, status: "draft" });
    expect(await publicStats(draft.slug)).toBeNull();
    expect(await publicStats("inconnu-xyz")).toBeNull();
    const empty = await seed({ empty: true });
    expect(await publicStats(empty.slug)).toBeNull();
  });
});

describe("compteur de consultations", () => {
  const today = async () =>
    (await one<{ d: string }>("select to_char((now() at time zone 'Europe/Paris')::date, 'YYYY-MM-DD') d")).d;

  it("deux appels anonymes : 2 consultations pour le jour (Europe/Paris)", async () => {
    const s = await seed({ empty: true });
    await callAs(null, RECORD, [s.slug]);
    await callAs(null, RECORD, [s.slug]);
    expect(
      await db.query("select to_char(day, 'YYYY-MM-DD') as day, views from page_views where tournament_id = $1", [s.id]),
    ).toEqual([{ day: await today(), views: 2 }]);
  });

  it("deux appels simultanés : +2", async () => {
    const s = await seed({ empty: true });
    const tx1 = await beginAsUser(null);
    const tx2 = await beginAsUser(null);
    try {
      await tx1.q(RECORD, [s.slug]);
      const second = tx2.q(RECORD, [s.slug]);
      await waitForLockWait();
      await tx1.commit();
      await second;
      await tx2.commit();
    } finally {
      await tx1.rollback();
      await tx2.rollback();
    }
    expect((await one<{ views: number }>("select views from page_views where tournament_id = $1", [s.id])).views).toBe(2);
  });

  it("slug inconnu ou brouillon : aucune ligne, aucune erreur", async () => {
    const draft = await seed({ empty: true, status: "draft" });
    await callAs(null, RECORD, [draft.slug]);
    await callAs(null, RECORD, ["inconnu-xyz"]);
    await callAs(null, RECORD, [null]);
    expect(await db.query("select 1 from page_views where tournament_id = $1", [draft.id])).toEqual([]);
  });

  it("tournament_page_views : total et jours triés ; anonyme et outsider refusés", async () => {
    const s = await seed({ empty: true });
    await db.query(
      "insert into page_views (tournament_id, day, views) values ($1, '2030-06-16', 3), ($1, '2030-06-14', 5)",
      [s.id],
    );
    const r = (await callAs<{ r: unknown }>(f.manager54, VIEWS, [s.id]))[0].r;
    expect(r).toEqual({
      total: 8,
      days: [
        { day: "2030-06-14", views: 5 },
        { day: "2030-06-16", views: 3 },
      ],
    });
    expect((await callAs<{ r: unknown }>(f.architect, VIEWS, [s.id]))[0].r).toEqual(r);
    const empty = await seed({ empty: true });
    expect((await callAs<{ r: unknown }>(f.manager54, VIEWS, [empty.id]))[0].r).toEqual({ total: 0, days: [] });
    await expectDenied(callAs(null, VIEWS, [s.id]));
    await expectRaise(callAs(f.outsider, VIEWS, [s.id]), "FORBIDDEN");
  });

  it("page_views : anonyme refusé, outsider ne voit rien, personne n'écrit directement", async () => {
    const s = await seed({ empty: true });
    await db.query("insert into page_views (tournament_id, day, views) values ($1, '2030-06-16', 3)", [s.id]);
    await expectDenied(callAs(null, "select * from page_views"));
    expect(await callAs(f.outsider, "select * from page_views where tournament_id = $1", [s.id])).toEqual([]);
    expect(await callAs(f.manager54, "select views from page_views where tournament_id = $1", [s.id])).toEqual([
      { views: 3 },
    ]);
    const insert = "insert into page_views (tournament_id, day, views) values ($1, '2030-06-17', 1)";
    await expectDenied(callAs(null, insert, [s.id]));
    await expectDenied(callAs(f.manager54, insert, [s.id]));
    await expectDenied(callAs(f.manager54, "update page_views set views = 99 where tournament_id = $1", [s.id]));
  });
});

describe("public_workshop_families", () => {
  it("famille et règle de chaque atelier ; brouillon ou slug inconnu : liste vide", async () => {
    const s = await seed({ empty: true });
    const family = await one<{ label: string; sort_order: number }>(
      "select label, sort_order from activity_families where id = 'classic'",
    );
    const ws = async (label: string, order: number, rule: unknown) =>
      (
        await one<{ id: string }>(
          `insert into workshops (tournament_id, activity_id, label, rule, duration_minutes, sort_order)
           values ($1, $2, $3, $4, 10, $5) returning id`,
          [s.id, f.classicActivity, label, JSON.stringify(rule), order],
        )
      ).id;
    const w2 = await ws("Basket", 1, { type: "cooperation" });
    const w1 = await ws("Foot", 0, { type: "versus" });
    const r = (await callAs<{ r: unknown }>(null, FAMILIES, [s.slug]))[0].r;
    expect(r).toEqual([
      { workshopId: w1, familyId: "classic", familyLabel: family.label, familyOrder: family.sort_order, rule: { type: "versus" } },
      { workshopId: w2, familyId: "classic", familyLabel: family.label, familyOrder: family.sort_order, rule: { type: "cooperation" } },
    ]);
    const draft = await seed({ empty: true, status: "draft" });
    await db.query(
      `insert into workshops (tournament_id, activity_id, label, rule, duration_minutes)
       values ($1, $2, 'Foot', '{"type":"versus"}', 10)`,
      [draft.id, f.classicActivity],
    );
    expect((await callAs<{ r: unknown }>(null, FAMILIES, [draft.slug]))[0].r).toEqual([]);
    expect((await callAs<{ r: unknown }>(null, FAMILIES, ["inconnu-xyz"]))[0].r).toEqual([]);
  });
});
