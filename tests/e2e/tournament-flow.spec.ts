import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, devices, type Page } from "@playwright/test";
import ExcelJS from "exceljs";
import { deleteE2eTournaments, forceTournamentSlug, localDb, login, serviceClient } from "./helpers";

// Parcours complet : le chargé crée et ouvre un tournoi, un visiteur inscrit une équipe, le chargé la
// confirme, puis le staff (sans compte) accueille les équipes jusqu'à la révocation de son accès.
// L'état de la base change : les tournois `e2e-*` sont supprimés avant chaque exécution et aucune
// relance automatique n'est faite (retries 0). Le second parcours (module 2 bis) réaffiche un lien staff :
// le serveur de l'application doit tourner avec STAFF_TOKEN_KEY (openssl rand -base64 32).
test.describe.configure({ mode: "serial", retries: 0 });

const SLUG = `e2e-${Math.random().toString(36).slice(2, 8)}`;
// defaultBrowserType n'est pas acceptable dans newContext() : on le neutralise, le navigateur reste chromium.
const PIXEL_7 = { ...devices["Pixel 7"], defaultBrowserType: undefined };

const isoDay = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);

/** L'autocomplétion d'adresse appelle data.geopf.fr depuis le navigateur : jamais de dépendance réseau. */
async function blockAddressApi(page: Page) {
  await page.route("**://data.geopf.fr/**", (route) =>
    route.fulfill({ json: { type: "FeatureCollection", features: [] } }),
  );
}

async function fillPlayer(page: Page, index: number, lastName: string, firstName: string) {
  const player = page.getByRole("group", { name: `Joueur·se ${index}`, exact: true });
  await player.getByLabel("Nom", { exact: true }).fill(lastName);
  await player.getByLabel("Prénom", { exact: true }).fill(firstName);
  await player.getByLabel("Date de naissance").fill("2014-05-12");
  await player.getByLabel("Voie").fill("rue des Tests");
  await player.getByLabel("Code postal").fill("54300");
  await player.getByLabel("Ville").fill("Lunéville");
  await player.getByLabel(/Autorisation parentale/).check();
  await player.getByLabel(/Droit à l'image/).check();
}

async function fillTeam(page: Page, name: string, tag: string) {
  await page.getByLabel("Nom de l'équipe").fill(name);
  await page.getByLabel("Catégorie").selectOption({ label: "11-14 ans (possiblement mixte)" });
  await page.getByLabel("Nom et prénom", { exact: true }).fill(`Référent ${name}`);
  await page.getByLabel("Adresse e-mail").fill(`${tag}@test.local`);
  await page.getByLabel(/^Téléphone/).fill("0612345678");
  for (let i = 1; i <= 3; i++) await fillPlayer(page, i, `${tag}${i}`, `Joueur${i}`);
  await page.getByLabel(/J'atteste détenir l'autorisation écrite du responsable légal/).check();
}

let tournamentId = "";
let staffLink = "";

test.beforeAll(async () => {
  await deleteE2eTournaments();
});

test("chargé, visiteur et staff : du tournoi à la révocation de l'accès", async ({ browser }) => {
  test.setTimeout(180_000);

  // 1. Le chargé du comité 54 crée et ouvre le tournoi.
  const chargeCtx = await browser.newContext();
  const charge = await chargeCtx.newPage();
  await login(charge, "charge54@test.local");

  await charge.goto("/espace/tournois/nouveau");
  await charge.getByLabel("Nom du tournoi").fill("E2E RDV Lunéville");
  await charge.getByLabel("Début", { exact: true }).fill(isoDay(7));
  await charge.getByLabel("Fin", { exact: true }).fill(isoDay(7));
  await charge.getByLabel("Lieu", { exact: true }).fill("Gymnase de Lunéville");
  await charge.getByRole("radio", { name: "Oui", exact: true }).check();
  await charge.getByRole("button", { name: "Créer le tournoi" }).click();
  await charge.waitForURL(/\/espace\/tournois\/[0-9a-f-]{36}\/infos/);
  tournamentId = /tournois\/([0-9a-f-]{36})\//.exec(charge.url())![1];
  await forceTournamentSlug(tournamentId, SLUG);
  const base = `/espace/tournois/${tournamentId}`;

  // Le tournoi se retrouve dans « Mes tournois » (régression : embarquement teams ambigu => liste vide).
  await charge.goto("/espace/tournois");
  await expect(charge.getByRole("link", { name: "E2E RDV Lunéville" })).toBeVisible();

  await charge.goto(`${base}/categories`);
  await charge.getByLabel("11-14 ans (possiblement mixte)").check();
  await charge.getByRole("button", { name: "Enregistrer la sélection" }).click();
  await expect(charge.getByRole("list").filter({ hasText: "nés 2013–2016" })).toBeVisible();

  await charge.goto(`${base}/ateliers`);
  await charge.getByRole("button", { name: "Ajouter Foot à 5", exact: true }).click();
  await expect(charge.getByRole("listitem").filter({ hasText: "Foot à 5" }).first()).toBeVisible();
  await charge.getByRole("button", { name: "Ajouter Basket 3c3", exact: true }).click();
  await expect(charge.getByRole("button", { name: "Supprimer Basket 3c3" })).toBeVisible();
  await expect(charge.getByRole("button", { name: "Supprimer Foot à 5" })).toBeVisible();

  await charge.goto(`${base}/inscriptions`);
  await charge.getByRole("radiogroup", { name: "Inscriptions en ligne" }).getByRole("radio", { name: "Oui" }).check();
  await charge.getByLabel("Plafond d'équipes").fill("8");
  await charge.getByLabel("Joueur·ses par équipe (minimum)").fill("3");
  await charge.getByRole("button", { name: "Enregistrer" }).click();
  await expect(charge.getByRole("status").filter({ hasText: "Modification enregistrée." })).toBeVisible();

  await charge.goto(`${base}/infos`);
  await charge.getByRole("button", { name: "Passer à « Inscriptions ouvertes »" }).click();
  await expect(charge.getByText("Statut actuel :")).toContainText("Inscriptions ouvertes");

  // 2. Un visiteur inscrit « Les Comètes ».
  const visitorCtx = await browser.newContext();
  const visitor = await visitorCtx.newPage();
  await blockAddressApi(visitor);
  await visitor.goto(`/t/${SLUG}`);
  await expect(visitor.getByRole("heading", { name: "E2E RDV Lunéville" })).toBeVisible();
  await visitor.getByRole("link", { name: "Inscrire mon équipe" }).click();
  await visitor.waitForURL(`**/t/${SLUG}/inscription`);
  await visitor.getByRole("link", { name: "Inscrire une équipe complète" }).click();
  await visitor.waitForURL(`**/t/${SLUG}/inscription?mode=equipe`);
  await fillTeam(visitor, "Les Comètes", "cometes");
  await visitor.getByRole("button", { name: "Envoyer l'inscription" }).click();
  await expect(visitor.getByRole("heading", { name: "Inscription enregistrée" })).toBeVisible();
  await expect(visitor.getByText("En attente de validation par l'organisateur.")).toBeVisible();
  await expect(visitor.getByText("Votre référence :").locator("strong")).toHaveText(/\S+/);
  await visitorCtx.close();

  // 3. Le chargé confirme l'équipe : elle reçoit le numéro 1.
  await charge.goto(`${base}/equipes`);
  await charge.getByRole("button", { name: /^Confirmer\s*:\s*Les Comètes/ }).click();
  const cometes = charge.getByRole("listitem").filter({ hasText: "Les Comètes" });
  await expect(cometes).toContainText("N° 1");
  await expect(cometes).toContainText("Confirmée");
  // Fiche de l'équipe : l'attestation globale d'autorisation parentale est horodatée.
  await cometes.getByRole("link", { name: "Les Comètes" }).click();
  await expect(charge.getByText(/Attestation d'autorisation parentale.*cochée le \d{2}\/\d{2}\/\d{4}/)).toBeVisible();

  // 4. Le chargé crée l'accès « Accueil » et récupère le lien.
  await charge.goto(`${base}/staff`);
  await charge.getByLabel(/^Libellé/).fill("Accueil");
  await charge.getByRole("button", { name: "Créer l'accès" }).click();
  const reveal = charge.getByRole("region", { name: "Nouvel accès" });
  await expect(reveal).toBeVisible();
  staffLink = (await reveal.getByTestId("staff-link").innerText()).trim();
  expect(staffLink.startsWith(`${process.env.APP_URL ?? "http://localhost:3000"}/staff/acces#`)).toBe(true);

  // Lien au jeton inconnu : échange refusé, et le fragment ne revient pas dans l'adresse.
  const badCtx = await browser.newContext();
  const bad = await badCtx.newPage();
  const badToken = "x".repeat(43);
  await bad.goto(`/staff/acces#${badToken}`);
  await bad.waitForURL((url) => url.pathname === "/staff/acces" && url.hash === "");
  await bad.getByLabel("Votre prénom").fill("Intrus");
  await bad.getByRole("button", { name: "Accéder" }).click();
  await expect(bad.getByRole("alert").filter({ hasText: "Ce lien d'accès n'est plus valable." })).toBeVisible();
  expect(new URL(bad.url()).hash).toBe("");
  expect(bad.url()).not.toContain(badToken);
  await badCtx.close();

  // Le staff ouvre ce lien exact dans un contexte neuf.
  const staffCtx = await browser.newContext();
  const staff = await staffCtx.newPage();
  await blockAddressApi(staff);
  await staff.goto(staffLink);
  await staff.waitForURL((url) => url.pathname === "/staff/acces" && url.hash === "");
  expect(new URL(staff.url()).hash).toBe("");
  await staff.getByLabel("Votre prénom").fill("Samir");
  await staff.getByRole("button", { name: "Accéder" }).click();
  await staff.waitForURL((url) => url.pathname === "/staff" && url.hash === "");
  await expect(staff.getByRole("heading", { name: "E2E RDV Lunéville" })).toBeVisible();
  await expect(staff.getByText("Samir")).toBeVisible();

  const cometesStaff = staff.getByRole("listitem").filter({ hasText: "Les Comètes" });
  await expect(cometesStaff).toContainText("N° 1");
  await cometesStaff.getByRole("button", { name: "Présente : Les Comètes" }).click();
  await expect(cometesStaff.getByText("Présente", { exact: true })).toBeVisible();

  // Inscription sur place de « Les Lynx ».
  await staff.getByText("Inscrire une équipe sur place").click();
  await fillTeam(staff, "Les Lynx", "lynx");
  await staff.getByRole("button", { name: "Envoyer l'inscription" }).click();
  await expect(staff.getByRole("heading", { name: "Inscription enregistrée" })).toBeVisible();
  await staff.goto("/staff");
  await expect(staff.getByRole("listitem").filter({ hasText: "Les Lynx" })).toBeVisible();

  // 5. Le chargé révoque l'accès : le staff est refusé au rechargement.
  await charge.goto(`${base}/staff`);
  await expect(charge.getByText("1 personne connectée : Samir")).toBeVisible();
  await charge.getByRole("button", { name: "Révoquer « Accueil »" }).click();
  await expect(charge.getByText("Révoqué", { exact: true })).toBeVisible();
  await staff.reload();
  await expect(staff.getByText("Accès expiré ou révoqué.")).toBeVisible();

  await staffCtx.close();
  await chargeCtx.close();
});

/** Inscription individuelle d'un·e mineur·e (11-14 ans) par le formulaire public. */
async function registerSolo(page: Page, index: number) {
  // La limitation de débit (5 par 10 minutes et par IP) se lit dans cf-connecting-ip : une IP de
  // documentation (RFC 5737) distincte par inscription, comme cinq personnes différentes.
  await page.setExtraHTTPHeaders({ "cf-connecting-ip": `203.0.113.${index}` });
  await page.goto(`/t/${SLUG}/inscription?mode=seul`);
  await page.getByLabel("Catégorie").selectOption({ label: "11-14 ans (possiblement mixte)" });
  await page.getByLabel("Nom", { exact: true }).fill(`Solo${index}`);
  await page.getByLabel("Prénom", { exact: true }).fill(`Prenom${index}`);
  await page.getByLabel("Date de naissance").fill("2014-05-12");
  await page.getByLabel("Voie").fill("rue des Tests");
  await page.getByLabel("Code postal").fill("54300");
  await page.getByLabel("Ville").fill("Lunéville");
  await page.getByLabel("Nom et prénom du responsable légal").fill(`Parent ${index}`);
  await page.getByLabel("Adresse e-mail").fill(`solo${index}@test.local`);
  await page.getByLabel(/^Téléphone/).fill("0612345678");
  await page.getByLabel(/Autorisation parentale/).check();
  await page.getByLabel(/J'atteste détenir l'autorisation écrite du responsable légal/).check();
  await page.getByRole("button", { name: "Envoyer mon inscription" }).click();
  await expect(page.getByRole("heading", { name: "Inscription enregistrée" })).toBeVisible();
}

test("module 2 bis : joueur·ses seul·es, modèle et import Excel, staff complet, réaffichage du lien", async ({ browser }) => {
  expect(tournamentId, "dépend du parcours précédent").not.toBe("");
  test.setTimeout(180_000);
  const base = `/espace/tournois/${tournamentId}`;

  const visitorCtx = await browser.newContext();
  const visitor = await visitorCtx.newPage();
  await blockAddressApi(visitor);
  const chargeCtx = await browser.newContext();
  const charge = await chargeCtx.newPage();
  await login(charge, "charge54@test.local");

  // 1. Cinq inscriptions individuelles → proposition → validation → équipe visible.
  for (let i = 1; i <= 5; i++) await registerSolo(visitor, i);
  await visitorCtx.close();

  await charge.goto(`${base}/equipes`);
  await charge.getByRole("link", { name: /Joueur·ses seul·es \(5\)/ }).click();
  await expect(charge.getByRole("heading", { name: /Joueur·ses seul·es \(5 disponibles\)/ })).toBeVisible();
  await charge.getByRole("button", { name: "Proposer des équipes" }).click();
  const proposal = charge.getByRole("region", { name: "Composition des équipes" });
  await expect(proposal.getByText("Référent·e de l'équipe")).toHaveCount(0);
  await proposal.getByLabel("Nom de l'équipe").fill("Les Solitaires");
  await charge.getByRole("button", { name: "Valider la composition" }).click();
  await charge.waitForURL(/\/equipes\?creees=1/);
  await expect(charge.getByText(/Composition validée : 1 équipe créée/)).toBeVisible();
  const solitaires = charge.getByRole("listitem").filter({ hasText: "Les Solitaires" });
  await expect(solitaires).toContainText("Confirmée");

  // 2. Modèle Excel vierge : fichier reçu, en-têtes présents, aucune donnée.
  await charge.goto(`${base}/equipes/import`);
  const [download] = await Promise.all([
    charge.waitForEvent("download"),
    charge.getByRole("button", { name: "Télécharger le modèle Excel vierge" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("modele-inscription-equipes.xlsx");
  const dir = await mkdtemp(join(tmpdir(), "e2e-xlsx-"));
  const templatePath = join(dir, "modele.xlsx");
  await download.saveAs(templatePath);
  const template = new ExcelJS.Workbook();
  await template.xlsx.load((await readFile(templatePath)) as unknown as ArrayBuffer);
  const sheet = template.getWorksheet("Équipes")!;
  // Ligne 1 : bandeau Équipe / Joueur·se ; ligne 2 : en-têtes (* = obligatoire).
  const headers = (sheet.getRow(2).values as unknown[]).slice(1).map(String);
  expect(headers).toEqual(
    expect.arrayContaining([
      "Équipe : nom *",
      "Équipe : catégorie *",
      "Référent·e : prénom *",
      "Référent·e : e-mail *",
      "Joueur·se : nom *",
      "Joueur·se : prénom *",
      "Joueur·se : date de naissance (JJ/MM/AAAA) *",
    ]),
  );
  // Vierge : aucune cellule renseignée sous les en-têtes (zone guidée : cadres, couleurs et listes déroulantes).
  let filled = 0;
  sheet.eachRow((row, n) => {
    if (n > 2 && (row.values as unknown[]).some((v) => v !== null && v !== undefined && v !== "")) filled += 1;
  });
  expect(filled).toBe(0);

  // 3. Import d'un fichier à deux équipes (3 joueur·ses chacune) : équipes créées, rejeu sans doublon.
  const players = [
    ["Les Importées", "Alpha", "Ana", "12/05/2014"],
    ["Les Importées", "Bravo", "Ben", "13/05/2014"],
    ["Les Importées", "Charlie", "Cléo", "14/05/2014"],
    ["Les Secondes", "Delta", "Dan", "15/05/2014"],
    ["Les Secondes", "Echo", "Eva", "16/05/2014"],
    ["Les Secondes", "Fox", "Fée", "17/05/2014"],
  ];
  players.forEach(([teamName, last, first, birth], i) => {
    const row: Record<string, string | number> = {
      "Équipe : nom *": teamName,
      "Équipe : catégorie *": "11-14 ans (possiblement mixte)",
      "Référent·e : nom *": "Import",
      "Référent·e : prénom *": teamName === "Les Importées" ? "Référente" : "Second",
      "Référent·e : e-mail *": teamName === "Les Importées" ? "import@test.local" : "second@test.local",
      // Saisi en chiffres : Excel le stocke comme un nombre (zéro initial restitué à la lecture).
      "Référent·e : téléphone": 612345678,
      "Joueur·se : nom *": last,
      "Joueur·se : prénom *": first,
      "Joueur·se : date de naissance (JJ/MM/AAAA) *": birth,
      "Joueur·se : voie (rue, avenue…) *": "rue des Tests",
      "Joueur·se : code postal *": "54300",
      "Joueur·se : ville *": "Lunéville",
      "Joueur·se : autorisation parentale (oui/non)": "oui",
      "Joueur·se : droit à l'image (oui/non)": "oui",
    };
    headers.forEach((h, c) => {
      if (row[h]) sheet.getCell(3 + i, c + 1).value = row[h];
    });
  });
  const filledPath = join(dir, "equipes.xlsx");
  await template.xlsx.writeFile(filledPath);

  // Localisation des adresses importées : réponse simulée (jamais de dépendance réseau).
  await charge.route("**://data.geopf.fr/**", (route) =>
    route.fulfill({
      json: {
        features: [
          {
            geometry: { type: "Point", coordinates: [6.49, 48.59] },
            properties: { score: 0.9, id: "54329_0001", postcode: "54300", citycode: "54329", city: "Lunéville" },
          },
        ],
      },
    }),
  );
  async function importFile() {
    await charge.goto(`${base}/equipes/import`);
    await charge.getByLabel("Fichier rempli (.xlsx)").setInputFiles(filledPath);
    await expect(charge.getByText("2 équipes trouvées (6 joueur·ses).")).toBeVisible();
    await expect(charge.getByText("Adresses localisées : 6 sur 6.")).toBeVisible();
    await charge.getByLabel(/J'atteste détenir l'autorisation écrite/).check();
    await charge.getByRole("button", { name: "Importer" }).click();
  }
  await importFile();
  await charge.waitForURL(/\/equipes\?importees=2/);
  await expect(charge.getByText(/Import terminé : 2 équipes créées/)).toBeVisible();
  await expect(charge.getByRole("listitem").filter({ hasText: "Les Importées" })).toContainText("Confirmée");
  await expect(charge.getByRole("listitem").filter({ hasText: "Les Secondes" })).toContainText("Confirmée");
  await importFile();
  await charge.waitForURL(/\/equipes\?importees=0/);
  await expect(charge.getByText(/Déjà importées, ignorées : Les Importées, Les Secondes/)).toBeVisible();

  // 4. Staff « complet » : accueil + scores ; le chargé réaffiche ensuite le lien.
  await charge.goto(`${base}/staff`);
  await charge.getByLabel(/^Libellé/).fill("Complet");
  await charge.getByRole("combobox", { name: "Rôle" }).selectOption({ label: "Staff complet" });
  await charge.getByRole("button", { name: "Créer l'accès" }).click();
  const reveal = charge.getByRole("region", { name: "Nouvel accès" });
  const fullLink = (await reveal.getByTestId("staff-link").innerText()).trim();

  const staffCtx = await browser.newContext();
  const staff = await staffCtx.newPage();
  await staff.goto(fullLink);
  await staff.waitForURL((url) => url.pathname === "/staff/acces" && url.hash === "");
  await staff.getByLabel("Votre prénom").fill("Camille");
  await staff.getByRole("button", { name: "Accéder" }).click();
  await staff.waitForURL((url) => url.pathname === "/staff" && url.hash === "");
  await expect(staff.getByText("Staff complet")).toBeVisible();
  await expect(staff.getByRole("listitem").filter({ hasText: "Les Solitaires" })).toBeVisible();
  await expect(staff.getByRole("link", { name: "Saisir les résultats" })).toBeVisible();
  await expect(staff.getByRole("link", { name: "Table de marque" })).toBeVisible();
  await staffCtx.close();

  // Réaffichage : le lien relu (déchiffré côté serveur) est identique, puis oublié à la fermeture.
  await charge.goto(`${base}/staff`);
  const entry = charge.getByRole("listitem").filter({ hasText: "Complet" });
  await entry.getByText("Afficher le lien et le QR").click();
  await expect(entry.getByTestId("staff-link")).toHaveText(fullLink);
  await entry.getByText("Afficher le lien et le QR").click();
  await expect(entry.getByTestId("staff-link")).toHaveCount(0);
  await chargeCtx.close();
});

/** Crée un brouillon par l'interface (slug `e2e-…` pour le ménage) et rend son identifiant. */
async function createDraft(page: Page, name: string, slug: string): Promise<string> {
  await page.goto("/espace/tournois/nouveau");
  await page.getByLabel("Nom du tournoi").fill(name);
  await page.getByLabel("Début", { exact: true }).fill(isoDay(7));
  await page.getByLabel("Fin", { exact: true }).fill(isoDay(7));
  await page.getByLabel("Lieu", { exact: true }).fill("Gymnase de Lunéville");
  await page.getByRole("radio", { name: "Oui", exact: true }).check();
  await page.getByRole("button", { name: "Créer le tournoi" }).click();
  await page.waitForURL(/\/espace\/tournois\/[0-9a-f-]{36}\/infos/);
  const id = /tournois\/([0-9a-f-]{36})\//.exec(page.url())![1];
  await forceTournamentSlug(id, slug);
  return id;
}

test("chargé : suppression d'un tournoi avant son début", async ({ browser }) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await login(page, "charge54@test.local");
  const name = "E2E Créé par erreur";
  const id = await createDraft(page, name, `${SLUG}-suppr`);

  // Une équipe inscrite (annoncée dans la fenêtre) et un fichier dans le dossier du tournoi.
  const db = await localDb("suppression");
  try {
    const cat = await db.query<{ id: string }>(
      `insert into tournament_categories (tournament_id, label, birth_year_min, birth_year_max, gender_rule, sort_order)
       values ($1, '11-14 ans', 2013, 2016, 'mixed', 0) returning id`,
      [id],
    );
    const team = await db.query<{ id: string }>(
      `insert into teams (tournament_id, category_id, number, name, referent_name, referent_email, status, registered_via)
       values ($1, $2, 1, 'Équipe', 'Sam', 'sam@test.local', 'confirmed', 'online') returning id`,
      [id, cat.rows[0].id],
    );
    await db.query(
      `insert into players (team_id, last_name, first_name, birth_date, street, postal_code, city, parental_consent, image_consent)
       values ($1, 'Test', 'Ana', '2014-05-12', 'rue des Tests', '54300', 'Lunéville', true, true)`,
      [team.rows[0].id],
    );
    await db.query(
      `insert into free_agents (tournament_id, category_id, last_name, first_name, birth_date, street, postal_code, city,
         parental_consent, image_consent, contact_name, contact_email, idempotency_key)
       values ($1, $2, 'Solo', 'Léa', '2014-03-02', 'rue des Tests', '54300', 'Lunéville', true, true,
         'Léa Solo', 'lea@test.local', gen_random_uuid())`,
      [id, cat.rows[0].id],
    );
  } finally {
    await db.end();
  }
  const bucket = serviceClient().storage.from("tournament-assets");
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64",
  );
  const uploaded = await bucket.upload(`${id}/logo-1.png`, png, { contentType: "image/png" });
  expect(uploaded.error).toBeNull();

  await page.goto(`/espace/tournois/${id}/infos`);
  await page.getByRole("button", { name: "Supprimer le tournoi" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("1 équipe, 1 joueur·se inscrit et 1 joueur·se seul·e seront supprimés.");
  await expect(dialog).toContainText("Les équipes ne sont pas prévenues automatiquement.");
  const field = dialog.getByLabel("Retapez le nom du tournoi");
  await expect(field).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  await page.getByRole("button", { name: "Supprimer le tournoi" }).click();
  const confirm = dialog.getByRole("button", { name: "Supprimer définitivement" });
  await field.fill("E2E Créé par");
  await expect(confirm).toBeDisabled();
  // Clavier de téléphone : pas de majuscule automatique, et la casse ne compte pas.
  await expect(field).toHaveAttribute("autocapitalize", "none");
  await field.fill(name.toLocaleUpperCase("fr"));
  await confirm.click();
  await page.waitForURL(/\/espace\?supprime=1$/);
  await expect(page.getByRole("status").filter({ hasText: "Tournoi supprimé" })).toBeVisible();
  await page.goto("/espace/tournois");
  await expect(page.getByRole("link", { name })).toHaveCount(0);
  const files = await bucket.list(id);
  expect(files.data).toEqual([]);

  // Tournoi en cours : ni bouton ni zone sensible.
  const runningId = await createDraft(page, "E2E Déjà commencé", `${SLUG}-cours`);
  const db2 = await localDb("suppression");
  try {
    await db2.query("update tournaments set status = 'in_progress' where id = $1", [runningId]);
  } finally {
    await db2.end();
  }
  await page.reload();
  await expect(page.getByText("Statut actuel :")).toContainText("En cours");
  await expect(page.getByRole("button", { name: "Supprimer le tournoi" })).toHaveCount(0);
  await ctx.close();
});

test("mobile : le formulaire d'inscription n'a pas de défilement horizontal", async ({ browser }) => {
  expect(tournamentId, "dépend du parcours précédent").not.toBe("");
  const ctx = await browser.newContext(PIXEL_7);
  const page = await ctx.newPage();
  await blockAddressApi(page);
  await page.goto(`/t/${SLUG}/inscription?mode=equipe`);
  await expect(page.getByRole("heading", { name: "Inscrire une équipe" })).toBeVisible();
  const fits = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  expect(fits).toBe(true);
  await ctx.close();
});
