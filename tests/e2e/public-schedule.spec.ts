import { readFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { deleteE2eTournaments, forceTournamentSlug, login } from "./helpers";

// Module 3b : plan du site, pages publiques du planning (grille, équipe, atelier), QR et PDF.
// Parcours : chargé (plan + placement de repères, planning généré et publié) puis visiteur sans compte.
// Les équipes, les ateliers et un·e joueur·se sont posés en base (clé service) : l'inscription est couverte
// par tournament-flow.spec.ts, le détail du planning et des PDF par schedule.spec.ts.
test.describe.configure({ mode: "serial", retries: 0 });

const CATEGORIES = ["11-14 ans (possiblement mixte)", "15-17 ans (possiblement mixte)"];
const ROTATION_ACTIVITIES = [
  "Basket 3c3",
  "Foot à 5",
  "Panna",
  "Breaking",
  "Double Dutch",
  "Street Golf",
  "Baseball5",
  "Chase Tag",
];
/** Équipes 1 à 8 : 11-14 ans ; équipes 9 à 16 : 15-17 ans. */
const TEAM_COUNT = 16;
/** Identité d'un·e joueur·se de l'équipe 1 : ne doit apparaître dans aucune page publique. */
const PLAYER = { last: "Zorglubnom", first: "Quentinprenom" };
const EDUCATOR = "Samiaeducatrice";

const isoDay = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);
const randomSlug = () => `e2e-${Math.random().toString(36).slice(2, 8)}`;

// PNG 1x1 valide (signature et IDAT corrects) pour le téléversement du plan.
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

function env(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} est requis`);
  return value;
}

const serviceClient = () =>
  createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });

const anonClient = () =>
  createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("NEXT_PUBLIC_SUPABASE_ANON_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });

/** Tournoi créé par l'interface avec les deux catégories (même parcours que schedule.spec.ts). */
async function createTournament(page: Page, slug: string) {
  await page.goto("/espace/tournois/nouveau");
  await page.getByLabel("Nom du tournoi").fill("E2E Pages publiques");
  await page.getByLabel("Début", { exact: true }).fill(isoDay(10));
  await page.getByLabel("Fin", { exact: true }).fill(isoDay(10));
  await page.getByLabel("Lieu", { exact: true }).fill("Gymnase de Lunéville");
  await page.getByRole("radio", { name: "Oui", exact: true }).check();
  await page.getByRole("button", { name: "Créer le tournoi" }).click();
  await page.waitForURL(/\/espace\/tournois\/[0-9a-f-]{36}\/infos/);
  const id = /tournois\/([0-9a-f-]{36})\//.exec(page.url())![1];
  await forceTournamentSlug(id, slug);
  await page.goto(`/espace/tournois/${id}/categories`);
  for (const c of CATEGORIES) await page.getByLabel(c).check();
  await page.getByRole("button", { name: "Enregistrer la sélection" }).click();
  await expect(page.getByRole("list").filter({ hasText: "nés 2010–2012" })).toBeVisible();
  return id;
}

async function seed(tournamentId: string) {
  const db = serviceClient();
  const { data: cats, error: cErr } = await db
    .from("tournament_categories")
    .select("id, label")
    .eq("tournament_id", tournamentId);
  if (cErr) throw cErr;
  const catId = (label: string) => cats.find((c) => c.label === label)!.id as string;
  const { data: activities, error: aErr } = await db
    .from("activities")
    .select("id, name, default_rule, default_duration_minutes")
    .is("committee_id", null)
    .in("name", ROTATION_ACTIVITIES);
  if (aErr) throw aErr;
  const workshops = ROTATION_ACTIVITIES.map((name, i) => {
    const a = activities.find((x) => x.name === name)!;
    return {
      tournament_id: tournamentId,
      activity_id: a.id,
      label: name,
      rule: a.default_rule,
      duration_minutes: a.default_duration_minutes,
      sort_order: i,
      in_rotation: true,
      educators: i === 0 ? EDUCATOR : "",
    };
  });
  const w = await db.from("workshops").insert(workshops);
  if (w.error) throw w.error;
  const teams = Array.from({ length: TEAM_COUNT }, (_, i) => ({
    tournament_id: tournamentId,
    category_id: catId(CATEGORIES[i < 8 ? 0 : 1]),
    number: i + 1,
    name: `Équipe ${String(i + 1).padStart(2, "0")}`,
    referent_name: `Référent ${i + 1}`,
    referent_email: `public${i + 1}@test.local`,
    status: "confirmed",
    registered_via: "online",
  }));
  const t = await db.from("teams").insert(teams).select("id, number");
  if (t.error) throw t.error;
  const p = await db.from("players").insert({
    team_id: t.data.find((x) => x.number === 1)!.id,
    last_name: PLAYER.last,
    first_name: PLAYER.first,
    birth_date: "2014-05-05",
    street: "1 rue du Test",
    postal_code: "54300",
    city: "Lunéville",
    parental_consent: true,
    image_consent: true,
  });
  if (p.error) throw p.error;
}

test.beforeAll(async () => {
  await deleteE2eTournaments();
});

test("plan du site, planning publié, pages publiques sans compte, dépublication", async ({ browser }) => {
  test.setTimeout(300_000);
  const slug = randomSlug();
  const ctx = await browser.newContext();
  const visitor = await browser.newContext();
  try {
    const page = await ctx.newPage();
    page.on("dialog", (d) => d.accept());
    await login(page, "charge54@test.local");
    const tournamentId = await createTournament(page, slug);
    await seed(tournamentId);
    const base = `/espace/tournois/${tournamentId}`;

    // Planche de QR avant publication : message, aucune vignette.
    await page.goto(`${base}/planning/qr`);
    await expect(page.getByRole("status").filter({ hasText: "Planning pas encore publié." })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Planche de QR" })).toHaveCount(0);

    // Plan du site : image de test puis deux ateliers placés (saisie en pourcentage, équivalent du clic).
    await page.goto(`${base}/plan`);
    await expect(page.getByText("Aucun plan pour le moment.")).toBeVisible();
    await page.getByLabel("Image du plan").setInputFiles({ name: "plan.png", mimeType: "image/png", buffer: PNG_1X1 });
    await page.getByRole("button", { name: "Téléverser" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Plan enregistré." })).toBeVisible();
    await expect(page.getByRole("img", { name: "Plan du site du tournoi" })).toBeVisible();
    const place = async (workshop: string, x: string, y: string) => {
      await page.getByLabel("Atelier à placer").selectOption({ index: ROTATION_ACTIVITIES.indexOf(workshop) });
      await page.getByLabel("Position horizontale (%)").fill(x);
      await page.getByLabel("Position verticale (%)").fill(y);
      await page.getByRole("button", { name: "Placer", exact: true }).click();
      await expect(page.getByRole("status").filter({ hasText: `${workshop} placé sur le plan.` })).toBeVisible();
    };
    await place("Basket 3c3", "20", "30");
    await place("Foot à 5", "60", "70");
    await expect(page.getByRole("button", { name: /^Retirer .* du plan$/ })).toHaveCount(2);

    // Ouverture du tournoi, génération (2 catégories : mêmes étapes), enregistrement, publication.
    await page.goto(`${base}/infos`);
    await page.getByRole("button", { name: "Passer à « Inscriptions ouvertes »" }).click();
    await expect(page.getByText("Statut actuel :")).toContainText("Inscriptions ouvertes");
    await page.goto(`${base}/planning`);
    await expect(page.getByRole("heading", { name: "Assistant de planning" })).toBeVisible();
    for (let i = 0; i < 2; i++) await page.getByRole("button", { name: "Suivant" }).click();
    await page.getByRole("button", { name: "Générer" }).click();
    await expect(page.getByRole("heading", { name: "Grille de rotation" })).toBeVisible({ timeout: 60_000 });
    await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
    await expect(page.getByRole("region", { name: "Planning" }).getByRole("status")).toHaveText(
      "Enregistré (révision 1).",
    );
    await page.getByRole("button", { name: "Publier le planning (version 1)" }).click();
    await expect(page.getByRole("region", { name: "Publication" }).getByRole("status")).toContainText(
      "Version 1 publiée le",
    );

    // Première station de l'équipe 1 (lue dans l'instantané public) : son atelier doit être placé sur le plan.
    const { data: published, error } = await anonClient().rpc("public_schedule", { p_slug: slug });
    expect(error).toBeNull();
    type Snap = {
      timeline: { kind: string; round: number | null; breakIndex: number | null; start: string }[];
      matches: {
        phase: string;
        round: number | null;
        breakIndex: number | null;
        workshopId: string;
        workshopLabel: string;
        teams: { number: number }[];
      }[];
      workshops: { id: string; label: string }[];
    };
    const snap = published.snapshot as Snap;
    const startOf = (m: Snap["matches"][number]) =>
      snap.timeline.find((t) =>
        m.phase === "rotation" ? t.kind === "round" && t.round === m.round : t.breakIndex === m.breakIndex,
      )!.start;
    const first = snap.matches
      .filter((m) => m.teams.some((t) => t.number === 1))
      .sort((a, b) => startOf(a).localeCompare(startOf(b)))[0];
    if (!["Basket 3c3", "Foot à 5"].includes(first.workshopLabel)) {
      await page.goto(`${base}/plan`);
      await place(first.workshopLabel, "45", "50");
    }
    const workshopId = first.workshopId;

    // Planche de QR publiée : une vignette par équipe et par atelier, 3 colonnes à l'impression.
    await page.goto(`${base}/planning/qr`);
    await expect(page.getByRole("heading", { name: "Planche de QR" })).toBeVisible();
    await expect(page.getByRole("img", { name: /^QR code : Équipe n° 16 / }).locator("svg")).toBeVisible();
    await expect(
      page
        .getByRole("img", { name: /^QR code : Atelier / })
        .first()
        .locator("svg"),
    ).toBeVisible();
    expect(await page.locator("header:visible, footer:visible").count()).toBeGreaterThan(0); // à l'écran
    await page.emulateMedia({ media: "print" });
    await expect(page.getByRole("link", { name: /^Retour au planning/ })).toBeHidden();
    await expect(page.getByRole("heading", { name: "Planche de QR" })).toBeHidden();
    await expect(page.getByRole("button", { name: "Imprimer la planche" })).toBeHidden();
    expect(await page.locator("header:visible, footer:visible").count()).toBe(0);
    const tiles = page.getByRole("listitem").filter({ has: page.getByRole("img", { name: /^QR code/ }) });
    const boxes = await Promise.all([0, 1, 2, 3].map((i) => tiles.nth(i).boundingBox()));
    const [b0, b1, b2, b3] = boxes.map((b) => b!);
    expect(Math.abs(b0.y - b1.y)).toBeLessThan(2);
    expect(Math.abs(b0.y - b2.y)).toBeLessThan(2);
    expect(b1.x).toBeGreaterThan(b0.x + b0.width - 1);
    expect(b2.x).toBeGreaterThan(b1.x + b1.width - 1);
    expect(b3.y).toBeGreaterThan(b0.y + b0.height - 1); // la quatrième vignette passe à la ligne
    if (process.env.PDF_SAMPLE_DIR)
      await page.screenshot({ path: path.join(process.env.PDF_SAMPLE_DIR, "qr-print.png"), fullPage: true });
    await page.emulateMedia({ media: "screen" });

    // Téléchargement PDF côté chargé : toutes les feuilles d'équipe de la version publiée.
    await page.goto(`${base}/planning`);
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 60_000 }),
      page.getByRole("button", { name: "Toutes les feuilles d'équipe (version 1)" }).click(),
    ]);
    const pdf = await readFile((await download.path())!);
    expect(download.suggestedFilename()).toMatch(/\.pdf$/);
    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");

    // Visiteur sans compte : planning public, filtre par catégorie, aucun défilement horizontal de la page.
    const pub = await visitor.newPage();
    await pub.goto(`/t/${slug}/planning`);
    await expect(pub.getByRole("heading", { name: "Planning : E2E Pages publiques" })).toBeVisible();
    await expect(pub.getByText(/^Planning version 1 du /)).toBeVisible();
    const grid = pub.getByRole("region", { name: /^Grille du jour 1/ });
    await expect(grid).toBeVisible();
    await expect(grid.getByText("Équipe 01").first()).toBeVisible();
    await expect(grid.getByText("Équipe 09").first()).toBeVisible();
    const filter = pub.getByRole("navigation", { name: "Filtrer par catégorie" });
    await filter.getByRole("link", { name: CATEGORIES[1] }).click();
    await pub.waitForURL(/\?categorie=/);
    await expect(filter.getByRole("link", { name: CATEGORIES[1] })).toHaveAttribute("aria-current", "page");
    await expect(
      pub
        .getByRole("region", { name: /^Grille du jour 1/ })
        .getByText("Équipe 09")
        .first(),
    ).toBeVisible();
    await expect(pub.getByRole("region", { name: /^Grille du jour 1/ }).getByText("Équipe 01")).toHaveCount(0);
    await expect(pub.getByRole("img", { name: "Plan du site du tournoi" })).toBeVisible();
    await expect(pub.getByRole("img", { name: /^QR code : planning / })).toBeVisible();
    const noPageScroll = () =>
      pub.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
    expect(await noPageScroll()).toBe(true);

    // Page d'une équipe : parcours, QR, repère de la prochaine station surligné sur le plan.
    const html: string[] = [await pub.content()];
    await pub.goto(`/t/${slug}/equipe/1`);
    await expect(pub.getByRole("heading", { name: "Équipe n° 1 Équipe 01" })).toBeVisible();
    await expect(pub.getByRole("img", { name: "QR code : équipe n° 1" })).toBeVisible();
    await expect(
      pub
        .getByRole("list")
        .locator("li")
        .filter({ hasText: /contre/ })
        .first(),
    ).toBeVisible();
    await expect(pub.getByText(/^Prochaine station : /)).toBeVisible();
    await expect(pub.getByText("(prochaine station)")).toBeVisible();
    await expect(pub.getByText("(prochaine station)")).toContainText(first.workshopLabel);
    await expect(pub.getByText("(cet atelier)")).toHaveCount(0);
    html.push(await pub.content());
    await expect(pub.getByRole("button", { name: "Télécharger le PDF" })).toBeVisible();

    // Page d'un atelier : rencontres, repère de l'atelier surligné, QR.
    await pub.goto(`/t/${slug}/atelier/${workshopId}`);
    await expect(pub.getByRole("heading", { name: first.workshopLabel })).toBeVisible();
    await expect(pub.getByText("(cet atelier)")).toBeVisible();
    await expect(pub.getByRole("img", { name: `QR code : atelier ${first.workshopLabel}` })).toBeVisible();
    html.push(await pub.content());

    // Équipe inexistante : 404.
    const missing = await pub.goto(`/t/${slug}/equipe/999`);
    expect(missing?.status()).toBe(404);
    html.push(await pub.content());

    // Aucune donnée de joueur·se ni prénom d'éducateur·rice dans les pages publiques.
    for (const h of html) {
      expect(h).not.toContain(PLAYER.last);
      expect(h).not.toContain(PLAYER.first);
      expect(h).not.toContain(EDUCATOR);
      expect(h).not.toContain("Référent 1");
      expect(h).not.toContain("public1@test.local");
    }

    // Dépublication : les trois pages annoncent « Planning pas encore publié ».
    await page.goto(`${base}/planning`);
    await page.getByRole("button", { name: "Dépublier" }).click();
    await expect(page.getByRole("region", { name: "Publication" }).getByRole("status")).toContainText("Non publié");
    for (const p of ["planning", "equipe/1", `atelier/${workshopId}`]) {
      await pub.goto(`/t/${slug}/${p}`);
      await expect(pub.getByRole("status").filter({ hasText: "Planning pas encore publié." })).toBeVisible();
    }
  } finally {
    await visitor.close();
    await ctx.close();
  }
});
