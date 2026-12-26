import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import ExcelJS from "exceljs";
import { Client } from "pg";
import { DEFAULT_FINALS } from "../../src/domain/tournament/finals";
import { defaultSettings } from "../../src/domain/tournament/settings";
import { seasonFileName } from "../../src/lib/season/excel";
import { deleteE2eTournaments, forceTournamentSlug, localDb, login } from "./helpers";

// Module 6c : tournoi qualifiant, archivage, saison, doublons, badges.
// Parcours : création d'un tournoi (question « qualifiant » obligatoire, réponse « Non ») ; une fois
// terminé, l'onglet Résultats n'a pas de section « Qualification nationale » et annonce la date de
// l'archivage automatique. Tournoi qualifiant terminé (54) : « Archivage automatique suspendu… »,
// archivage manuel avec confirmation → « Archivé », Infos en lecture seule (question désactivée,
// enregistrement refusé). Architecte : deux tournois qualifiants terminés depuis plus de 30 jours (57)
// dans la liste « Archivage suspendu » filtrée, « Archiver tous ces tournois » → liste vide. Page Saison
// (57) : « Mohamed Benali » et « Mohammed Benali » (même date de naissance) proposés en double possible,
// « C'est la même personne » → 3 personnes distinctes, 1 déjà venue à un tournoi précédent ; export
// Excel ; 390 px sans défilement horizontal. Troisième tournoi (54, inscriptions ouvertes) : badges
// « 1 UFOSTREET déjà fait », « 2 UFOSTREET déjà faits » et « autre département » dans les inscriptions
// en attente.
// Les tournois autres que celui créé par l'interface sont posés en base (connexion directe locale), au
// statut voulu : le parcours d'un tournoi jusqu'à « Terminé » est déjà couvert par closure.spec.ts.
test.describe.configure({ mode: "serial", retries: 0 });

const DAY = 86_400_000;
const isoDay = (offsetDays: number) => new Date(Date.now() + offsetDays * DAY).toISOString().slice(0, 10);
const randomSlug = () => `e2e-${Math.random().toString(36).slice(2, 8)}`;

const ARCHIVED_MESSAGE = "Ce tournoi est archivé : il ne peut plus être modifié.";
const SUSPENDED = "Archivage automatique suspendu : qualification nationale à confirmer";
const ONE_BADGE = "1 UFOSTREET déjà fait";
const TWO_BADGE = "2 UFOSTREET déjà faits";
const OTHER_COMMITTEE = "Déjà venu·e à un UFOSTREET dans un autre département";

type Person = { first: string; last: string; birth: string };
const MOHAMED: Person = { first: "Mohamed", last: "Benali", birth: "2012-03-04" };
/** Même personne, prénom avec une faute de frappe. */
const MOHAMMED: Person = { first: "Mohammed", last: "Benali", birth: "2012-03-04" };
const LEA: Person = { first: "Léa", last: "Petit", birth: "2013-02-02" };
const HUGO: Person = { first: "Hugo", last: "Roux", birth: "2011-07-07" };
const ZOE: Person = { first: "Zoé", last: "Seule", birth: "2010-10-10" };
const SACHA: Person = { first: "Sacha", last: "Unique", birth: "2011-11-11" };
const NINA: Person = { first: "Nina", last: "Neuve", birth: "2014-01-01" };

type Refs = { programId: string; seasonId: string; seasonLabel: string; c54: string; c57: string; c57Label: string };

async function refs(db: Client): Promise<Refs> {
  const one = async <T>(sql: string) => (await db.query(sql)).rows[0] as T;
  const program = await one<{ id: string }>("select id from public.programs where slug = 'ufostreet'");
  const season = await one<{ id: string; label: string }>("select id, label from public.seasons where is_current");
  const c54 = await one<{ id: string }>("select id from public.committees where code = '54'");
  const c57 = await one<{ id: string; code: string; name: string }>(
    "select id, code, name from public.committees where code = '57'",
  );
  return {
    programId: program.id,
    seasonId: season.id,
    seasonLabel: season.label,
    c54: c54.id,
    c57: c57.id,
    c57Label: `${c57.code} – ${c57.name}`,
  };
}

/** Une catégorie et une équipe (statut donné) avec ses joueur·ses ; renvoie l'id de l'équipe. */
async function addTeam(db: Client, tournamentId: string, teamName: string, status: string, players: Person[]) {
  const category = await db.query<{ id: string }>(
    "insert into public.tournament_categories (tournament_id, label, sort_order) values ($1, 'Mixte', 0) returning id",
    [tournamentId],
  );
  const team = await db.query<{ id: string }>(
    `insert into public.teams (tournament_id, category_id, number, name, referent_name, referent_email, status,
       registered_via)
     values ($1, $2, 1, $3, 'Sam Durand', 'saison@test.local', $4, 'online') returning id`,
    [tournamentId, category.rows[0].id, teamName, status],
  );
  for (const p of players) {
    await db.query(
      `insert into public.players (team_id, last_name, first_name, birth_date, gender, street, postal_code, city,
         parental_consent, image_consent, affiliation)
       values ($1, $2, $3, $4, 'M', '1 rue du Test', '57000', 'Metz', true, true, 'none')`,
      [team.rows[0].id, p.last, p.first, p.birth],
    );
  }
  return team.rows[0].id;
}

/** Tournoi posé en base au statut voulu (« Terminé » ou « Inscriptions ouvertes »), une équipe. */
async function seedTournament(
  db: Client,
  r: Refs,
  o: {
    name: string;
    committeeId: string;
    status: "finished" | "registration_open";
    startsOn: string;
    teamStatus: string;
    players: Person[];
  },
) {
  const t = await db.query<{ id: string }>(
    `insert into public.tournaments (committee_id, program_id, season_id, slug, name, event_type, starts_on, ends_on,
       location, status, settings, finals)
     values ($1, $2, $3, $4, $5, 'rdv', $6, $6, 'Gymnase', $7, $8, $9) returning id`,
    [
      o.committeeId,
      r.programId,
      r.seasonId,
      randomSlug(),
      o.name,
      o.startsOn,
      o.status,
      { ...defaultSettings("rdv"), nationalQualifier: true },
      DEFAULT_FINALS,
    ],
  );
  const id = t.rows[0].id;
  await addTeam(db, id, `Équipe ${o.name}`, o.teamStatus, o.players);
  return id;
}

async function expectNoHorizontalScroll(page: Page, what: string) {
  const fits = await page.evaluate(() => {
    const el = document.scrollingElement ?? document.documentElement;
    return el.scrollWidth <= el.clientWidth;
  });
  expect(fits, `${what} tient dans la largeur d'un téléphone (390 px)`).toBe(true);
}

/** Valeur d'un chiffre (<dt> libellé, <dd> valeur) du tableau de bord. */
const figure = (page: Page, label: string) =>
  page
    .locator("dl > div")
    .filter({ has: page.locator("dt", { hasText: label }) })
    .locator("dd");

test("saison : qualifiant obligatoire, archivage manuel et en lot, doublons, export, badges, 390 px", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  await deleteE2eTournaments();
  const db = await localDb("season.spec");
  const contexts = [];
  try {
    const r = await refs(db);
    const chargeCtx = await browser.newContext();
    contexts.push(chargeCtx);
    const charge = await chargeCtx.newPage();
    await login(charge, "charge54@test.local");
    const archCtx = await browser.newContext({ acceptDownloads: true });
    contexts.push(archCtx);
    const arch = await archCtx.newPage();
    await login(arch, "architecte@test.local");
    const duplicates = arch.getByRole("region", { name: "Personnes en double possible" });
    let noId = "";

    await test.step("création : question « qualifiant » obligatoire, réponse « Non »", async () => {
      // 1. Création : la question « qualifiant » est obligatoire ; réponse « Non ».
      await charge.goto("/espace/tournois/nouveau");
      await charge.getByLabel("Nom du tournoi").fill("E2E Saison non qualifiant");
      await charge.getByLabel("Début", { exact: true }).fill(isoDay(0));
      await charge.getByLabel("Fin", { exact: true }).fill(isoDay(0));
      await charge.getByLabel("Lieu", { exact: true }).fill("Gymnase de Lunéville");
      const question = charge.getByRole("radiogroup", {
        name: "Ce tournoi désigne-t-il l'équipe (ou les équipes) envoyée(s) à la finale nationale ?",
      });
      await expect(question).toHaveAccessibleDescription(
        "Non pour un tournoi intermédiaire qui qualifie seulement pour une finale départementale.",
      );
      await charge.getByRole("button", { name: "Créer le tournoi" }).click();
      expect(
        await question
          .getByRole("radio", { name: "Oui", exact: true })
          .evaluate((el: HTMLInputElement) => el.validity.valueMissing),
        "réponse obligatoire",
      ).toBe(true);
      await expect(charge).toHaveURL(/\/espace\/tournois\/nouveau/);
      await question.getByRole("radio", { name: "Non", exact: true }).check();
      await charge.getByRole("button", { name: "Créer le tournoi" }).click();
      await charge.waitForURL(/\/espace\/tournois\/[0-9a-f-]{36}\/infos/);
      noId = /tournois\/([0-9a-f-]{36})\//.exec(charge.url())![1];
      await forceTournamentSlug(noId, randomSlug());
      await expect(charge.getByRole("radio", { name: "Non", exact: true })).toBeChecked();
    });

    await test.step("tournoi « Non » terminé : pas de section qualification", async () => {
      // 2. Tournoi « Non » terminé : pas de section qualification, archivage automatique annoncé.
      await addTeam(db, noId, "Équipe Non", "present", [ZOE]);
      await db.query("update public.tournaments set status = 'in_progress' where id = $1", [noId]);
      await db.query("update public.tournaments set status = 'finished' where id = $1", [noId]);
      await charge.goto(`/espace/tournois/${noId}/resultats`);
      await expect(charge.getByRole("heading", { name: "Résultats", exact: true })).toBeVisible();
      await expect(charge.getByRole("heading", { name: "Qualification nationale" })).toHaveCount(0);
      const noArchive = charge.getByRole("region", { name: "Archivage" });
      await expect(noArchive).toContainText(/Archivage automatique le \d/);
      await expect(noArchive).not.toContainText(SUSPENDED);
    });

    await test.step("tournoi qualifiant : suspendu, archivage manuel, Infos en lecture seule", async () => {
      // 3. Tournoi qualifiant terminé (54) : suspendu ; archivage manuel → Archivé, Infos en lecture seule.
      const qId = await seedTournament(db, r, {
        name: "E2E Saison qualifiant",
        committeeId: r.c54,
        status: "finished",
        startsOn: isoDay(0),
        teamStatus: "present",
        players: [SACHA],
      });
      await charge.goto(`/espace/tournois/${qId}/resultats`);
      await expect(charge.getByRole("heading", { name: "Qualification nationale" })).toBeVisible();
      const archive = charge.getByRole("region", { name: "Archivage" });
      await expect(archive).toContainText(SUSPENDED);
      await archive.getByRole("button", { name: "Archiver le tournoi" }).click();
      const confirm = archive.getByRole("group", { name: "Archiver le tournoi ?" });
      await expect(confirm).toContainText(
        "Le tournoi passera en lecture seule pour tout le monde. Cette action est définitive. Aucune qualification nationale ne pourra plus être confirmée.",
      );
      await confirm.getByRole("button", { name: "Archiver le tournoi" }).click();
      await expect(charge.getByText("Tournoi archivé : consultation et exports seulement")).toBeVisible();
      await charge.goto(`/espace/tournois/${qId}/infos`);
      await expect(charge.getByText("Statut actuel : Archivé")).toBeVisible();
      await expect(charge.getByRole("radio", { name: "Oui", exact: true })).toBeDisabled();
      await expect(charge.getByRole("radio", { name: "Non", exact: true })).toBeDisabled();
      // Formulaire en lecture seule, avis affiché une seule fois (pas de doublon avec le bandeau commun).
      await expect(charge.getByRole("status").filter({ hasText: ARCHIVED_MESSAGE })).toHaveCount(1);
      await expect(charge.getByLabel("Nom du tournoi")).toBeDisabled();
      await expect(charge.getByRole("button", { name: "Enregistrer" })).toBeDisabled();
      // Bandeau commun sur les autres onglets.
      await charge.goto(`/espace/tournois/${qId}/categories`);
      await expect(charge.getByRole("status").filter({ hasText: ARCHIVED_MESSAGE })).toBeVisible();
      const after = await db.query<{ name: string; status: string }>(
        "select name, status from public.tournaments where id = $1",
        [qId],
      );
      expect(after.rows[0]).toEqual({ name: "E2E Saison qualifiant", status: "archived" });
    });

    await test.step("architecte : « Archivage suspendu » et archivage en lot", async () => {
      // 4. Deux tournois qualifiants terminés depuis plus de 30 jours (57), la même personne écrite avec
      // une faute ; architecte : liste « Archivage suspendu » filtrée, archivage en lot.
      const t1 = await seedTournament(db, r, {
        name: "E2E Saison Metz automne",
        committeeId: r.c57,
        status: "finished",
        startsOn: isoDay(-50),
        teamStatus: "present",
        players: [MOHAMED, LEA],
      });
      const t2 = await seedTournament(db, r, {
        name: "E2E Saison Metz hiver",
        committeeId: r.c57,
        status: "finished",
        startsOn: isoDay(-40),
        teamStatus: "present",
        players: [MOHAMMED, HUGO],
      });

      await arch.goto(`/admin/archivage?comite=${r.c57}&saison=${r.seasonId}`);
      await expect(arch.getByRole("heading", { name: "Archivage suspendu", level: 1 })).toBeVisible();
      const items = arch.getByRole("main").getByRole("listitem");
      await expect(items).toHaveCount(2);
      await expect(items.nth(0)).toContainText("E2E Saison Metz automne");
      await expect(items.nth(1)).toContainText("E2E Saison Metz hiver");
      await arch.getByRole("button", { name: "Archiver tous ces tournois" }).click();
      const bulk = arch.getByRole("group", { name: "Archiver ces 2 tournois ?" });
      await expect(bulk).toContainText("Les 2 tournois passeront en lecture seule pour tout le monde.");
      await bulk.getByRole("button", { name: "Archiver 2 tournois" }).click();
      await expect(arch.getByRole("status").filter({ hasText: "2 tournois archivés." })).toBeVisible();
      await arch.reload();
      await expect(arch.getByText("Aucun tournoi en attente d'archivage.")).toBeVisible();
      const statuses = await db.query<{ status: string }>(
        "select status from public.tournaments where id = any($1::uuid[])",
        [[t1, t2]],
      );
      expect(statuses.rows.map((s) => s.status)).toEqual(["archived", "archived"]);
    });

    await test.step("page Saison : paire proposée, « C'est la même personne »", async () => {
      // 5. Page Saison (57) : paire proposée, « C'est la même personne » → fidélisation recalculée.
      await arch.goto(`/espace/saison?saison=${r.seasonId}&perimetre=${r.c57}`);
      await expect(arch.getByRole("heading", { name: "Saison", level: 1 })).toBeVisible();
      await expect(figure(arch, "Personnes distinctes venues")).toHaveText("4");
      await expect(figure(arch, "Déjà venues à un tournoi précédent de la saison")).toHaveText("0 (0 %)");
      const pair = duplicates.getByRole("listitem").filter({ hasText: "Mohamed Benali" });
      await expect(pair).toHaveCount(1);
      await expect(pair).toContainText("Mohammed Benali");
      await expect(pair).toContainText("Né·e le 04/03/2012");
      await expect(duplicates.getByRole("listitem").filter({ hasText: "Léa Petit" })).toHaveCount(0);
      await pair.getByRole("button", { name: "C'est la même personne" }).click();
      await expect(
        duplicates.getByRole("status").filter({ hasText: "Décision enregistrée : même personne." }),
      ).toBeVisible();
      await expect(duplicates.getByText("Aucune personne en double possible.")).toBeVisible();
      const decision = duplicates.getByRole("listitem").filter({ hasText: "Même personne" });
      await expect(decision).toContainText("Mohamed Benali");
      await expect(figure(arch, "Personnes distinctes venues")).toHaveText("3");
      await expect(figure(arch, "Déjà venues à un tournoi précédent de la saison")).toHaveText("1 (33 %)");
    });

    await test.step("export Excel", async () => {
      // Export Excel : fichier de la saison et du périmètre, tournois listés.
      const [download] = await Promise.all([
        arch.waitForEvent("download"),
        arch.getByRole("button", { name: "Exporter (Excel)" }).click(),
      ]);
      expect(download.suggestedFilename()).toBe(seasonFileName(r.seasonLabel, r.c57Label));
      const file = await readFile((await download.path())!);
      expect(file.subarray(0, 2).toString()).toBe("PK");
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
      const sheet = wb.getWorksheet("Tournois");
      expect(sheet, "feuille « Tournois »").toBeTruthy();
      expect(sheet!.getImages(), "logos UFOLEP et UFOLEP 54").toHaveLength(2);
      const cells: string[] = [];
      sheet!.eachRow((row) => row.eachCell((c) => cells.push(String(c.value))));
      expect(cells).toContain("E2E Saison Metz automne");
      expect(cells).toContain("E2E Saison Metz hiver");
      expect(cells.join(" "), "aucune donnée nominative").not.toMatch(/Benali|Petit|Roux/);
    });

    await test.step("390 px : page Saison sans défilement horizontal", async () => {
      // 390 px : page Saison sans défilement horizontal.
      const desktop = arch.viewportSize()!;
      await arch.setViewportSize({ width: 390, height: 844 });
      await expect(duplicates.getByRole("heading", { name: "Décisions prises" })).toBeVisible();
      await expect(figure(arch, "Personnes distinctes venues")).toHaveText("3");
      await expectNoHorizontalScroll(arch, "page Saison");
      await arch.setViewportSize(desktop);
    });

    await test.step("badges sur un troisième tournoi d'un autre comité", async () => {
      // 6. Troisième tournoi (54, inscriptions ouvertes) : badges dans les inscriptions en attente.
      const t3 = await seedTournament(db, r, {
        name: "E2E Saison Lunéville printemps",
        committeeId: r.c54,
        status: "registration_open",
        startsOn: isoDay(20),
        teamStatus: "pending",
        players: [MOHAMED, LEA, NINA],
      });
      await charge.goto(`/espace/tournois/${t3}/inscriptions`);
      const roster = charge.getByRole("list", { name: "Joueur·ses : Équipe E2E Saison Lunéville printemps" });
      const player = (p: Person) => roster.getByRole("listitem").filter({ hasText: `${p.first} ${p.last}` });
      await expect(player(LEA).getByRole("img", { name: ONE_BADGE, exact: true })).toBeVisible();
      await expect(player(LEA).getByRole("img", { name: OTHER_COMMITTEE })).toBeVisible();
      await expect(player(MOHAMED).getByRole("img", { name: TWO_BADGE, exact: true })).toBeVisible();
      await expect(player(MOHAMED).getByRole("img", { name: OTHER_COMMITTEE })).toBeVisible();
      await expect(player(NINA).getByRole("img")).toHaveCount(0);
    });
  } finally {
    for (const c of contexts.reverse()) await c.close();
    await db.end();
  }
});
