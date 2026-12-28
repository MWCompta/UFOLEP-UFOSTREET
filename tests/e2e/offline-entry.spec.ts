import { expect, test, type Browser, type Page, type Route } from "@playwright/test";
import { NETWORK_ACTION_MESSAGE, NETWORK_MESSAGE } from "../../src/lib/actions/call-action";
import { deleteE2eTournaments, forceTournamentSlug, localDb, login, serviceClient } from "./helpers";

// Module 10 : saisie d'un score par le staff quand le réseau coupe puis revient.
// Parcours : le chargé publie un planning et démarre le tournoi ; un·e animateur·rice (lien « Saisie
// des scores » limité au Basket 3c3) remplit le score de la rencontre en cours, perd le réseau et
// valide : message clair, saisie gardée, pas de page d'erreur. Le réseau revient : la même saisie est
// enregistrée une seule fois (version 1), et reste après rechargement.
//
// Horloge : comme results.spec.ts, la mise en place décale les horaires de l'instantané publié pour que
// le tour 2 ait commencé il y a 30 s (rencontre « En cours », dans le délai de l'animateur·rice).
test.describe.configure({ mode: "serial", retries: 0 });

const CATEGORY = "11-14 ans (possiblement mixte)";
const ROTATION_ACTIVITIES = ["Basket 3c3", "Foot à 5", "Panna", "Breaking"];
const TEAM_COUNT = 8;

const isoDay = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);
const randomSlug = () => `e2e-${Math.random().toString(36).slice(2, 8)}`;

type Snap = {
  days: { dayIndex: number; date: string; startTime: string }[];
  timeline: { dayIndex: number; kind: string; round: number | null; start: string; end: string }[];
  matches: {
    id?: string;
    phase: string;
    round: number | null;
    workshopLabel: string;
    teams: { number: number | null; name: string }[];
  }[];
};

const teamLabel = (t: { number: number | null; name: string }) => `n° ${t.number} ${t.name}`;

async function createTournament(page: Page, slug: string) {
  await page.goto("/espace/tournois/nouveau");
  await page.getByLabel("Nom du tournoi").fill("E2E Saisie sans réseau");
  await page.getByLabel("Début", { exact: true }).fill(isoDay(0));
  await page.getByLabel("Fin", { exact: true }).fill(isoDay(0));
  await page.getByLabel("Lieu", { exact: true }).fill("Gymnase de Lunéville");
  await page.getByRole("radio", { name: "Oui", exact: true }).check();
  await page.getByRole("button", { name: "Créer le tournoi" }).click();
  await page.waitForURL(/\/espace\/tournois\/[0-9a-f-]{36}\/infos/);
  const id = /tournois\/([0-9a-f-]{36})\//.exec(page.url())![1];
  await forceTournamentSlug(id, slug);
  await page.goto(`/espace/tournois/${id}/categories`);
  await page.getByLabel(CATEGORY).check();
  await page.getByRole("button", { name: "Enregistrer la sélection" }).click();
  await expect(page.getByRole("list").filter({ hasText: "nés 2013–2016" })).toBeVisible();
  return id;
}

/** Ateliers en rotation et équipes confirmées, posés en base. */
async function seed(tournamentId: string) {
  const db = serviceClient();
  const { data: cats, error: cErr } = await db
    .from("tournament_categories")
    .select("id")
    .eq("tournament_id", tournamentId)
    .single();
  if (cErr) throw cErr;
  const { data: activities, error: aErr } = await db
    .from("activities")
    .select("id, name, default_rule, default_duration_minutes")
    .is("committee_id", null)
    .in("name", ROTATION_ACTIVITIES);
  if (aErr) throw aErr;
  const w = await db.from("workshops").insert(
    ROTATION_ACTIVITIES.map((name, i) => {
      const a = activities.find((x) => x.name === name)!;
      return {
        tournament_id: tournamentId,
        activity_id: a.id,
        label: name,
        rule: a.default_rule,
        duration_minutes: a.default_duration_minutes,
        sort_order: i,
        in_rotation: true,
      };
    }),
  );
  if (w.error) throw w.error;
  const t = await db.from("teams").insert(
    Array.from({ length: TEAM_COUNT }, (_, i) => ({
      tournament_id: tournamentId,
      category_id: cats.id,
      number: i + 1,
      name: `Équipe ${String(i + 1).padStart(2, "0")}`,
      referent_name: `Référent ${i + 1}`,
      referent_email: `horsreseau${i + 1}@test.local`,
      status: "confirmed",
      registered_via: "online",
    })),
  );
  if (t.error) throw t.error;
}

/** Décale les horaires de l'instantané publié : le tour 2 a commencé il y a 30 s (base locale seulement). */
async function startRoundTwoNow(tournamentId: string) {
  const client = await localDb("startRoundTwoNow");
  try {
    const { rows } = await client.query<{ snapshot: Snap }>(
      "select published_snapshot as snapshot from public.schedules where tournament_id = $1",
      [tournamentId],
    );
    const snapshot = rows[0].snapshot;
    const round2 = snapshot.timeline.find((e) => e.kind === "round" && e.round === 2)!;
    const offset = Date.now() - 30_000 - Date.parse(round2.start);
    const shift = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(shift);
      if (value && typeof value === "object")
        return Object.fromEntries(
          Object.entries(value).map(([k, v]) => [
            k,
            ["start", "end", "plannedAt"].includes(k) && typeof v === "string"
              ? new Date(Date.parse(v) + offset).toISOString()
              : shift(v),
          ]),
        );
      return value;
    };
    const shifted = shift(snapshot) as Snap;
    const parisDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" });
    const parisTime = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
    for (const day of shifted.days) {
      const first = shifted.timeline.find((e) => e.dayIndex === day.dayIndex);
      if (!first) continue;
      day.date = parisDate.format(new Date(first.start));
      day.startTime = parisTime.format(new Date(first.start));
    }
    await client.query("update public.schedules set published_snapshot = $2 where tournament_id = $1", [
      tournamentId,
      JSON.stringify(shifted),
    ]);
    return shifted;
  } finally {
    await client.end();
  }
}

async function openStaffLink(browser: Browser, link: string, name: string) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(link);
  await page.waitForURL((url) => url.pathname === "/staff/acces" && url.hash === "");
  await page.getByLabel("Votre prénom").fill(name);
  await page.getByRole("button", { name: "Accéder" }).click();
  await page.waitForURL((url) => url.pathname === "/staff" && url.hash === "");
  return { ctx, page };
}

/** Versions enregistrées des résultats du tournoi (connexion directe à la base locale). */
async function storedVersions(tournamentId: string) {
  const client = await localDb("storedVersions");
  try {
    const { rows } = await client.query<{ version: number }>(
      `select r.version from public.match_results r
         join public.matches m on m.id = r.match_id
        where m.tournament_id = $1`,
      [tournamentId],
    );
    return rows.map((r) => r.version);
  } finally {
    await client.end();
  }
}

test.beforeAll(async () => {
  await deleteE2eTournaments();
});

test("saisie gardée sans réseau, enregistrée une seule fois au retour du réseau", async ({ browser }) => {
  test.setTimeout(240_000);
  const slug = randomSlug();
  const contexts: { close: () => Promise<void> }[] = [];
  try {
    const chargeCtx = await browser.newContext();
    contexts.push(chargeCtx);
    const charge = await chargeCtx.newPage();
    charge.on("dialog", (d) => d.accept());
    await login(charge, "charge54@test.local");
    const tournamentId = await createTournament(charge, slug);
    await seed(tournamentId);
    const base = `/espace/tournois/${tournamentId}`;
    await charge.goto(`${base}/infos`);
    await charge.getByRole("button", { name: "Passer à « Inscriptions ouvertes »" }).click();
    await expect(charge.getByText("Statut actuel :")).toContainText("Inscriptions ouvertes");
    await charge.goto(`${base}/planning`);
    for (let i = 0; i < 2; i++) await charge.getByRole("button", { name: "Suivant" }).click();
    await charge.getByRole("button", { name: "Générer" }).click();
    await expect(charge.getByRole("heading", { name: "Grille de rotation" })).toBeVisible({ timeout: 60_000 });
    await charge.getByRole("button", { name: "Enregistrer", exact: true }).click();
    await expect(charge.getByRole("region", { name: "Planning" }).getByRole("status")).toHaveText(
      "Enregistré (révision 1).",
    );
    await charge.getByRole("button", { name: "Publier le planning (version 1)" }).click();
    await expect(charge.getByRole("region", { name: "Publication" }).getByRole("status")).toContainText(
      "Version 1 publiée le",
    );

    const snap = await startRoundTwoNow(tournamentId);
    const duel = snap.matches.find((m) => m.phase === "rotation" && m.round === 2 && m.workshopLabel === "Basket 3c3")!;
    const [A, B] = duel.teams.map(teamLabel);

    await charge.goto(`${base}/planning`);
    await charge.getByRole("button", { name: "Démarrer le tournoi" }).click();
    await expect(charge.getByRole("status").filter({ hasText: "Tournoi démarré" })).toBeVisible();

    await charge.goto(`${base}/staff`);
    await charge.getByLabel(/^Libellé/).fill("Animation basket");
    await charge.getByRole("combobox", { name: "Rôle" }).selectOption({ label: "Saisie des scores" });
    await charge.getByRole("checkbox", { name: "Basket 3c3", exact: true }).check();
    await charge.getByLabel("Expiration (heure de Paris)").fill(`${isoDay(1)}T12:00`);
    await charge.getByRole("button", { name: "Créer l'accès" }).click();
    const linkEl = charge.getByRole("region", { name: "Nouvel accès" }).getByTestId("staff-link");
    await expect(linkEl).toBeVisible();
    const link = (await linkEl.innerText()).trim();
    await charge.goto(`${base}/staff`);
    await charge.getByLabel(/^Libellé/).fill("Table");
    await charge.getByRole("combobox", { name: "Rôle" }).selectOption({ label: "Table de marque" });
    await charge.getByLabel("Expiration (heure de Paris)").fill(`${isoDay(1)}T12:00`);
    await charge.getByRole("button", { name: "Créer l'accès" }).click();
    await expect(linkEl).toBeVisible();
    await expect(linkEl).not.toHaveText(link);
    const tableLink = (await linkEl.innerText()).trim();

    // Animateur·rice : la rencontre en cours de son atelier.
    const scorer = await openStaffLink(browser, link, "Horsreseauprenom");
    contexts.push(scorer.ctx);
    const page = scorer.page;
    await page.goto("/staff/saisie");
    await expect(page.getByRole("heading", { name: "Saisie des résultats" })).toBeVisible();
    const entry = page.getByRole("region", { name: "En cours" }).getByRole("article").filter({ hasText: A });
    const scoreA = entry.getByLabel(`Score de ${A}`, { exact: true });
    const scoreB = entry.getByLabel(`Score de ${B}`, { exact: true });
    await scoreA.fill("7");
    await scoreB.fill("5");
    await expect(entry.getByText(`→ ${A} 4 pts · ${B} 2 pts`)).toBeVisible();

    // Réseau coupé : message clair, saisie gardée, pas de page d'erreur, bouton de nouveau actif.
    await scorer.ctx.setOffline(true);
    await entry.getByRole("button", { name: "Valider" }).click();
    await expect(entry.getByRole("alert")).toHaveText(NETWORK_MESSAGE);
    await expect(page.getByText("Un problème est survenu")).toHaveCount(0);
    await expect(scoreA).toHaveValue("7");
    await expect(scoreB).toHaveValue("5");
    await expect(entry.getByRole("button", { name: "Valider" })).toBeEnabled();
    expect(await storedVersions(tournamentId)).toEqual([]);

    // Réseau revenu : la même saisie est enregistrée, une seule fois.
    await scorer.ctx.setOffline(false);
    await entry.getByRole("button", { name: "Valider" }).click();
    await expect(entry.getByRole("status")).toContainText("Enregistré ✓ · modifiable jusqu'à");
    await expect(entry.getByRole("alert")).toHaveCount(0);
    expect(await storedVersions(tournamentId)).toEqual([1]);

    await page.reload();
    const again = page.getByRole("region", { name: "En cours" }).getByRole("article").filter({ hasText: A });
    await expect(again.getByLabel(`Score de ${A}`, { exact: true })).toHaveValue("7");
    await expect(again.getByLabel(`Score de ${B}`, { exact: true })).toHaveValue("5");
    await expect(again.getByRole("status")).toContainText("Enregistré ✓ · modifiable jusqu'à");
    expect(await storedVersions(tournamentId)).toEqual([1]);

    // Réseau très lent : l'envoi part mais la réponse n'arrive pas. Après 15 s, message, saisie gardée et
    // bouton de nouveau actif. La réponse finit par arriver (enregistré côté serveur) ; le nouvel essai,
    // identique, est reconnu par la base : pas de conflit, pas de seconde version.
    const held: Route[] = [];
    await page.route("**/staff/saisie", async (route) => {
      if (route.request().method() === "POST") held.push(route);
      else await route.continue();
    });
    await again.getByLabel(`Score de ${B}`, { exact: true }).fill("6");
    await again.getByRole("button", { name: "Valider" }).click();
    await expect(again.getByRole("button", { name: "Enregistrement…" })).toBeVisible();
    await expect(again.getByRole("alert")).toHaveText(NETWORK_MESSAGE, { timeout: 20_000 });
    await expect(again.getByRole("button", { name: "Valider" })).toBeEnabled();
    await expect(again.getByLabel(`Score de ${B}`, { exact: true })).toHaveValue("6");
    expect(held).toHaveLength(1);
    await held[0].continue();
    await page.unroute("**/staff/saisie");
    await expect.poll(() => storedVersions(tournamentId)).toEqual([2]);
    await again.getByRole("button", { name: "Valider" }).click();
    await expect(again.getByRole("status")).toContainText("Enregistré ✓ · modifiable jusqu'à");
    await expect(again.getByRole("alert")).toHaveCount(0);
    expect(await storedVersions(tournamentId)).toEqual([2]);

    // Erreur levée par le serveur (corps de l'action illisible) : pas un problème de réseau, la page
    // d'erreur s'affiche comme avant, sans message réseau ni bouton bloqué.
    await page.route("**/staff/saisie", async (route) => {
      if (route.request().method() === "POST") await route.continue({ postData: '["$Kzz' });
      else await route.continue();
    });
    await again.getByLabel(`Score de ${B}`, { exact: true }).fill("4");
    await again.getByRole("button", { name: "Valider" }).click();
    await expect(page.getByRole("heading", { name: "Un problème est survenu" })).toBeVisible();
    await expect(page.getByText(NETWORK_MESSAGE)).toHaveCount(0);
    await page.unroute("**/staff/saisie");
    expect(await storedVersions(tournamentId)).toEqual([2]);
    // « Réessayer » : la saisie revient, état remis à neuf (résultat enregistré, bouton non bloqué).
    await page.getByRole("button", { name: "Réessayer" }).click();
    const fresh = page.getByRole("region", { name: "En cours" }).getByRole("article").filter({ hasText: A });
    await expect(fresh.getByLabel(`Score de ${B}`, { exact: true })).toHaveValue("6");
    await expect(fresh.getByRole("status")).toContainText("Enregistré ✓");
    await expect(fresh.getByRole("button", { name: "Forfait…" })).toBeEnabled();

    // Table de marque, action sans saisie (forfait de journée) réseau coupé : message, pas de page d'erreur.
    const table = await openStaffLink(browser, tableLink, "Tablehorsreseau");
    contexts.push(table.ctx);
    const tp = table.page;
    await tp.goto("/staff/table");
    await expect(tp.getByRole("heading", { name: "Table de marque" })).toBeVisible();
    const teams = tp.getByRole("region", { name: "Équipes", exact: true });
    const team8 = teams.getByRole("listitem").filter({ hasText: "n° 8 Équipe 08" });
    await team8.getByRole("button", { name: "Forfait pour la journée…" }).click();
    await table.ctx.setOffline(true);
    await team8.getByRole("button", { name: "Confirmer le forfait" }).click();
    await expect(teams.getByRole("alert")).toHaveText(NETWORK_ACTION_MESSAGE);
    await expect(tp.getByText("Un problème est survenu")).toHaveCount(0);
    await expect(team8.getByText("Forfait", { exact: true })).toHaveCount(0);
    await table.ctx.setOffline(false);
  } finally {
    for (const c of contexts) await c.close();
  }
});
