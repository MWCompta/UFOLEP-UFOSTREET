import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { beginAsUser, createUser, db, expectDenied, expectRaise } from "./harness";

// Badges de fidélité (migration 20261228002300_duplicates_badges, spec module 6c § 6.5) : pour
// chaque joueur·se d'un tournoi, nombre de tournois passés du même dispositif (terminés ou archivés,
// fin avant le début du tournoi courant, toutes saisons et tous comités) où la même personne était
// dans une équipe présente, et présence dans un autre comité.

type Fixtures = {
  c54: string;
  c57: string;
  programId: string;
  otherProgramId: string;
  season: string;
  manager54: string;
  committeeManager54: string;
  manager57: string;
  architect: string;
  outsider: string;
};

let f: Fixtures;

// Personnes reconnues par leurs clés, toutes saisons : noms propres à chaque test.
let k = "";
beforeEach(() => {
  k = Array.from(crypto.getRandomValues(new Uint8Array(6)), (x) => String.fromCharCode(97 + (x % 26))).join("");
});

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

type Badge = { playerId: string; previous: number; otherCommittee: boolean };

const badges = async (userId: string | null, tournamentId: string | null) =>
  (await callAs<{ r: Badge[] }>(userId, "select public.tournament_player_badges($1) r", [tournamentId]))[0].r;

/** Badge d'un·e joueur·se (absent : erreur de test). */
const badgeOf = (list: Badge[], playerId: string) => {
  const b = list.find((x) => x.playerId === playerId);
  if (!b) throw new Error(`pas de badge pour ${playerId}`);
  return b;
};

type P = { last: string; first: string; birth: string };

/** Tournoi : une catégorie, une équipe par liste de joueur·ses (statut d'équipe commun ou par équipe). */
async function tournament(o: {
  committee?: string;
  program?: string;
  status?: string;
  teamStatus?: string | string[];
  startsOn: string;
  endsOn?: string;
  teams: P[][];
}): Promise<{ id: string; players: string[] }> {
  const t = await one<{ id: string }>(
    `insert into tournaments (committee_id, program_id, season_id, slug, name, event_type,
       starts_on, ends_on, settings, finals, status)
     values ($1, $2, $3, $4, 'Tournoi badges', 'rdv', $5, $6, '{}', '{"mode":"final"}', $7)
     returning id`,
    [
      o.committee ?? f.c54,
      o.program ?? f.programId,
      f.season,
      `ba-${crypto.randomUUID().slice(0, 12)}`,
      o.startsOn,
      o.endsOn ?? o.startsOn,
      o.status === "archived" ? "finished" : (o.status ?? "finished"),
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
  for (const [i, team] of o.teams.entries()) {
    const status = Array.isArray(o.teamStatus) ? o.teamStatus[i] : (o.teamStatus ?? "present");
    const tm = await one<{ id: string }>(
      `insert into teams (tournament_id, category_id, number, name, referent_name, referent_email, status, registered_via)
       values ($1, $2, $3, $4, 'Sam Durand', 'sam@example.org', $5, 'online') returning id`,
      [t.id, category, ++number, `Equipe ${number}`, status],
    );
    for (const p of team) {
      const row = await one<{ id: string }>(
        `insert into players (team_id, last_name, first_name, birth_date, gender, street, postal_code, city,
           parental_consent, image_consent, affiliation)
         values ($1, $2, $3, $4, 'M', '1 rue', '54000', 'Nancy', true, true, 'none') returning id`,
        [tm.id, p.last, p.first, p.birth],
      );
      players.push(row.id);
    }
  }
  if (o.status === "archived") await db.query("update tournaments set status = 'archived' where id = $1", [t.id]);
  return { id: t.id, players };
}

/** Tournoi courant (54, inscriptions ouvertes) le 10 juin 2050. */
const current = (teams: P[][], o: { status?: string; teamStatus?: string | string[] } = {}) =>
  tournament({ startsOn: "2050-06-10", status: o.status ?? "registration_open", teamStatus: o.teamStatus ?? "pending", teams });

const link = (a: string, b: string, same: boolean) =>
  db.query("insert into person_links (player_a, player_b, same) values (least($1::uuid, $2::uuid), greatest($1::uuid, $2::uuid), $3)", [
    a,
    b,
    same,
  ]);

beforeAll(async () => {
  const c54 = (await one<{ id: string }>("select id from committees where code = '54'")).id;
  const c57 = (await one<{ id: string }>("select id from committees where code = '57'")).id;
  const programId = (await one<{ id: string }>("select id from programs where slug = 'ufostreet'")).id;
  const otherProgramId = (
    await one<{ id: string }>(
      "insert into programs (slug, name, theme) values ($1, 'Autre dispositif', '{}') returning id",
      [`autre-${crypto.randomUUID().slice(0, 8)}`],
    )
  ).id;
  const season = (
    await one<{ id: string }>(
      "insert into seasons (label, starts_on, ends_on) values ($1, '2049-09-01', '2050-08-31') returning id",
      [`B-${crypto.randomUUID().slice(0, 8)}`],
    )
  ).id;
  const role = async (r: string, committee: string | null) => {
    const id = await createUser();
    await db.query("insert into role_assignments (user_id, role, committee_id) values ($1, $2, $3)", [id, r, committee]);
    return id;
  };
  f = {
    c54,
    c57,
    programId,
    otherProgramId,
    season,
    manager54: await role("tournament_manager", c54),
    committeeManager54: await role("committee_manager", c54),
    manager57: await role("tournament_manager", c57),
    architect: await role("architect", null),
    outsider: await createUser(),
  };
});

describe("tournament_player_badges", () => {
  it("six participations passées (dont une archivée, une autre saison) : previous = 6, même comité", async () => {
    const lea: P = { last: `Martin${k}`, first: "Léa", birth: "2035-04-02" };
    const dates = ["2045-05-01", "2046-05-01", "2047-05-01", "2048-05-01", "2049-05-01", "2050-05-01"];
    for (const [i, d] of dates.entries()) {
      await tournament({ startsOn: d, status: i === 0 ? "archived" : "finished", teams: [[lea]] });
    }
    const cur = await current([[{ ...lea, last: `MARTIN${k}`, first: "lea" }, { last: `Neuf${k}`, first: "Tom", birth: "2035-01-01" }]]);
    const r = await badges(f.manager54, cur.id);
    expect(r).toHaveLength(2);
    expect(badgeOf(r, cur.players[0])).toEqual({ playerId: cur.players[0], previous: 6, otherCommittee: false });
    expect(badgeOf(r, cur.players[1])).toEqual({ playerId: cur.players[1], previous: 0, otherCommittee: false });
  });

  it("non comptés : équipe forfait, tournoi non terminé, autre dispositif, fin le jour du début ou après", async () => {
    const tom: P = { last: `Petit${k}`, first: "Tom", birth: "2034-02-02" };
    await tournament({ startsOn: "2049-01-10", teamStatus: "forfeit", teams: [[tom]] });
    await tournament({ startsOn: "2049-01-11", teamStatus: "confirmed", teams: [[tom]] });
    await tournament({ startsOn: "2049-02-10", status: "in_progress", teams: [[tom]] });
    await tournament({ startsOn: "2049-03-10", status: "registration_closed", teams: [[tom]] });
    await tournament({ startsOn: "2049-04-10", program: f.otherProgramId, teams: [[tom]] });
    await tournament({ startsOn: "2050-06-10", teams: [[tom]] });
    await tournament({ startsOn: "2050-06-08", endsOn: "2050-06-10", teams: [[tom]] });
    await tournament({ startsOn: "2050-06-09", endsOn: "2050-06-12", teams: [[tom]] });
    const cur = await current([[tom]]);
    expect(await badges(f.manager54, cur.id)).toEqual([{ playerId: cur.players[0], previous: 0, otherCommittee: false }]);
  });

  it("tournoi courant terminé : sa propre participation n'est pas comptée", async () => {
    const ines: P = { last: `Roux${k}`, first: "Inès", birth: "2034-03-03" };
    await tournament({ startsOn: "2049-10-10", teams: [[ines]] });
    const cur = await current([[ines]], { status: "finished", teamStatus: "present" });
    expect(await badges(f.manager54, cur.id)).toEqual([{ playerId: cur.players[0], previous: 1, otherCommittee: false }]);
  });

  it("participation dans un autre comité : otherCommittee ; tournois distincts comptés une fois", async () => {
    const sam: P = { last: `Blanc${k}`, first: "Sam", birth: "2033-05-05" };
    await tournament({ startsOn: "2049-10-10", teams: [[sam], [{ ...sam, first: "SAM" }]] });
    await tournament({ committee: f.c57, startsOn: "2049-11-10", teams: [[sam]] });
    const cur = await current([[sam]]);
    expect(await badges(f.manager54, cur.id)).toEqual([{ playerId: cur.players[0], previous: 2, otherCommittee: true }]);
    // Seul le tournoi du 57 : vu depuis un tournoi du 57, rien d'un autre comité.
    const cur57 = await tournament({ committee: f.c57, startsOn: "2050-06-10", status: "registration_open", teams: [[sam]] });
    expect(await badges(f.manager57, cur57.id)).toEqual([{ playerId: cur57.players[0], previous: 2, otherCommittee: true }]);
  });

  it("autre comité seulement dans un tournoi non compté : otherCommittee faux", async () => {
    const sam: P = { last: `Noir${k}`, first: "Sam", birth: "2033-05-05" };
    await tournament({ committee: f.c57, startsOn: "2049-11-10", teamStatus: "forfeit", teams: [[sam]] });
    await tournament({ startsOn: "2049-12-10", teams: [[sam]] });
    const cur = await current([[sam]]);
    expect(await badges(f.manager54, cur.id)).toEqual([{ playerId: cur.players[0], previous: 1, otherCommittee: false }]);
  });

  it("liens « même personne » (transitifs) comptés, « différentes » ignorés", async () => {
    const a: P = { last: `Benali${k}`, first: "Mohamed", birth: "2032-03-05" };
    const b: P = { last: `Benali${k}`, first: "Mohammed", birth: "2032-03-05" };
    const c: P = { last: `Benali${k}`, first: "Mohamad", birth: "2032-03-05" };
    const d: P = { last: `Benali${k}`, first: "Mehdi", birth: "2032-03-05" };
    const ta = await tournament({ startsOn: "2047-10-10", teams: [[a]] });
    const tb = await tournament({ startsOn: "2048-10-10", teams: [[b]] });
    const tc = await tournament({ startsOn: "2049-10-10", teams: [[c]] });
    const td = await tournament({ startsOn: "2049-11-10", teams: [[d]] });
    await link(ta.players[0], tb.players[0], true);
    await link(tb.players[0], tc.players[0], true);
    await link(ta.players[0], td.players[0], false);
    const cur = await current([[a]]);
    expect(await badges(f.manager54, cur.id)).toEqual([{ playerId: cur.players[0], previous: 3, otherCommittee: false }]);
  });

  it("deux fiches du tournoi courant liées « même personne » : ne se comptent pas entre elles", async () => {
    const a: P = { last: `Leroy${k}`, first: "Nina", birth: "2034-06-06" };
    const b: P = { last: `Leroi${k}`, first: "Nina", birth: "2034-06-06" };
    await tournament({ startsOn: "2049-10-10", teams: [[a]] });
    const cur = await current([[a], [b]], { status: "finished", teamStatus: "present" });
    await link(cur.players[0], cur.players[1], true);
    const r = await badges(f.manager54, cur.id);
    expect(badgeOf(r, cur.players[0])).toEqual({ playerId: cur.players[0], previous: 1, otherCommittee: false });
    expect(badgeOf(r, cur.players[1])).toEqual({ playerId: cur.players[1], previous: 1, otherCommittee: false });
  });

  it("toutes les équipes du tournoi (tous statuts), réponse sans donnée personnelle", async () => {
    const statuses = ["pending", "confirmed", "waitlisted", "rejected", "present", "forfeit"];
    const cur = await current(
      statuses.map((s, i) => [{ last: `Statut${k}`, first: s, birth: `2034-01-0${i + 1}` }]),
      { teamStatus: statuses },
    );
    const r = await badges(f.manager54, cur.id);
    expect(r.map((b) => b.playerId).sort()).toEqual([...cur.players].sort());
    for (const b of r) expect(Object.keys(b).sort()).toEqual(["otherCommittee", "playerId", "previous"]);
    const empty = await current([]);
    expect(await badges(f.manager54, empty.id)).toEqual([]);
  });

  it("accès : chargé du comité et architecte ; sinon FORBIDDEN", async () => {
    const cur = await current([[{ last: `Acces${k}`, first: "Lou", birth: "2034-01-01" }]]);
    expect(await badges(f.architect, cur.id)).toHaveLength(1);
    expect(await badges(f.manager54, cur.id)).toHaveLength(1);
    await expectRaise(badges(f.manager57, cur.id), "FORBIDDEN");
    await expectRaise(badges(f.committeeManager54, cur.id), "FORBIDDEN");
    await expectRaise(badges(f.outsider, cur.id), "FORBIDDEN");
    await expectRaise(badges(f.architect, crypto.randomUUID()), "FORBIDDEN");
    await expectRaise(badges(f.architect, null), "FORBIDDEN");
    await expectDenied(badges(null, cur.id));
  });
});
