import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { Client } from "pg";
import { deleteE2eTournaments, forceTournamentSlug, login } from "./helpers";

// Module 4b : déroulé piloté par la table de marque, écran géant en direct, retard, atelier fermé.
// Parcours : le chargé publie un planning (16 équipes, 2 catégories) et démarre le tournoi ; un·e
// animateur·rice saisit un duel du tour 2 (Basket 3c3) ; la table lance le tour 2 → l'écran géant (autre
// navigateur) affiche le chrono en marche en 3 s au plus (signal Realtime, pas la relecture de 10 s) ;
// pause → chrono figé ; reprise → retard sur la page équipe publique, heure prévue barrée ; « +5 min » →
// horaires décalés ; fermeture de Basket 3c3 → classement public sans ses points, saisie refusée ;
// réouverture → points revenus ; annonce puis podium sur l'écran ; aucun motif de fermeture public.
//
// Horloge : même installation que results.spec.ts — l'instantané publié est décalé (connexion directe
// locale) pour que le tour 2 ait commencé il y a 30 s (la base refuse de lancer un créneau prévu à plus
// de 6 h). La pause est allongée de 2 min en base (début du créneau et de la pause reculés ensemble)
// plutôt qu'attendue : le retard dû à la pause se compte en minutes entières à l'affichage.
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
const CLOSED_WORKSHOP = "Basket 3c3";
const TEAM_COUNT = 16;
/** Identité d'un·e joueur·se de l'équipe 1 : jamais publique. */
const PLAYER = { last: "Zorglubnom", first: "Quentinprenom" };
/** Motif de fermeture : interne, jamais public. */
const REASON = "Motifsecret panneau de basket cassé";
const ANNOUNCEMENT = "Remise des prix à 17 h sur le terrain central";
/** Chrono et écran : signal Realtime (anti-rebond 1 s + lecture) ; la relecture périodique est à 10 s. */
const SCREEN_TIMEOUT = 3_000;

const isoDay = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);
const randomSlug = () => `e2e-${Math.random().toString(36).slice(2, 8)}`;
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** HH:MM d'un instant ISO, comme les pages publiques (`shiftedLabel`). */
const hhmm = (iso: string) => iso.slice(11, 16);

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

/** Connexion directe à la base locale (même garde-fou que deleteE2eTournaments). */
async function localDb() {
  const connectionString = process.env.E2E_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
  const host = new URL(connectionString).hostname.replace(/^\[|\]$/g, "");
  if (host.includes("supabase.co") || !["127.0.0.1", "localhost", "::1"].includes(host)) {
    throw new Error(`live.spec refuse l'hôte « ${host} » : base locale uniquement.`);
  }
  const client = new Client({ connectionString });
  await client.connect();
  return client;
}

type Snap = {
  days: { dayIndex: number; date: string; startTime: string }[];
  timeline: { dayIndex: number; kind: string; round: number | null; start: string; end: string }[];
  matches: {
    phase: string;
    round: number | null;
    workshopLabel: string;
    categoryLabel: string;
    teams: { number: number | null; name: string }[];
  }[];
};

type PublicLiveJson = { delays: { dayIndex: number; seconds: number; fromStart: string }[] };

const teamLabel = (t: { number: number | null; name: string }) => `n° ${t.number} ${t.name}`;

/** Tournoi d'une journée (aujourd'hui) créé par l'interface avec les deux catégories. */
async function createTournament(page: Page, slug: string) {
  await page.goto("/espace/tournois/nouveau");
  await page.getByLabel("Nom du tournoi").fill("E2E Direct");
  await page.getByLabel("Début", { exact: true }).fill(isoDay(0));
  await page.getByLabel("Fin", { exact: true }).fill(isoDay(0));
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

/** Ateliers (8 en rotation), 16 équipes confirmées (8 par catégorie) et un·e joueur·se, posés en base. */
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
  const t = await db
    .from("teams")
    .insert(
      Array.from({ length: TEAM_COUNT }, (_, i) => ({
        tournament_id: tournamentId,
        category_id: catId(CATEGORIES[i < 8 ? 0 : 1]),
        number: i + 1,
        name: `Équipe ${String(i + 1).padStart(2, "0")}`,
        referent_name: `Référent ${i + 1}`,
        referent_email: `direct${i + 1}@test.local`,
        status: "confirmed",
        registered_via: "online",
      })),
    )
    .select("id, number");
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

/**
 * Décale tous les horaires de l'instantané publié pour que le tour 2 ait commencé il y a 30 s
 * (l'instantané publié n'est jamais modifiable par l'application).
 */
async function startRoundTwoNow(tournamentId: string) {
  const client = await localDb();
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
    // Date et heure de début de chaque jour : celles de sa première entrée décalée (heure de Paris).
    const parisDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" });
    const parisTime = new Intl.DateTimeFormat("fr-FR", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Europe/Paris",
    });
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
  } finally {
    await client.end();
  }
}

/**
 * Crée un accès staff depuis l'onglet Staff du chargé et renvoie son lien. `previous` : lien créé juste
 * avant, que la page peut encore afficher un instant (cookie d'affichage effacé après coup).
 */
async function createStaffLink(
  page: Page,
  tournamentId: string,
  label: string,
  role: string,
  opts: { workshop?: string; previous?: string } = {},
) {
  const { workshop, previous } = opts;
  await page.goto(`/espace/tournois/${tournamentId}/staff`);
  await page.getByLabel(/^Libellé/).fill(label);
  await page.getByRole("combobox", { name: "Rôle" }).selectOption({ label: role });
  if (workshop) await page.getByRole("checkbox", { name: workshop, exact: true }).check();
  // Expiration explicite (lendemain midi) : celle par défaut peut déjà être passée en soirée (date UTC).
  await page.getByLabel("Expiration (heure de Paris)").fill(`${isoDay(1)}T12:00`);
  await page.getByRole("button", { name: "Créer l'accès" }).click();
  const link = page.getByRole("region", { name: "Nouvel accès" }).getByTestId("staff-link");
  await expect(link).toBeVisible();
  if (previous) await expect(link).not.toHaveText(previous);
  return (await link.innerText()).trim();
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

/** Ligne d'une équipe dans le tableau de classement public (cellules : #, Équipe, Pts, J, V-N-D, Diff). */
const standingRow = (page: Page, label: string) =>
  page.getByRole("row").filter({
    has: page.getByRole("cell", { name: new RegExp(`^${escapeRegExp(label)}\\s*(forfait)?$`) }),
  });

/** Points d'une équipe au classement public (relu toutes les 10 s : 12 s au plus). */
const expectPoints = (row: Locator, points: string) =>
  expect(row.getByRole("cell").nth(2)).toHaveText(points, { timeout: 12_000 });

/** Retard du jour `dayIndex` lu par le public (`public_live`), en secondes. */
async function daySeconds(slug: string, dayIndex: number) {
  const { data, error } = await anonClient().rpc("public_live", { p_slug: slug });
  expect(error).toBeNull();
  return (data as PublicLiveJson).delays.find((d) => d.dayIndex === dayIndex)?.seconds ?? 0;
}

test.beforeAll(async () => {
  await deleteE2eTournaments();
});

test("table de marque, écran géant en direct, retard et atelier fermé", async ({ browser }) => {
  test.setTimeout(300_000);
  const slug = randomSlug();
  const contexts: { close: () => Promise<void> }[] = [];
  try {
    // 1. Le chargé publie le planning et démarre le tournoi.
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
    await startRoundTwoNow(tournamentId);
    await charge.goto(`${base}/planning`);
    await charge.getByRole("button", { name: "Démarrer le tournoi" }).click();
    await expect(charge.getByRole("status").filter({ hasText: "Tournoi démarré" })).toBeVisible();

    const { data: published, error: pubErr } = await anonClient().rpc("public_schedule", { p_slug: slug });
    expect(pubErr).toBeNull();
    const snap = published.snapshot as Snap;
    const duel = snap.matches.find(
      (m) => m.phase === "rotation" && m.round === 2 && m.workshopLabel === CLOSED_WORKSHOP,
    )!;
    const [A, B] = duel.teams.map(teamLabel);
    const round3 = snap.timeline.find((e) => e.kind === "round" && e.round === 3)!;
    const { data: ws, error: wsErr } = await serviceClient()
      .from("workshops")
      .select("id")
      .eq("tournament_id", tournamentId)
      .eq("label", CLOSED_WORKSHOP);
    expect(wsErr).toBeNull();
    const closedWorkshopId = ws![0].id as string;

    const scorerLink = await createStaffLink(charge, tournamentId, "Animation basket", "Saisie des scores", {
      workshop: CLOSED_WORKSHOP,
    });
    const tableLink = await createStaffLink(charge, tournamentId, "Table", "Table de marque", {
      previous: scorerLink,
    });

    // 2. Animateur·rice : duel du tour 2 sur Basket 3c3, 7–5 (4 pts contre 2).
    const scorer = await openStaffLink(browser, scorerLink, "Scorerprenom");
    contexts.push(scorer.ctx);
    const sp = scorer.page;
    await sp.goto("/staff/saisie");
    const entry = sp.getByRole("region", { name: "En cours" }).getByRole("article").filter({ hasText: A });
    await entry.getByLabel(`Score de ${A}`, { exact: true }).fill("7");
    await entry.getByLabel(`Score de ${B}`, { exact: true }).fill("5");
    await entry.getByRole("button", { name: "Valider" }).click();
    await expect(entry.getByRole("status")).toContainText("Enregistré ✓");

    // Visiteur : classement public avec ces points.
    const visitorCtx = await browser.newContext();
    contexts.push(visitorCtx);
    const pub = await visitorCtx.newPage();
    await pub.goto(`/t/${slug}/classement`);
    await pub.getByRole("tab", { name: duel.categoryLabel }).click();
    await expectPoints(standingRow(pub, A), "4");

    // 3. Écran géant (autre navigateur, 16:9) : en attente du lancement, abonné au signal du tournoi.
    const screenCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    contexts.push(screenCtx);
    const screen = await screenCtx.newPage();
    const topic = `realtime:tournament:${tournamentId}`;
    const frames: string[] = [];
    screen.on("websocket", (socket) =>
      socket.on("framereceived", (f) => frames.push(typeof f.payload === "string" ? f.payload : f.payload.toString())),
    );
    const signalsReceived = () => frames.filter((f) => f.includes(topic) && f.includes("changed")).length;
    await screen.goto(`/t/${slug}/ecran`);
    const timer = screen.getByRole("timer");
    await expect(timer).toContainText("En attente du lancement", { timeout: 15_000 });
    // Canal rejoint (réponse « ok » du serveur Realtime) : les signaux suivants arriveront.
    await expect
      .poll(() => frames.some((f) => f.includes(topic) && f.includes("phx_reply") && f.includes('"ok"')), {
        message: "l'écran géant rejoint le canal Realtime du tournoi",
        timeout: 15_000,
      })
      .toBe(true);

    // 4. Table de marque : lancer le tour 2 → chrono en marche sur l'écran en 3 s au plus.
    const table = await openStaffLink(browser, tableLink, "Tableprenom");
    contexts.push(table.ctx);
    const tp = table.page;
    tp.on("dialog", (d) => d.accept());
    await tp.goto("/staff/table");
    const panel = tp.getByRole("region", { name: "Déroulé en direct" });
    await expect(panel.getByText("Aucun créneau lancé")).toBeVisible({ timeout: 15_000 });
    await panel.getByLabel("Créneau à lancer").selectOption("round:2");
    const signalsBefore = signalsReceived();
    await panel.getByRole("button", { name: "Lancer Tour 2" }).click();
    await expect(panel.getByRole("status").filter({ hasText: "« Tour 2 » lancé." })).toBeVisible();
    await expect(timer).toContainText("Tour 2 · Jeu", { timeout: SCREEN_TIMEOUT });
    expect(signalsReceived(), "signal Realtime reçu par l'écran géant").toBeGreaterThan(signalsBefore);
    const running = (await timer.textContent()) ?? "";
    await expect(timer).not.toHaveText(running, { timeout: 3_000 }); // le chrono tourne

    // Pause → chrono figé sur l'écran.
    await panel.getByRole("button", { name: "Pause", exact: true }).click();
    await expect(timer).toContainText("en pause", { timeout: SCREEN_TIMEOUT });
    const frozen = (await timer.textContent()) ?? "";
    await screen.waitForTimeout(2_000);
    await expect(timer).toHaveText(frozen);

    // Pause de 2 min (voir l'en-tête), puis reprise : la pause s'ajoute au retard du jour.
    const db = await localDb();
    try {
      await db.query(
        `update public.live_state
            set started_at = started_at - interval '2 minutes', paused_at = paused_at - interval '2 minutes'
          where tournament_id = $1 and status = 'paused'`,
        [tournamentId],
      );
    } finally {
      await db.end();
    }
    await panel.getByRole("button", { name: "Reprendre", exact: true }).click();
    await expect(panel.getByText("En cours", { exact: true })).toBeVisible();
    await expect(timer).not.toContainText("en pause", { timeout: SCREEN_TIMEOUT });
    const paused = await daySeconds(slug, round3.dayIndex);
    expect(paused).toBeGreaterThanOrEqual(120);

    // Page équipe publique : retard affiché (relecture toutes les 10 s), heure prévue du tour 3 barrée.
    const team = await visitorCtx.newPage();
    const teamNumber = duel.teams[0].number;
    await team.goto(`/t/${slug}/equipe/${teamNumber}`);
    const delayBanner = team.getByRole("status").filter({ hasText: /^Retard : \+/ });
    await expect(delayBanner).toHaveText(`Retard : +${Math.round(paused / 60)} min`, { timeout: 12_000 });
    const shownAfter = (seconds: number) => hhmm(new Date(Date.parse(round3.start) + seconds * 1000).toISOString());
    const round3Step = (seconds: number) =>
      team.getByRole("listitem").filter({ hasText: `${shownAfter(seconds)} prévu à ${hhmm(round3.start)}` });
    await expect(round3Step(paused)).toBeVisible();
    await expect(round3Step(paused).locator("s")).toHaveText(`prévu à ${hhmm(round3.start)}`);

    // « +5 min » → horaires décalés de 5 min de plus.
    await panel.getByRole("button", { name: "+5 min" }).click();
    const minutes = Math.round(paused / 60) + 5;
    await expect(panel.getByRole("status").filter({ hasText: `Retard du jour : +${minutes} min.` })).toBeVisible();
    expect(await daySeconds(slug, round3.dayIndex)).toBe(minutes * 60);
    await expect(delayBanner).toHaveText(`Retard : +${minutes} min`, { timeout: 12_000 });
    await expect(round3Step(minutes * 60)).toBeVisible();

    // 5. Fermeture de Basket 3c3 (motif interne) → classement public sans ses points.
    await panel.getByText(/^Ateliers/).click();
    const workshopRow = panel.getByRole("listitem").filter({ hasText: CLOSED_WORKSHOP });
    await workshopRow.getByRole("button", { name: "Fermer…" }).click();
    await workshopRow.getByLabel(/Motif/).fill(REASON);
    await workshopRow.getByRole("button", { name: "Confirmer la fermeture" }).click();
    await expect(panel.getByRole("status").filter({ hasText: `${CLOSED_WORKSHOP} fermé` })).toBeVisible();
    await expectPoints(standingRow(pub, A), "0");
    await expectPoints(standingRow(pub, B), "0");

    // Saisie refusée : la page ouverte avant la fermeture renvoie « Atelier fermé »…
    await entry.getByLabel(`Score de ${B}`, { exact: true }).fill("6");
    await entry.getByRole("button", { name: "Valider" }).click();
    await expect(entry.getByRole("alert")).toContainText("Cet atelier est fermé");
    // … et, relue, elle n'offre plus de saisie.
    await sp.reload();
    await expect(sp.getByText(/^Atelier fermé par la table de marque/)).toBeVisible();
    const current = sp.getByRole("region", { name: "En cours" });
    await expect(current.getByText("Atelier fermé", { exact: true })).toBeVisible();
    await expect(current.getByRole("button", { name: "Valider" })).toHaveCount(0);

    // Aucun motif de fermeture public : pages, écran géant et `public_live`.
    const html: string[] = [await pub.content(), await screen.content()];
    for (const path of [`equipe/${teamNumber}`, `atelier/${closedWorkshopId}`, "planning"]) {
      await team.goto(`/t/${slug}/${path}`);
      await expect(team.getByText("fermé").first()).toBeVisible({ timeout: 12_000 });
      html.push(await team.content());
    }
    const { data: live, error: liveErr } = await anonClient().rpc("public_live", { p_slug: slug });
    expect(liveErr).toBeNull();
    const liveJson = JSON.stringify(live);
    expect(liveJson).toContain(closedWorkshopId); // l'atelier est bien annoncé fermé
    expect(liveJson).not.toMatch(/"(reason|closedReason|closed_reason|author|enteredBy)"/);
    for (const text of [...html, liveJson]) {
      for (const secret of [REASON, "Motifsecret", PLAYER.last, PLAYER.first, "Tableprenom", "Scorerprenom"])
        expect(text).not.toContain(secret);
    }

    // 6. Réouverture → points revenus.
    await workshopRow.getByRole("button", { name: "Rouvrir…" }).click();
    await workshopRow.getByRole("button", { name: "Confirmer la réouverture" }).click();
    // Plus aucun atelier fermé ; le bloc reste ouvert sur le message de réouverture.
    await expect(panel.getByRole("status").filter({ hasText: `${CLOSED_WORKSHOP} rouvert` })).toBeVisible();
    await expect(panel.getByText(/^Ateliers/)).toHaveText("Ateliers");
    await expectPoints(standingRow(pub, A), "4");
    await expectPoints(standingRow(pub, B), "2");

    // 7. Écran géant : annonce, puis podium, puis défilement.
    await panel.getByLabel(/^Annonce/).fill(ANNOUNCEMENT);
    await panel.getByRole("button", { name: "Afficher l'annonce" }).click();
    await expect(screen.getByRole("region", { name: "Annonce" })).toHaveText(ANNOUNCEMENT, {
      timeout: SCREEN_TIMEOUT + 1_000,
    });
    await panel.getByRole("button", { name: "Podium" }).click();
    await expect(screen.getByRole("region", { name: "Podium" })).toBeVisible({ timeout: SCREEN_TIMEOUT + 1_000 });
    await expect(screen.getByRole("region", { name: "Annonce" })).toHaveCount(0);
    await panel.getByRole("button", { name: "Reprendre le défilement" }).click();
    await expect(screen.getByRole("region", { name: "Podium" })).toHaveCount(0, { timeout: SCREEN_TIMEOUT + 1_000 });
    const screenHtml = await screen.content();
    for (const secret of [REASON, "Motifsecret", PLAYER.last, PLAYER.first]) expect(screenHtml).not.toContain(secret);
  } finally {
    for (const c of contexts.reverse()) await c.close();
  }
});
