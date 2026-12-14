# Module 4b — écran géant, chrono piloté, retard, atelier fermé — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** La table de marque pilote le déroulé (lancer, pause, retard, atelier fermé) et l'écran géant public suit en direct.

**Architecture:** Le retard est un décalage par jour appliqué à la lecture par une fonction pure (`shiftSnapshot`) avant toute logique existante (délais, repos, affichages) ; le SQL reproduit la règle pour `_result_deadline`. L'état du déroulé, les retards, les fermetures et l'écran sont écrits par des RPC réservées à la table et lus par une RPC anon `public_live` ; un signal Realtime *broadcast* sans contenu, émis par des déclencheurs, fait relire l'écran géant et la table (repli : relecture périodique). Le chrono se calcule localement chaque seconde, corrigé de l'écart d'horloge avec le serveur.

**Tech Stack:** Next.js 16 (lire `node_modules/next/dist/docs/`), React 19, TypeScript, Tailwind 4, zod 4, Vitest, Playwright, Supabase (RLS, RPC, Realtime broadcast).

**Spec:** `docs/superpowers/specs/2026-12-13-module-4b-ecran-chrono-imprevus-design.md` (et module 4a : `docs/superpowers/specs/2026-12-10-module-4a-saisie-classement-design.md`).

## Global Constraints

- Cloudflare Workers gratuit : 10 ms de calcul par requête ; lectures publiques et écran géant directement dans Supabase depuis le navigateur ; aucune page publique ne calcule classement ni chrono côté serveur.
- Migrations ≤ `20261210001000` en production : ne jamais les modifier. Nouvelle migration : `20261213001100_live.sql` (fonctions existantes redéfinies dedans si besoin).
- Conventions base : RLS partout, `revoke all` puis `grant`, fonctions `security definer set search_path = ''`, erreurs `P0001` message = code traduit dans `src/lib/tournaments/errors.ts`, audit sans donnée personnelle.
- Logique métier pure dans `src/domain/` (aucun import React/Next/Supabase), tests exhaustifs.
- Aucune donnée de joueur·se, aucun motif de fermeture, aucun auteur dans les RPC/pages publiques et l'écran.
- Un chronomètre ne démarre jamais sans un « Lancer » de la table [Décidé].
- Atelier fermé : toutes ses rencontres (jouées et à venir) neutralisées au classement, saisie refusée `WORKSHOP_CLOSED`, réouverture = recompte [Décidé : C].
- Écran géant en direct (Realtime broadcast), repli relecture ; téléphones publics restent à 10 s.
- Mobile d'abord pour le staff, écran 16:9 lisible à 10 m, français, accessible.
- Pilotage (lancer, pause, reprise, arrêt, retard, fermeture, annonce, podium) : `_can_score_table` (table `scorekeeper`/`full`, chargé).

## Review Focus

1. Horloge du téléphone ou de l'écran décalée de plusieurs minutes → le chrono reste juste (écart serveur appliqué) — test Task 3.
2. Double clic « Lancer », ou « Lancer » pendant une pause → un seul créneau en cours, le précédent passe `over`, pas de retard compté deux fois — test Task 2.
3. Retard saisi pendant un tour → le délai de correction du tour précédent (début du tour suivant) bouge aussi, identique en TS et SQL — tests Tasks 1 et 2.
4. Fermeture d'un atelier aux résultats déjà comptés puis réouverture → classement retiré puis rétabli à l'identique ; saisie refusée tant qu'il est fermé — tests Tasks 1 et 2.
5. Perte du canal temps réel (Wi-Fi de l'écran) → l'écran continue par relecture périodique et se resynchronise — test Task 3.

---

### Task 1: Domaine — décalage, chrono, ateliers fermés au classement

**Files:**
- Create: `src/domain/live/shift.ts`, `src/domain/live/clock.ts`
- Modify: `src/domain/ranking/standings.ts` (entrée `closedWorkshopIds`)
- Test: `tests/unit/live-shift.test.ts`, `tests/unit/live-clock.test.ts`, `tests/unit/standings.test.ts` (ajouts)

**Interfaces:**
- Produces:
  - `type DayDelay = { dayIndex: number; seconds: number; fromStart: string }` — décale les instants du jour `dayIndex` dont l'instant **prévu** est ≥ `fromStart`.
  - `shiftInstant(iso: string, dayIndex: number, delays: DayDelay[]): string` (garde le décalage horaire de l'ISO, comme `plusMinutes` de `deadlines.ts`).
  - `shiftSnapshot<S extends ShiftableSnapshot>(snapshot: S, delays: DayDelay[]): S` — décale `timeline[].start/end`, `rounds[].start/end`, `breaks[].start/end` (null gardé) et `matches[].teams[].plannedAt` (jour du match = jour de son tour/bloc). `ShiftableSnapshot` = sous-ensemble structurel de ces champs, satisfait par `PublishedSnapshot` et par le snapshot zod de `src/lib/schedule/published.ts`. Retourne une copie ; `delays` vide → même contenu.
  - `type SlotRef = { dayIndex: number; kind: "round" | "break"; round: number | null; breakIndex: number | null }`.
  - `slotDurations(snapshot: PublishedSnapshot, slot: SlotRef): { playSeconds: number; slotSeconds: number }` — rotation : `playSeconds` = max `workshops[].durationMinutes` des ateliers ayant une rencontre dans ce tour × 60, plafonné à `slotSeconds` ; rupture avec un seul atelier : sa durée ; autre bloc (ou rupture sans/à plusieurs ateliers) : `playSeconds = slotSeconds`. `slotSeconds` = fin − début prévus de l'entrée du déroulé.
  - `type LiveStatus = "idle" | "running" | "paused" | "over"`; `type LiveState = { status: LiveStatus; slot: SlotRef | null; startedAt: string | null; pausedAt: string | null; pausedSeconds: number; playSeconds: number; slotSeconds: number }`.
  - `clockAt(state: LiveState, now: Date): { status: LiveStatus; phase: "play" | "change" | null; remainingSeconds: number; elapsedSeconds: number; playJustEnded: boolean }` — écoulé = (now ou pausedAt) − startedAt − pausedSeconds ; `phase` = play si écoulé < playSeconds (et playSeconds < slotSeconds sinon phase unique « play »), change jusqu'à slotSeconds, puis status `over`, remaining 0 ; `playJustEnded` vrai pendant les 10 s qui suivent la fin de la phase play quand une phase change existe.
  - `nextSlot(snapshot: PublishedSnapshot, dayIndex: number, launched: SlotRef[]): SlotRef | null` — premier créneau du jour (ordre du déroulé `timeline`) non présent dans `launched`.
  - `StandingInput.closedWorkshopIds?: string[]` — les `results` dont `workshopId` y figure sont ignorés (points, joués, V/N/D, buts, cartes) ; repos inchangé (une équipe prévue sur l'atelier n'est pas au repos).

- [ ] **Step 1: Tests** — `shiftInstant("2027-03-08T10:00:00+01:00", 0, [{dayIndex:0, seconds:720, fromStart:"2027-03-08T09:30:00+01:00"}])` → `"2027-03-08T10:12:00+01:00"` ; instant antérieur à `fromStart` inchangé ; autre jour inchangé ; retard négatif −300 → 09:55 ; `shiftSnapshot` sur `tests/fixtures/ranking-snapshot.ts` décale rounds/timeline/plannedAt du jour 0 après fromStart, laisse le jour 1 ; `editDeadline(shiftSnapshot(s, d), m)` d'un tour R dont le suivant est après fromStart = début décalé du suivant. `clockAt` : running à 30 s → play, remaining = playSeconds−30 ; pausé 60 s puis relu 5 min plus tard → écoulé gelé ; pausedSeconds 120 retranché ; au-delà de slotSeconds → over, remaining 0 ; `playJustEnded` vrai à playSeconds+3, faux à +11 ; phase unique quand playSeconds = slotSeconds (pas de change, `playJustEnded` jamais vrai). `slotDurations` : tour avec ateliers 12 et 15 min dans créneau 17 min → {900, 1020} ; 20 min dans 17 → {1020,1020} ; pause repas 45 min → {2700,2700}. `nextSlot` : rien lancé → premier créneau du jour ; après R1 lancé → entrée suivante (bloc éventuel compris). `computeStandings` avec `closedWorkshopIds` : résultats de l'atelier ignorés, rang recalculé, retirer la fermeture rétablit l'identique ; Double point sur atelier fermé ignoré.
- [ ] **Step 2:** `pnpm vitest run tests/unit/live-shift.test.ts tests/unit/live-clock.test.ts tests/unit/standings.test.ts` → FAIL.
- [ ] **Step 3:** Implémenter les fichiers ci-dessus.
- [ ] **Step 4:** Mêmes tests → PASS ; `pnpm lint && pnpm typecheck && pnpm test:unit`.
- [ ] **Step 5:** Commit `feat: domaine du déroulé en direct (retard, chrono, ateliers fermés)`.

### Task 2: Base — déroulé, retards, fermetures, écran, signal temps réel

**Files:**
- Create: `supabase/migrations/20261213001100_live.sql`
- Modify: `src/lib/tournaments/errors.ts`
- Test: `tests/db/live.test.ts`, `tests/db/grants.test.ts` (ajouts)

**Interfaces:**
- Consumes: règle de décalage de Task 1 (reproduite en SQL), `_can_score_table`, `_result_deadline` (4a).
- Produces (noms exacts) :
  - Table `live_state (tournament_id pk → tournaments, status text check in ('idle','running','paused','over'), day_index int, slot_kind text check in ('round','break'), slot_round int, slot_break_index int, started_at timestamptz, paused_at timestamptz, paused_seconds int not null default 0, play_seconds int, slot_seconds int, launched jsonb not null default '[]', screen_mode text not null default 'rotation' check in ('rotation','announcement','podium'), announcement text check (length ≤ 280), updated_at)`.
  - Table `day_delays (tournament_id, day_index, seconds int, from_start timestamptz, updated_at, pk (tournament_id, day_index))`.
  - Colonnes `workshops.closed_at timestamptz null`, `workshops.closed_reason text null` (motif jamais public).
  - Fonction `_shift(p_tournament_id uuid, p_day_index int, p_ts timestamptz) returns timestamptz` — même règle que `shiftInstant` ; `_result_deadline` redéfinie pour décaler les instants qu'elle lit (début du tour suivant, fin + 15 min).
  - RPC (authenticated, `_can_score_table`, tournoi `in_progress` + planning publié à jour sauf `set_screen` qui accepte aussi `finished`) :
    - `live_launch(p_tournament_id uuid, p_day_index int, p_kind text, p_round int, p_break_index int, p_play_seconds int, p_slot_seconds int) returns void` — créneau validé contre l'instantané publié ; `started_at = now()` ; `paused_seconds = 0` ; ajoute le créneau à `launched` (sans doublon) ; retard du jour := `now() − début prévu du créneau` avec `from_start` = ce début prévu. Relancer le créneau déjà en cours dans les 5 s (double clic) ne change rien.
    - `live_pause(p_tournament_id uuid)` (running → paused), `live_resume(p_tournament_id uuid)` (paused → running ; `paused_seconds += durée` ; retard du jour += durée), `live_stop(p_tournament_id uuid)` (→ over).
    - `live_set_delay(p_tournament_id uuid, p_day_index int, p_seconds int, p_from_start timestamptz) returns void` — |p_seconds| ≤ 6 h ; `p_from_start` doit être un début d'entrée du déroulé de ce jour.
    - `set_workshop_closed(p_workshop_id uuid, p_closed boolean, p_reason text) returns void` — motif exigé à la fermeture (`REASON_REQUIRED`), audit `workshop.closed` / `workshop.reopened` sans motif.
    - `set_screen(p_tournament_id uuid, p_mode text, p_announcement text) returns void` — `announcement` exigée en mode announcement.
  - Déclencheur `BEFORE insert or update` sur `match_results` : atelier de la rencontre fermé → `WORKSHOP_CLOSED` ; `create_free_match` sur atelier fermé → `WORKSHOP_CLOSED`.
  - `public_live(p_slug text) returns jsonb` (anon) : `{ tournamentId, serverNow, state: LiveState (Task 1, camelCase, sans launched), launched: SlotRef[], delays: DayDelay[] (fromStart ISO), closedWorkshopIds: uuid[], screen: { mode, announcement } }` ; null si tournoi brouillon ou planning non publié. Jamais `closed_reason`, auteur ni version.
  - Signal : `_notify_live(p_tournament_id uuid)` appelle `realtime.send(jsonb_build_object('at', now()), 'changed', 'tournament:' || p_tournament_id, false)` si `to_regprocedure('realtime.send(jsonb,text,text,boolean)')` existe (sinon rien) ; déclencheurs `after insert/update/delete` (par instruction) sur `match_results`, `match_result_teams`, `story_results`, `tie_draws`, `match_forfeits`, `live_state`, `day_delays`, `workshops` (closed_at), `teams` (forfeit_at). Une erreur du signal ne doit jamais faire échouer l'écriture.
  - Codes : `WORKSHOP_CLOSED`, `LIVE_INVALID_SLOT`, `LIVE_NOT_RUNNING`, `LIVE_NOT_PAUSED`, `DELAY_INVALID`, `SCREEN_INVALID` (+ messages français).

- [ ] **Step 1: Tests DB** : droits (anon : `public_live` seulement ; scorer refusé `FORBIDDEN` ; scorekeeper/chargé acceptés) ; launch crée le retard = now − début prévu (± 2 s) ; double launch < 5 s idempotent ; launch pendant une pause : précédent remplacé, `paused_seconds` 0 ; pause/resume ajoute la durée au retard ; resume sans pause → `LIVE_NOT_PAUSED` ; `_result_deadline` d'un tour R : sans retard = début de R+1, avec retard 720 s à partir du début de R+1 = +12 min (mêmes cas que Task 1) ; `live_set_delay` 7 h → `DELAY_INVALID`, `from_start` inconnu → `DELAY_INVALID` ; fermeture sans motif → `REASON_REQUIRED` ; saisie sur atelier fermé → `WORKSHOP_CLOSED`, après réouverture → acceptée ; `public_live` ne contient ni `closed_reason` ni `closedReason` ni identifiant d'auteur ; `set_screen('announcement', '')` → `SCREEN_INVALID`, 281 caractères refusé ; un déclencheur de signal n'échoue pas quand `realtime.send` lève (simuler en remplaçant temporairement la fonction ou en testant `_notify_live` protégé par `exception when others`).
- [ ] **Step 2:** `pnpm test:db` → FAIL.
- [ ] **Step 3:** Écrire la migration ; codes dans `errors.ts`.
- [ ] **Step 4:** `pnpm supabase db reset && pnpm test:db` → PASS ; `pnpm -s tsx scripts/e2e-setup.ts`.
- [ ] **Step 5:** Commit `feat(db): déroulé en direct, retards, ateliers fermés, écran, signal temps réel`.

### Task 3: Lecture en direct côté navigateur (public, table, écran)

**Files:**
- Create: `src/lib/live/schemas.ts`, `src/lib/live/feed.ts`, `src/lib/live/server-clock.ts`, `src/components/live/useLiveFeed.ts`, `src/components/live/LiveClock.tsx`, `src/components/live/DelayBanner.tsx`
- Modify: `src/components/results/useLiveResults.ts` et `LiveStandings.tsx` (classement avec retards et ateliers fermés), `src/components/results/useStaffResults.ts` et `ScoreTable.tsx` (idem pour la table : égalités, grille)
- Test: `tests/unit/live-feed.test.ts`, `tests/unit/server-clock.test.ts`

**Interfaces:**
- Consumes: `public_live` (Task 2), `shiftSnapshot`, `clockAt`, `closedWorkshopIds` (Task 1), `createRequestGate` (`src/lib/results/polling.ts`).
- Produces:
  - `publicLiveSchema` / `type PublicLive` (zod, forme de `public_live`).
  - `serverOffsetMs(serverNow: string, requestStartedAt: number, responseAt: number): number` (milieu de l'aller-retour) ; `nowFromServer(offsetMs: number): Date`.
  - `startLiveFeed(opts: { fetch: () => PromiseLike<{data: unknown; error: unknown}>; onState: (s: LiveFeedState) => void; intervalMs: number; document: LiveResultsDocument; subscribe?: (onSignal: () => void) => () => void }): () => void` — même contrat que `startLiveResults` (dernière réponse appliquée, tour sauté si lecture en cours, relecture au retour d'onglet, dernières données gardées + `stale`) ; en plus, chaque signal provoque une relecture avec anti-rebond 1 s. `LiveFeedState = { live: PublicLive | null; offsetMs: number; stale: boolean; refreshedAt: Date | null }`.
  - `useLiveFeed(slug: string, opts: { intervalMs: number; realtime: boolean }): LiveFeedState` — client anon ; si `realtime`, s'abonne au canal broadcast `tournament:<tournamentId>` (événement `changed`) une fois l'id connu ; se désabonne au démontage ou au changement de slug.
  - `<LiveClock live offsetMs snapshot size="compact" | "large" />` — tic local 1 s via `clockAt(state, nowFromServer(offset))` ; libellé du créneau, phase (« Jeu » / « Changement de station »), mm:ss, « En attente du lancement » en idle/over.
  - `<DelayBanner delays dayIndex />` — « Retard : +12 min » / « Avance : 5 min » ; rien si 0.
- [ ] **Step 1: Tests** : `startLiveFeed` (minuteurs simulés) — signal → une relecture après 1 s, trois signaux rapprochés → une seule ; sans `subscribe` → relecture à `intervalMs` ; perte de signal (subscribe ne déclenche plus) → relecture périodique continue ; réponse invalide → données gardées + stale ; `serverOffsetMs("…10:00:00.000Z", t0, t0+200)` avec horloge locale en retard de 3 min → +180 000 ± 100 ; `clockAt` alimenté par `nowFromServer` reste juste quand `Date.now` est décalé (Review Focus 1).
- [ ] **Step 2:** FAIL. **Step 3:** implémenter ; classement public et table : `computeStandings({ ...input, snapshot: shiftSnapshot(snapshot, live.delays), closedWorkshopIds: live.closedWorkshopIds, now: nowFromServer(offset) })` ; le classement public lit `public_results` et `public_live` au même rythme (10 s, sans temps réel) ; la table utilise `realtime: true`.
- [ ] **Step 4:** `pnpm lint && pnpm typecheck && pnpm test:unit && pnpm build`.
- [ ] **Step 5:** Commit `feat: lecture en direct du déroulé (chrono, retard, ateliers fermés)`.

### Task 4: Table de marque — pilotage du déroulé, retard, fermeture, écran

**Files:**
- Create: `src/app/staff/table/live-actions.ts`, `src/components/live/LivePanel.tsx`, `src/components/live/WorkshopClosure.tsx`, `src/components/live/ScreenControls.tsx`
- Modify: `src/components/results/ScoreTable.tsx` (panneau en tête), `src/app/staff/saisie/page.tsx` + `src/lib/results/load.ts` (délais et tour courant calculés sur l'instantané décalé ; chrono compact ; atelier fermé : rencontres marquées « Atelier fermé », formulaire masqué), `src/components/results/ScoreGrid.tsx` (colonne d'un atelier fermé barrée)
- Test: `tests/unit/live-actions.test.ts`

**Interfaces:**
- Consumes: RPC Task 2, `slotDurations`, `nextSlot`, `shiftSnapshot` (Task 1), `useLiveFeed`, `LiveClock`, `DelayBanner` (Task 3).
- Produces (server actions, `"use server"`, contrôle de session comme les autres actions de la table) :
  - `launchSlot(input: { tournamentId: string; slot: SlotRef }): Promise<{ ok: true } | ActionFailure>` — lit l'instantané publié côté serveur, calcule `slotDurations` (ne fait jamais confiance à des durées envoyées par le navigateur), appelle `live_launch`.
  - `pauseLive(tournamentId)`, `resumeLive(tournamentId)`, `stopLive(tournamentId)`.
  - `setDelay(input: { tournamentId: string; dayIndex: number; minutes: number; fromStart: string })` — minutes entières −360..360.
  - `setWorkshopClosed(input: { tournamentId: string; workshopId: string; closed: boolean; reason?: string })` — vérifie que l'atelier appartient au tournoi.
  - `setScreen(input: { tournamentId: string; mode: "rotation" | "announcement" | "podium"; announcement?: string })`.
  - Panneau : chrono large ; « Lancer <créneau proposé par nextSlot> » avec liste déroulante des autres créneaux du jour ; « Pause » / « Reprendre » / « Arrêter » ; retard du jour avec « +5 min », « −5 min », champ minutes ; fermeture/réouverture d'atelier avec motif (confirmation, rappel « ses résultats ne comptent plus ») ; écran : annonce (280 car.), « Podium », « Reprendre le défilement », lien « Ouvrir l'écran géant ». Boutons désactivés pendant l'envoi (double clic).
- [ ] **Step 1: Tests** (Supabase simulé, comme `tests/unit/table-actions.test.ts`) : `launchSlot` envoie les durées calculées depuis l'instantané (atelier 15 min, créneau 17 → 900/1020) même si le client en envoie d'autres ; créneau inconnu → `LIVE_INVALID_SLOT` sans RPC ; `setDelay` 400 min → refusé sans RPC ; `setWorkshopClosed` d'un atelier d'un autre tournoi → `FORBIDDEN` sans RPC ; fermeture sans motif → `REASON_REQUIRED` sans RPC ; `setScreen` annonce 281 car. → `SCREEN_INVALID` ; codes RPC traduits.
- [ ] **Step 2:** FAIL. **Step 3:** implémenter (lire les guides Next sur Server Actions). **Step 4:** `pnpm lint && pnpm typecheck && pnpm test:unit && pnpm build` ; captures (ordinateur et Pixel 7) du panneau en `running`, `paused`, atelier fermé.
- [ ] **Step 5:** Commit `feat: table de marque, pilotage du déroulé, retard, atelier fermé, écran`.

### Task 5: Pages publiques — horaires décalés, chrono, atelier fermé

**Files:**
- Create: `src/components/live/LiveProvider.tsx` (contexte : `useLiveFeed(slug, { intervalMs: 10000, realtime: false })`), `src/components/live/ShiftedTime.tsx`
- Modify: `src/app/t/[slug]/planning/page.tsx`, `src/app/t/[slug]/equipe/[numero]/page.tsx`, `src/app/t/[slug]/atelier/[id]/page.tsx`, `src/app/t/[slug]/classement/page.tsx`, composants d'affichage d'heure qu'ils utilisent
- Test: `tests/unit/shifted-time.test.ts`

**Interfaces:**
- Consumes: `LiveProvider` lit `public_live` ; `shiftInstant` (Task 1) ; `LiveClock`, `DelayBanner` (Task 3).
- Produces: `<ShiftedTime iso dayIndex />` — heure décalée (HH:MM Paris) et, si différente, heure prévue barrée (`<s>`) ; sans données live : heure prévue. Fonction pure testée `shiftedLabel(iso, dayIndex, delays): { shown: string; planned: string | null }`.
  - Pages : bandeau `DelayBanner` + `LiveClock` compact (classement, équipe) ; atelier fermé : page atelier « Atelier fermé » en tête, grille/parcours barrent l'atelier (« fermé »). Le rendu serveur reste celui de l'instantané (aucun calcul de décalage serveur).
- [ ] **Step 1: Tests** `shiftedLabel` : retard 12 min après fromStart → `{shown:"10:12", planned:"10:00"}` ; avant fromStart → `{shown:"10:00", planned:null}` ; retard 0 → planned null.
- [ ] **Step 2-4:** FAIL → implémenter → `pnpm lint && pnpm typecheck && pnpm test:unit && pnpm build` ; captures Pixel 7 (parcours d'équipe décalé, atelier fermé).
- [ ] **Step 5:** Commit `feat: pages publiques, horaires décalés, chrono et atelier fermé`.

### Task 6: Écran géant `/t/[slug]/ecran`

**Files:**
- Create: `src/app/t/[slug]/ecran/page.tsx`, `src/components/screen/{PresenterScreen.tsx,ScreenStandings.tsx,ScreenRecent.tsx,ScreenNext.tsx,ScreenPodium.tsx,ScreenAnnouncement.tsx,StationAlert.tsx}`, `src/lib/live/screen-views.ts`
- Modify: `src/app/t/[slug]/page.tsx` (lien « Écran géant » discret), table (lien déjà en Task 4)
- Test: `tests/unit/screen-views.test.ts`

**Interfaces:**
- Consumes: `useLiveFeed(slug, { intervalMs: 10000, realtime: true })` (relecture de secours 10 s, signal sinon) ; `public_results` relu sur signal et toutes les 10 s ; `computeStandings` sur instantané décalé + ateliers fermés ; `clockAt`, `LiveClock size="large"`.
- Produces: `screenViews(input: { categories: {id,label}[]; standings: Record<string, StandingRow[]>; rowsPerPage: number }): ScreenView[]` avec `ScreenView = { kind: "standings"; categoryId: string; page: number; pages: number } | { kind: "recent" } | { kind: "next" }` — une vue par page de classement de chaque catégorie, puis derniers résultats, puis prochain évènement ; `rowsPerPage` = 10 [Proposition]. `podiumRows(standings): Record<string, StandingRow[]>` (rang ≤ 3, ex æquo inclus).
  - Écran 16:9 : bandeau (nom, `LiveClock` large, `DelayBanner`) ; vues tournantes toutes les 15 s en mode `rotation` ; `announcement` → texte plein écran ; `podium` → podiums par catégorie ; `StationAlert` plein écran pendant `playJustEnded` ; bouton « Activer le son » (bip WebAudio à la fin de la phase jeu, état gardé en `localStorage` protégé par try/catch) ; bouton plein écran ; « Connexion perdue » discret si `stale`. Aucune donnée de joueur·se.
- [ ] **Step 1: Tests** `screenViews` : 2 catégories de 14 et 6 équipes, 10 par page → [A p1/2, A p2/2, B p1/1, recent, next] ; catégorie vide ignorée ; `podiumRows` avec ex æquo à la 3e place → 4 lignes.
- [ ] **Step 2-4:** FAIL → implémenter → vérifications ; captures 1920×1080 : rotation, annonce, podium, alerte.
- [ ] **Step 5:** Commit `feat: écran géant en direct`.

### Task 7: Parcours bout en bout, documentation, production

**Files:**
- Create: `tests/e2e/live.spec.ts`
- Modify: `docs/deploiement.md`

- [ ] **Step 1: E2E** : tournoi publié et démarré (réutiliser l'installation de `tests/e2e/results.spec.ts`) ; la table lance le tour 1 → l'écran géant (autre page) affiche le chrono en marche en ≤ 3 s ; pause → chrono figé sur l'écran ; reprise → retard affiché sur la page équipe publique (≤ 12 s) avec heure prévue barrée ; « +5 min » → horaires décalés ; fermeture d'un atelier ayant un résultat → classement public sans ces points, saisie refusée « Atelier fermé » ; réouverture → points revenus ; annonce → texte sur l'écran ; podium → podium ; aucun motif de fermeture dans le HTML ni dans `public_live`.
- [ ] **Step 2:** suite e2e complète → PASS.
- [ ] **Step 3:** `docs/deploiement.md` : migration `20261213001100` (ordre : migration, vérifications SQL — anon exécute `public_live` mais aucune des RPC de pilotage ; `select count(*) from public.live_state` = 0 —, Realtime : vérifier que le canal broadcast fonctionne, fusion).
- [ ] **Step 4:** Commit `test(e2e)+docs: module 4b`.
- [ ] **Step 5 (contrôleur) :** appliquer la migration en production, vérifier, PR puis fusion sur demande du porteur.

## Hors de ce plan
Phase finale (module 5) ; statistiques (module 6) ; temps réel des téléphones du public.
