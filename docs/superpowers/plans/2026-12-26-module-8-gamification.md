# Module 8 — Gamification : plan de réalisation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Défis d'équipe et collectifs calculés depuis les données existantes, trophées enregistrés à la clôture avec leur rareté, badges de fidélité publics par équipe, carte d'équipe PNG et animations de l'écran géant.

**Architecture:** Approche mixte (spec § 3). Fonctions pures dans `src/domain/gamification/` (calcul pendant le tournoi, dans le navigateur comme le classement) ; une migration ajoute figement 24 h (`pg_cron`), contrôle de présence au lancement (déclencheur sur `live_state`), tables de trophées écrites par le client service et une lecture publique unique `public_gamification(p_slug)` ; la clôture écrit les trophées avant de passer le tournoi en « Terminé ».

**Tech Stack:** Next.js 16.4.6 (lire `node_modules/next/dist/docs/` avant d'écrire du code, AGENTS.md), React 19, TypeScript, Tailwind 4, zod 4, Supabase (Postgres, RLS, RPC, pg_cron), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-26-module-8-gamification-design.md`

## Global Constraints

- Aucun nom ni prénom de joueur·se dans une lecture publique, une page publique, l'écran géant ou la carte PNG (spec § 2, § 4, § 9).
- Badge « Autre département » jamais en public (spec § 4).
- Le figement 24 h n'est qu'une photo de la liste pour juger « Tous présents » : il ne bloque, ne retarde ni ne signale aucune modification des inscriptions, des équipes ou des statuts, possibles jusqu'au dernier moment comme aujourd'hui (une modification fait seulement rater le défi). Aucun contrôle, déclencheur ou politique existant n'est modifié pour lui (décision du porteur, 2026-12-26).
- Aucune saisie supplémentaire sur le terrain ; le barème, le classement et le planning ne changent pas (spec § 1).
- Issue d'une rencontre = `TeamPoints.outcome` tel que calculé aujourd'hui ; `none` sauté ; rencontre avec au moins une équipe forfait ignorée ; seules les phases `rotation` et `rupture` comptent ; ateliers fermés ignorés (spec § 3 bis).
- Ordre des rencontres d'une équipe : ordre de `snapshot.timeline` (tour, puis pause de rupture), jamais l'ordre de saisie.
- Référence de classement : le groupe de rencontre (`groupId`).
- Codes exacts, défis d'équipe : `serie`, `invaincus`, `equilibristes`, `meilleure_attaque`, `remontada`, `muraille`, `rebond`, `finisseurs`, `briseurs`, `tir_groupe`, `demarrage`. Défis collectifs : `personne_banc`, `zero_forfait`, `dans_les_temps`, `tous_presents`, `suspense`.
- Seuils exacts : Série 3 victoires de suite ; Invaincus ≥ 3 rencontres avec issue ; Équilibristes ≥ 2/3 de nuls sur ≥ 3 rencontres avec issue ; Muraille 3 rencontres à 0 but encaissé ; Rebond 2 fois ; Finisseurs 3 dernières ; Briseurs ≥ 2 ruptures toutes gagnées ; Tir groupé ≥ 3 rencontres à score toutes > 0 ; Démarrage canon 2 premières ; Remontada groupe ≥ 6 équipes, 2 dernières places puis rang ≤ `ceil(n/3)` ; Dans les temps ≤ 900 s ; Suspense groupe ≥ 3 équipes, écart ≤ `REST_POINTS` (= `versus.win` du barème par défaut, 4).
- Animations : au moins 180 000 ms entre deux débuts ; durée 9 000 ms ; priorité collectif > `remontada`/`invaincus` > autres ; jamais pendant `StationAlert`/`PeriodEndAlert` ni en mode `announcement`/`podium` ; rien d'annoncé au premier calcul après chargement ; une disparition n'est jamais annoncée.
- Badges publics : 18 px fixes (jamais animés) dans les listes, se chevauchent au lieu de passer à la ligne, ordre du palier le plus haut au plus bas ; taille normale (28 px, animée, fixe sous `prefers-reduced-motion` et à l'impression) sur la page de l'équipe.
- Trophées en liste : icônes 18 px, au plus 3 puis « +n ». Rareté : « n % des équipes du tournoi », ou « n % des équipes de la saison » dès 3 tournois clos du même comité, même saison, même dispositif.
- Charte module 7 : noir `#111111`, blanc `#FFFFFF`, jaune `#FFD400`, rouge `#E4002B`, Bebas Neue pour les titres et chiffres.
- Textes de l'interface en français, écriture inclusive du site (joueur·ses).
- Toute nouvelle fonction SQL : `security definer`, `set search_path = ''`, `revoke all … from public, anon, authenticated, service_role` puis `grant` explicite.
- Commits terminés par :
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
  `Claude-Session: https://claude.ai/code/session_01XdQTHsKyrQScgySxeEBznR`
- Vérifications : `pnpm typecheck`, `pnpm lint`, `pnpm test:unit`, `pnpm test:db` (Postgres local), e2e `pnpm exec playwright test <fichier> --trace off`.

## Review Focus

1. Tournoi sans aucun résultat ni lancement (avant le jour J) : toute la carte en silhouette (`pending`), barre à 0 %, aucune animation, aucune erreur → test « état initial » (Task 1) et e2e (Task 11).
2. Correction de score qui retire un défi pendant le tournoi : le défi redevient `pending`/`failed`, rien n'est annoncé, puis s'il revient il est annoncé une fois → tests `newEvents` (Task 4).
3. Équipe arrivée en cours de tournoi (`fromRound`) ou absente à des tours (`absentRounds`) : « à la fin » s'évalue sur ses seules rencontres prévues dans l'instantané, pas sur toutes → test (Task 1).
4. Tournoi clos avec des rencontres sans résultat : les défis « à la fin » sont évalués sur ce qui a été joué (`closed: true`), aucun ne reste `pending` dans les trophées enregistrés → test (Task 1, Task 6).
5. Lecture `public_gamification` en erreur ou illisible : pages et écran s'affichent sans badges ni défis collectifs liés au figement (Tous présents `not_offered`), jamais d'écran blanc → test du lecteur (Task 6).

---

## Fichiers

| Fichier | Rôle |
|---|---|
| `src/domain/gamification/types.ts` | types d'entrée et d'état, codes |
| `src/domain/gamification/sequence.ts` | rencontres comptées par équipe, dans l'ordre ; rencontres prévues |
| `src/domain/gamification/team.ts` | défis d'équipe sauf Meilleure attaque et Remontada |
| `src/domain/gamification/history.ts` | classements après chaque tour ; Remontada ; Suspense |
| `src/domain/gamification/best-attack.ts` | Meilleure attaque de l'atelier |
| `src/domain/gamification/collective.ts` | défis collectifs, avancement |
| `src/domain/gamification/compute.ts` | `computeGamification` |
| `src/domain/gamification/catalogue.ts` | noms, règles courtes, priorités |
| `src/domain/gamification/animations.ts` | événements nouveaux, file et choix de l'animation |
| `supabase/migrations/20261231002600_gamification.sql` | figement, contrôle de présence, trophées, lecture publique |
| `src/lib/gamification/schemas.ts`, `projection.ts`, `fetch.ts`, `store.ts` | lecture zod, projection de l'instantané, lecture, écriture des trophées |
| `src/components/gamification/*` | badges d'équipe, écussons, carte de défis, défis collectifs, trophées, carte PNG, hook |
| `src/components/screen/*` | bandeau, vue « Défis du tournoi », animation |

---

### Task 1: Domaine — séquence des rencontres et défis d'équipe simples

**Files:**
- Create: `src/domain/gamification/types.ts`, `src/domain/gamification/sequence.ts`, `src/domain/gamification/team.ts`
- Test: `tests/unit/gamification/fixture.ts`, `tests/unit/gamification/team.test.ts`

**Interfaces:**
- Produces (`types.ts`) :
```ts
export type TeamChallengeCode = "serie" | "invaincus" | "equilibristes" | "meilleure_attaque" | "remontada"
  | "muraille" | "rebond" | "finisseurs" | "briseurs" | "tir_groupe" | "demarrage";
export type CollectiveCode = "personne_banc" | "zero_forfait" | "dans_les_temps" | "tous_presents" | "suspense";
export type ChallengeState = "pending" | "won" | "failed";
export type CollectiveState = ChallengeState | "not_offered";
export type TeamChallenge = { code: TeamChallengeCode; workshopId?: string; state: ChallengeState };
export type GamificationSlot = { dayIndex: number; kind: "round" | "break"; round: number | null; breakIndex: number | null; start: string };
export type GamificationSnapshot = {
  /** Tours et pauses de rupture, dans l'ordre de la timeline. */
  slots: GamificationSlot[];
  matches: { phase: "rotation" | "rupture"; round: number | null; breakIndex: number | null; workshopId: string; groupId: string; teamIds: string[] }[];
  teams: { teamId: string; categoryId: string }[];
  categories: { id: string; groupId: string }[];
  days: { dayIndex: number; categoryIds: string[] | null }[];
  workshops: { id: string; label: string }[];
};
export type GamificationResult = { phase: "rotation" | "rupture"; round: number | null; breakIndex: number | null; workshopId: string; groupId: string;
  teams: { teamId: string; outcome: "win" | "draw" | "loss" | "none"; goalsFor: number | null; goalsAgainst: number | null; forfeit: boolean; points: number; score: number | null; card: string | null }[] };
export type GamificationInput = {
  snapshot: GamificationSnapshot;
  standings: StandingsSnapshot;                 // domain/ranking/standings
  results: Omit<PublicResultsLike, "results"> & { results: GamificationResult[] }; // champs de StandingInput : story, teamStatus, forfeitSince, draws, classicWorkshopIds, tieBreakers, bonus
  live: { launched: { dayIndex: number; kind: "round" | "break" | "final"; round: number | null; breakIndex: number | null }[]; delays: DayDelay[]; closedWorkshopIds: string[] } | null;
  presence: { freeze: { teamIds: string[] } | null; checks: { dayIndex: number; ok: boolean }[] } | null;
  /** Ateliers à score (règle `versus`), lus par `public_gamification`. */
  scoredWorkshopIds: string[];
  /** Tournoi terminé ou archivé : tout ce qui reste « à la fin » est évalué. */
  closed: boolean;
};
export type GamificationState = {
  teams: Record<string, TeamChallenge[]>;
  collective: { code: CollectiveCode; state: CollectiveState }[];
  progress: { played: number; planned: number };
};
```
  `PublicResultsLike` est défini dans `types.ts` comme le sous-ensemble de `StandingInput` (`story`, `teamStatus`, `forfeitSince`, `draws`, `classicWorkshopIds`, `tieBreakers`, `bonus`) ; `PublicResults` (lib) doit le satisfaire sans conversion.
- Produces (`sequence.ts`) :
  - `slotIndex(snapshot, r: { phase; round; breakIndex }): number` — index dans `snapshot.slots`, −1 si absent.
  - `countedResults(input): GamificationResult[]` — phases comptées, ateliers fermés retirés, triés par `slotIndex`.
  - `teamSequence(input, teamId): { result: GamificationResult; mine: GamificationResult["teams"][number]; slot: number }[]` — rencontres comptées de l'équipe, sans les rencontres avec forfait.
  - `plannedCount(input, teamId): number` — rencontres de l'équipe dans `snapshot.matches`, hors ateliers fermés.
  - `teamFinished(input, teamId): boolean` — `closed`, ou résultats (forfaits compris) ≥ `plannedCount`.
- Produces (`team.ts`) : `simpleTeamChallenges(input, teamId): TeamChallenge[]` — un élément par code de `serie`, `invaincus`, `equilibristes`, `muraille`, `rebond`, `finisseurs`, `briseurs`, `tir_groupe`, `demarrage`, dans cet ordre. Une équipe au statut `forfeit` : tous `failed`.

- [ ] **Step 1: Write the fixture builder `tests/unit/gamification/fixture.ts`**

`buildInput(spec: { teams: { id: string; group?: string }[]; slots: ("r1" | "r2" | … | "b0" | "b1")[]; matches: { slot: string; workshop: string; teams: string[] }[]; results: { slot: string; workshop: string; outcomes: Record<string, "W" | "D" | "L" | "N">; goals?: Record<string, number>; forfeit?: string[] }[]; closed?: boolean; closedWorkshops?: string[]; status?: Record<string, "confirmed" | "present" | "forfeit"> }): GamificationInput`. Les slots `rN` sont des tours (`round: N`), `bN` des pauses de rupture (`breakIndex: N`), un jour unique, une heure de début croissante par slot ; les résultats en `goals` donnent `goalsFor`, et `goalsAgainst` = buts de l'autre équipe (duel à 2 équipes).

- [ ] **Step 2: Write the failing tests `tests/unit/gamification/team.test.ts`**

```ts
const state = (i: GamificationInput, t: string, code: TeamChallengeCode) =>
  simpleTeamChallenges(i, t).find((c) => c.code === code)!.state;

it("état initial : tout pending", () => { /* 4 slots prévus, 0 résultat */ expect(simpleTeamChallenges(i, "A").every((c) => c.state === "pending")).toBe(true); });
it("serie : W W N W → won (none sauté)", ...expect(state(i, "A", "serie")).toBe("won"));
it("serie : W W L W, tout joué → failed", ...);
it("invaincus : W D W fin → won ; W L W → failed dès la défaite", ...);
it("invaincus : 2 rencontres seulement, fin → failed", ...);
it("equilibristes : D D W fin → won ; D W W fin → failed", ...);
it("muraille : 0 but encaissé à r1, r3, r4 (pas de suite) → won dès r4", ...);
it("rebond : L W L W → won ; L W seul puis fin → failed", ...);
it("finisseurs : L W W W fin → won ; W W W L fin → failed ; avant la fin → pending", ...);
it("briseurs : ruptures b0 W, b1 W → won ; une seule rupture → failed à la fin", ...);
it("tir_groupe : scores 2,1,3 → won à la fin ; 2,0,3 → failed dès le 0", ...);
it("demarrage : W W → won ; W L → failed ; 1 rencontre → pending", ...);
it("ordre de la timeline, pas l'ordre du tableau des résultats", /* résultats fournis r3,r1,r2 */ ...);
it("rencontre avec forfait ignorée (victoire par forfait ne compte pas)", ...);
it("équipe fromRound : 2 rencontres prévues, 2 jouées → finished", /* teamFinished true */ ...);
it("closed : rencontres manquantes, évalué sur ce qui est joué, rien pending", ...);
it("équipe forfait : tous failed", ...);
```
Chaque `it` construit son entrée avec `buildInput` et vérifie l'état exact écrit dans son titre.

- [ ] **Step 3: Run** `pnpm vitest run tests/unit/gamification/team.test.ts` — Expected: FAIL (module introuvable).

- [ ] **Step 4: Implement `types.ts`, `sequence.ts`, `team.ts`.** Règle générale : `won` dès que la condition est remplie et ne peut plus se perdre (défis « dès … ») ; pour les défis « à la fin », `pending` tant que `!teamFinished`, sauf échec déjà certain (`invaincus` dès une défaite, `tir_groupe` dès un 0, `briseurs` dès une rupture non gagnée, `demarrage` dès que l'une des 2 premières n'est pas une victoire) ; quand l'équipe a fini, tout ce qui n'est pas `won` est `failed`.

- [ ] **Step 5: Run** the same command — Expected: PASS. Puis `pnpm typecheck`.

- [ ] **Step 6: Commit** `feat(gamification): séquence des rencontres et défis d'équipe`.

---

### Task 2: Domaine — Meilleure attaque, classements par tour, Remontada, Suspense

**Files:**
- Create: `src/domain/gamification/best-attack.ts`, `src/domain/gamification/history.ts`
- Test: `tests/unit/gamification/best-attack.test.ts`, `tests/unit/gamification/history.test.ts`

**Interfaces:**
- Consumes: `countedResults`, `slotIndex`, `teamSequence` (Task 1) ; `computeStandings`, `REST_POINTS` (`src/domain/ranking/standings.ts`).
- Produces:
  - `bestAttack(input): Record<string, TeamChallenge[]>` — par équipe, un `{ code: "meilleure_attaque", workshopId, state }` par atelier de `scoredWorkshopIds` où l'équipe a au moins une rencontre prévue.
  - `standingsAfterRound(input, groupId: string, round: number): { teamId: string; points: number }[]` — classement du groupe (ordre de `computeStandings`), équipes `forfeit` retirées ; résultats : rotations de tour ≤ `round` et ruptures dont le slot est avant le slot du tour `round + 1` (ou toutes si `round` est le dernier) ; `now` = fin prévue du tour `round` (`standings.rounds`) ; `story: []`.
  - `remontada(input): Record<string, ChallengeState | null>` — par équipe retenue ; `null` = non proposée (groupe de moins de 6 équipes retenues non forfait) : `computeGamification` ne met alors pas `remontada` dans la liste de l'équipe (un défi impossible n'apparaît pas en silhouette).
  - `suspense(input): CollectiveState`.

- [ ] **Step 1: Write failing tests**

`best-attack.test.ts` :
```ts
it("moyenne sur 2 rencontres du même atelier : A (3+1)/2=2 > B 1.5 → A won, B failed", ...);
it("égalité de moyenne → partagé (deux won)", ...);
it("atelier pas fini pour le groupe → tous pending", ...);
it("moyenne max 0 → personne (tous failed)", ...);
it("atelier hors scoredWorkshopIds → aucun élément", ...);
it("une ligne par atelier à score de l'équipe", ...);
it("groupes séparés : un vainqueur par groupe", ...);
```
`history.test.ts` :
```ts
it("remontada : groupe de 5 équipes → null (non proposée) pour tous", ...);
it("remontada : 6 équipes, A 6e après r1 puis 2e après r3 → won (rang ≤ ceil(6/3)=2)", ...);
it("remontada : reste won si A redescend 5e après r4", ...);
it("remontada : 1er tiers sans être passé par les 2 dernières places → failed à la fin", ...);
it("remontada : équipe forfait retirée du classement et de n", ...);
it("standingsAfterRound : rupture b0 placée après r1 compte avec r1, pas avant", ...);
it("suspense : écart 1er-2e = 4 avant le dernier tour → won après le dernier tour", ...);
it("suspense : écart 6 dans tous les groupes → failed après les derniers tours ; pending avant", ...);
it("suspense : groupe de 2 équipes ignoré", ...);
```
- [ ] **Step 2: Run** `pnpm vitest run tests/unit/gamification/best-attack.test.ts tests/unit/gamification/history.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.** Atelier « terminé pour le groupe » : nombre de résultats (forfaits compris) de cet atelier et de ce groupe ≥ nombre de rencontres prévues de cet atelier et de ce groupe dans `snapshot.matches`, ou `closed`. Remontada `failed` quand l'équipe a fini (`teamFinished`) sans l'avoir obtenue ; `null` si groupe < 6 équipes retenues non forfait. Un tour compte pour la Remontada seulement si l'équipe y a au moins une rencontre jouée cumulée (≥ 1 au total jusqu'à ce tour). Suspense : par groupe, tour de référence = avant-dernier tour du groupe (le plus grand `round` des rencontres de rotation du groupe, moins un) ; `won` dès qu'un groupe éligible a son dernier tour entièrement joué et que l'écart au tour de référence était ≤ `REST_POINTS` ; `failed` quand tous les groupes éligibles ont fini sans ça ; groupe à un seul tour ignoré.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(gamification): meilleure attaque, remontada, suspense`.

---

### Task 3: Domaine — défis collectifs et avancement

**Files:**
- Create: `src/domain/gamification/collective.ts`
- Test: `tests/unit/gamification/collective.test.ts`

**Interfaces:**
- Consumes: Task 1, `suspense` (Task 2), `shiftInstant`-like logic of `src/domain/live/shift.ts` (exporter `delaySeconds` s'il ne l'est pas, sans changer son comportement).
- Produces:
  - `progress(input): { played: number; planned: number }` — `planned` = rencontres comptées de `snapshot.matches` hors ateliers fermés ; `played` = résultats correspondants (forfaits compris).
  - `collectiveChallenges(input): { code: CollectiveCode; state: CollectiveState }[]` — dans l'ordre `personne_banc`, `zero_forfait`, `dans_les_temps`, `tous_presents`, `suspense`.

- [ ] **Step 1: Write failing tests**
```ts
it("personne_banc : chaque équipe retenue non forfait a ≥ 1 victoire → won même avant la fin", ...);
it("personne_banc : une équipe sans victoire quand tout est joué → failed", ...);
it("zero_forfait : pending tant que tout n'est pas joué ; won à la fin sans forfait", ...);
it("zero_forfait : une équipe au statut forfait → failed immédiatement", ...);
it("dans_les_temps : 2 jours, retards 600 s et −300 s au dernier tour → won (600 ≤ 900, avance comptée 0)", ...);
it("dans_les_temps : 600 + 400 → failed ; dernier tour du dernier jour pas lancé → pending", ...);
it("tous_presents : pas de figement → not_offered", ...);
it("tous_presents : figement {A,B}, checks jour 0 ok, statuts A,B present, un seul jour → won", ...);
it("tous_presents : check ok=false → failed", ...);
it("tous_presents : équipe C ajoutée (retenue, pas au figement) → failed ; B forfait → failed", ...);
it("tous_presents : 2 jours, seul le jour 0 contrôlé → pending", ...);
it("tous_presents : presence null (lecture en erreur) → not_offered", ...);
it("progress : 3 rencontres prévues dont 1 atelier fermé, 1 jouée → {played: 1, planned: 2}", ...);
```
- [ ] **Step 2: Run** `pnpm vitest run tests/unit/gamification/collective.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.** `dans_les_temps` : pour chaque jour ayant des tours, dernier tour du jour = dernier slot `round` du jour dans `snapshot.slots` ; retard du jour = secondes de `live.delays` applicables à son début prévu (même règle que `shiftInstant`), compté `max(0, …)` ; évalué quand le dernier tour du dernier jour figure dans `live.launched` (ou `closed`) ; `live === null` → `pending` (ou `failed` si `closed`). `tous_presents` : jours = jours ayant au moins un slot `round` ; « équipes retenues » = statut `confirmed` ou `present` dans `teamStatus` ; changé si l'ensemble des retenues ≠ ensemble figé ; `won` quand chaque jour a un check `ok` et rien n'a changé.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(gamification): défis collectifs et avancement`.

---

### Task 4: Domaine — calcul complet, catalogue, animations

**Files:**
- Create: `src/domain/gamification/compute.ts`, `src/domain/gamification/catalogue.ts`, `src/domain/gamification/animations.ts`
- Test: `tests/unit/gamification/compute.test.ts`, `tests/unit/gamification/animations.test.ts`

**Interfaces:**
- Produces:
  - `computeGamification(input: GamificationInput): GamificationState` — `teams[teamId]` pour chaque équipe de `teamStatus` présente dans l'instantané : simples (Task 1) + `remontada` (sauf si non proposée) + lignes `meilleure_attaque` ; ordre = ordre de `TEAM_CHALLENGES`.
  - `catalogue.ts` :
```ts
export const TEAM_CHALLENGES: { code: TeamChallengeCode; name: string; rule: string }[];
export const COLLECTIVE_CHALLENGES: { code: CollectiveCode; name: string; rule: string }[];
export function challengePriority(e: ChallengeEvent): 0 | 1 | 2; // collectif 0, remontada/invaincus 1, autres 2
```
  Noms exacts : Série, Invaincus, Équilibristes, Meilleure attaque, Remontada, Muraille, Rebond, Finisseurs, Briseurs de codes, Tir groupé, Démarrage canon ; Personne sur le banc, Zéro forfait, Dans les temps, Tous présents, Suspense. Règles courtes (copie) : « 3 victoires de suite » ; « Aucune défaite sur le tournoi » ; « Au moins 2/3 de matchs nuls » ; « Meilleure moyenne de buts sur l'atelier » ; « Passer des 2 dernières places au premier tiers du groupe » ; « 3 matchs sans encaisser de but » ; « 2 fois une victoire juste après une défaite » ; « Gagner les 3 derniers matchs » ; « Gagner toutes ses ruptures » ; « Marquer à chaque match » ; « Gagner les 2 premiers matchs » ; « Chaque équipe gagne au moins un match » ; « Aucun forfait » ; « 15 min de retard au plus sur le tournoi » ; « Toutes les équipes prévues la veille sont là » ; « Un groupe se joue au dernier tour ».
  - `animations.ts` :
```ts
export type ChallengeEvent = { kind: "team"; code: TeamChallengeCode; teamId: string; workshopId?: string } | { kind: "collective"; code: CollectiveCode };
export const ANIMATION_GAP_MS = 180_000;
export const ANIMATION_MS = 9_000;
export function newEvents(prev: GamificationState | null, next: GamificationState): ChallengeEvent[]; // passages vers "won" seulement ; prev null → []
export type AnimationGroup = { kind: "team" | "collective"; code: TeamChallengeCode | CollectiveCode; workshopId?: string; teamIds: string[] };
export function pickAnimation(queue: ChallengeEvent[], opts: { now: number; lastStartedAt: number | null; blocked: boolean }):
  { show: AnimationGroup[] | null; queue: ChallengeEvent[] };
```
  `pickAnimation` : rien si `blocked`, file vide ou `now − lastStartedAt < ANIMATION_GAP_MS` ; sinon toute la file regroupée par (kind, code, workshopId), groupes triés par `challengePriority` puis ordre d'arrivée ; la file est vidée.

- [ ] **Step 1: Write failing tests**
`compute.test.ts` : un tournoi à 6 équipes sur 4 tours construit par `buildInput` → les états de chaque équipe égalent ceux attendus (table écrite dans le test), `collective` a 5 éléments dans l'ordre fixé, `progress` exact ; `PublicResults` du module `src/lib/results/schemas.ts` est assignable à `GamificationInput["results"]` (`const _t: GamificationInput["results"] = {} as PublicResults;` doit compiler).
`animations.test.ts` :
```ts
it("prev null → aucun événement (chargement de l'écran)", ...);
it("pending → won annoncé ; won → won non ; won → pending non ; pending → won → pending → won : annoncé 2 fois", ...);
it("pickAnimation : bloqué → null, file conservée", ...);
it("pickAnimation : 2 min après la précédente → null ; 3 min → affiche", ...);
it("regroupe 3 équipes Muraille en un groupe ; collectif avant remontada avant muraille", ...);
it("Meilleure attaque de 2 ateliers → 2 groupes distincts", ...);
```
- [ ] **Step 2: Run** `pnpm vitest run tests/unit/gamification` — Expected: FAIL sur les nouveaux fichiers.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm vitest run tests/unit/gamification && pnpm typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(gamification): calcul complet, catalogue, animations`.

---

### Task 5: Base de données — figement, contrôle de présence, trophées, lecture publique

**Files:**
- Create: `supabase/migrations/20261231002600_gamification.sql`
- Test: `tests/db/gamification.test.ts` ; `tests/db/badges.test.ts` doit rester vert sans modification.

**Interfaces:**
- Produces (SQL) :
  - `public._player_history(p_tournament_id uuid) returns table (player_id uuid, team_id uuid, previous int, other_committee boolean)` — le corps actuel de `tournament_player_badges` (migration `20261228002300`), sans contrôle de droits ; `tournament_player_badges` est recréée pour s'appuyer dessus (même sortie, mêmes droits). Aucun `grant` sur `_player_history`.
  - Table `public.presence_freezes (tournament_id uuid primary key references tournaments on delete cascade, team_ids uuid[] not null, frozen_at timestamptz not null default now())`.
  - Table `public.presence_checks (tournament_id uuid references tournaments on delete cascade, day_index int not null, ok boolean not null, checked_at timestamptz not null default now(), primary key (tournament_id, day_index))`.
  - `public.freeze_tournament_presence() returns int` — pour chaque tournoi au statut ni `draft`, ni `finished`, ni `archived`, avec planning publié, sans figement, où `T` = plus petit `start` des entrées `kind = 'round'` de `published_snapshot->'timeline'` vérifie `now() >= T − 24 h`, `now() < T` et `published_at <= T − 24 h` : insère les équipes au statut `confirmed` ou `present`. Renvoie le nombre de figements. Planifiée : `select cron.schedule('freeze-tournament-presence', '7 * * * *', 'select public.freeze_tournament_presence()')`.
  - Déclencheur `after insert or update of launched on public.live_state` : pour chaque élément de `launched` de `kind = 'round'` dont le jour n'a pas de ligne `presence_checks` et pour un tournoi qui a un figement : insère `ok` = toutes les équipes figées dont la catégorie joue ce jour-là (`published_snapshot->'days'[…]->'categoryIds'`, null = toutes) ont `teams.status = 'present'`.
  - Table `public.round_launch_delays (tournament_id uuid references tournaments on delete cascade, day_index int not null, round int not null, seconds int not null, primary key (tournament_id, day_index, round))` : retard du jour au lancement de chaque tour (ruling R13). Le déclencheur sur `live_state` est un **constraint trigger `deferrable initially deferred`** (il s'exécute à la validation, après l'écriture de `day_delays` par `live_launch`) : pour chaque nouvel élément `kind = 'round'` de `launched`, il insère (sans écraser une ligne existante) `seconds` = `day_delays.seconds` du jour (0 sans ligne), et fait le contrôle de présence ci-dessus.
  - Tables `public.team_trophies (tournament_id uuid references tournaments on delete cascade, team_id uuid references teams on delete cascade, code text not null check (code in (<11 codes>)), workshop_id uuid references workshops on delete cascade, unique nulls not distinct (tournament_id, team_id, code, workshop_id))` et `public.tournament_challenges (tournament_id uuid references tournaments on delete cascade, code text not null check (code in (<5 codes>)), state text not null check (state in ('won', 'failed', 'not_offered')), primary key (tournament_id, code))`. RLS activée, aucune politique : lecture par la seule RPC publique.
  - `public.store_tournament_trophies(p_tournament_id uuid, p_teams jsonb, p_collective jsonb) returns void` — `p_teams` : `[{teamId, code, workshopId|null}]`, `p_collective` : `[{code, state}]` ; supprime puis insère dans une transaction ; refuse (`TROPHY_TEAM_INVALID`) une équipe ou un atelier d'un autre tournoi. `grant execute … to service_role` seulement.
  - `public.public_gamification(p_slug text) returns jsonb` — null si tournoi `draft` ou introuvable ; sinon :
```json
{ "badges": [{ "teamId": "…", "previous": [10, 3, 1] }],
  "scoredWorkshopIds": ["…"],
  "freeze": { "teamIds": ["…"] } | null,
  "checks": [{ "dayIndex": 0, "ok": true }],
  "launchDelays": [{ "dayIndex": 0, "round": 3, "seconds": 420 }],
  "trophies": null | { "teams": [{ "teamId": "…", "code": "serie", "workshopId": null }],
                        "collective": [{ "code": "zero_forfait", "state": "won" }],
                        "rarity": { "scope": "tournament" | "season", "teams": 24, "counts": { "serie": 3 } } } }
```
  `badges` : équipes au statut `confirmed`, `present` ou `forfeit`, `previous` = valeurs ≥ 1 de `_player_history`, triées décroissantes ; jamais `other_committee`. `scoredWorkshopIds` : ateliers du tournoi dont `rule->>'type' = 'versus'`. `trophies` : présent seulement si le tournoi est `finished` ou `archived`. Rareté : `scope = 'season'` si au moins 3 tournois `finished`/`archived` de mêmes `committee_id`, `season_id`, `program_id` ont des lignes `tournament_challenges` ; `teams` = équipes au statut `confirmed`/`present`/`forfeit` de ces tournois (ou du tournoi) ; `counts[code]` = équipes distinctes ayant le trophée. `grant execute … to anon, authenticated`.

- [ ] **Step 1: Write failing tests `tests/db/gamification.test.ts`** (modèle : `tests/db/site-plan.test.ts`, `tests/db/badges.test.ts`, `tests/db/live.test.ts`)
```ts
it("freeze : planning publié à T−30 h, now dans [T−24 h, T) → figé avec les équipes confirmed/present seulement", ...);
it("freeze : publié à T−10 h → rien ; déjà figé → rien ; T passé → rien", ...);
it("check : lancement du tour 1 jour 0, toutes figées present → ok true ; une confirmed → ok false ; second lancement du jour → pas de 2e ligne", ...);
it("check : jour 1 limité à la catégorie U13 → seules les équipes U13 comptent", ...);
it("check : sans figement → aucune ligne", ...);
it("store_tournament_trophies : authenticated refusé (42501) ; service_role remplace les lignes", ...);
it("store_tournament_trophies : équipe d'un autre tournoi → TROPHY_TEAM_INVALID", ...);
it("public_gamification : draft → null ; anon lit badges [3,1] sans other_committee ni nom", ...);
it("public_gamification : trophies null tant que in_progress ; présent une fois finished", ...);
it("public_gamification : rareté tournoi puis saison au 3e tournoi clos du même comité", ...);
```
`freeze_tournament_presence` est testée en fixant `published_at` et les `start` de `published_snapshot` relativement à `now()` (pas d'horloge simulée).
- [ ] **Step 2: Run** `pnpm test:db` — Expected: FAIL (fonctions absentes).
- [ ] **Step 3: Write the migration.**
- [ ] **Step 4: Run** `pnpm test:db` — Expected: PASS, y compris `badges.test.ts` et `grants.test.ts` (ajouter les nouvelles fonctions à la liste attendue de `grants.test.ts` si ce test énumère les fonctions accordées à `anon`).
- [ ] **Step 5: Apply locally** `pnpm supabase migration up` — Expected: migration appliquée sans erreur.
- [ ] **Step 6: Commit** `feat(db): gamification (figement, présence, trophées, lecture publique)`.

---

### Task 6: Lib — lecture, projection, écriture des trophées, branchement de la clôture

**Files:**
- Create: `src/lib/gamification/schemas.ts`, `src/lib/gamification/projection.ts`, `src/lib/gamification/fetch.ts`, `src/lib/gamification/store.ts`
- Modify: `src/app/(tournoi)/espace/tournois/[id]/actions.ts` (`finishTournament`, nouvelle action `recomputeTrophies`), l'action serveur qui appelle `correctClosedResult` (rechercher ses appelants)
- Test: `tests/unit/gamification/lib.test.ts`

**Interfaces:**
- Produces:
  - `publicGamificationSchema` (zod de la forme de Task 5) et `type PublicGamification`.
  - `gamificationSnapshot(snapshot: PublishedSchedule["snapshot"]): GamificationSnapshot` — `slots` = entrées de `timeline` de `kind = "round"` et entrées de pause de rupture (`breakIndex` présent et `breaks[breakIndex].kind === "rupture"`), dans l'ordre de la timeline.
  - `gamificationInput(parts: { snapshot: PublishedSchedule["snapshot"]; results: PublicResults; live: PublicLive | null; gamification: PublicGamification | null; closed: boolean }): GamificationInput` — `gamification === null` → `presence: null`, `scoredWorkshopIds: []`, `launchDelays: null` ; sinon `launchDelays` = `gamification.launchDelays`. `snapshot.slots[].start` = début **prévu** (non décalé).
  - `readGamification(supabase, slug): Promise<PublicGamification | null>` — null en erreur ou réponse illisible (journal `console.error`, comme `readPlayerBadges`).
  - `trophyRows(state: GamificationState): { teams: { teamId: string; code: TeamChallengeCode; workshopId: string | null }[]; collective: { code: CollectiveCode; state: "won" | "failed" | "not_offered" }[] }` — défis `won` seulement pour les équipes ; collectif `pending` écrit `failed` (tournoi clos).
  - `storeTrophies(tournamentId: string, slug: string): Promise<{ ok: true } | { ok: false; code: string }>` — `server-only` ; lit `public_schedule`, `public_results`, `public_live`, `public_gamification` avec `createAdminSupabase()`, calcule avec `closed: true`, appelle `store_tournament_trophies`.
  - `finishTournament` : `storeTrophies` avant la mise à jour du statut ; échec → `failure("TROPHIES_FAILED")`, statut inchangé. Message français pour ce code dans la table des messages d'erreur existante : « Les trophées n'ont pas pu être enregistrés : le tournoi n'est pas terminé. Réessayez. »
  - `recomputeTrophies(tournamentId: string): Promise<ActionResult>` — chargé du tournoi, tournoi `finished` seulement, appelle `storeTrophies`.
  - Après une correction après clôture réussie : `storeTrophies` ; son échec est journalisé et n'annule pas la correction.

- [ ] **Step 1: Write failing tests `lib.test.ts`**
```ts
it("publicGamificationSchema accepte la forme complète et trophies null", ...);
it("readGamification : erreur RPC → null ; réponse illisible → null", /* client simulé */ ...);
it("gamificationSnapshot : ordre timeline, ruptures incluses, autres pauses exclues", ...);
it("gamificationInput : gamification null → presence null, tous_presents not_offered après calcul", ...);
it("trophyRows : seuls les won des équipes ; collectif pending → failed", ...);
```
- [ ] **Step 2: Run** `pnpm vitest run tests/unit/gamification/lib.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** les quatre fichiers, puis le branchement des actions.
- [ ] **Step 4: Run** `pnpm vitest run tests/unit && pnpm typecheck && pnpm lint` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(gamification): lecture publique et trophées à la clôture`.

---

### Task 7: Composants — badges d'équipe, écussons, carte de défis, défis collectifs, trophées

**Files:**
- Modify: `src/components/loyalty/LoyaltyBadge.tsx` (prop `still?: boolean`, défaut `false` : ne rend que le SVG fixe)
- Create: `src/components/gamification/TeamBadges.tsx`, `ChallengeShield.tsx`, `ChallengeCard.tsx`, `CollectiveChallenges.tsx`, `ProgressBar.tsx`, `TrophyStrip.tsx`, `useGamification.ts`
- Test: `tests/unit/gamification/views.test.ts` (fonctions de présentation pures)

**Interfaces:**
- Produces:
  - `TeamBadges({ previous: number[]; size: "list" | "page" })` — paliers par `loyaltyTier`, nuls retirés, ordre décroissant ; `list` : `LoyaltyBadge still size={18}`, chevauchement `-ml-1.5` sauf le premier, `flex-nowrap` ; `page` : `LoyaltyBadge` (28 px, animé). Rien si aucun palier. Libellé accessible du groupe : « n badges de fidélité ».
  - `ChallengeShield({ code; state; size })` — écusson SVG (forme distincte du cercle des badges), `pending` gris, `won` couleurs de la charte, `failed` gris à 40 % d'opacité ; `aria-label` = nom + état (« acquis », « à réussir », « raté »).
  - `ChallengeCard({ challenges: TeamChallenge[]; workshops: { id: string; label: string }[] })` — grille, une ligne par atelier pour `meilleure_attaque` (« Meilleure attaque · <atelier> »), règle courte sous le nom.
  - `CollectiveChallenges({ collective; progress })` — état en clair (à venir / en cours / réussi / raté / non proposé caché) et `ProgressBar({ played, planned })` (« 42 % des matchs joués », `role="progressbar"`).
  - `TrophyStrip({ teamTrophies: { code; workshopId }[]; rarity?: PublicGamification["trophies"]["rarity"]; size: "list" | "page"; workshops })` — `list` : au plus 3 écussons 18 px puis « +n » ; `page` : écussons 48 px, nom, rareté « n % des équipes du tournoi » / « de la saison » (arrondi à l'entier, au moins 1 %).
  - `useGamification(slug: string): { state: GamificationState | null; data: PublicGamification | null; workshops: { id: string; label: string }[] }` — combine `useLiveResults(slug)`, `useLive()` (déroulé, facultatif hors `LiveProvider`), l'instantané publié lu une fois par le hook (`public_schedule`, projeté par `gamificationSnapshot` et `standingsSnapshot`), et `readGamification` relu toutes les 60 s ; calcule par `computeGamification` dans un `useMemo`.
  - Fonctions pures testées dans `views.test.ts` : `badgeTiers(previous: number[]): LoyaltyTier[]`, `rarityLabel(count, teams, scope): string`, `trophyOverflow(n: number, max = 3): { shown: number; more: number }`, `progressPercent(played, planned): number` (0 si `planned === 0`, arrondi à l'entier).
- [ ] **Step 1: Write failing tests `views.test.ts`**
```ts
expect(badgeTiers([12, 0, 3, 6, 1])).toEqual([10, 5, 3, 1]);
expect(rarityLabel(2, 24, "tournament")).toBe("8 % des équipes du tournoi");
expect(rarityLabel(1, 300, "season")).toBe("1 % des équipes de la saison");
expect(trophyOverflow(5)).toEqual({ shown: 3, more: 2 });
expect(progressPercent(0, 0)).toBe(0);
expect(progressPercent(21, 50)).toBe(42);
```
- [ ] **Step 2: Run** `pnpm vitest run tests/unit/gamification/views.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** fonctions et composants.
- [ ] **Step 4: Run** `pnpm vitest run tests/unit && pnpm typecheck && pnpm lint` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(gamification): composants badges, défis, trophées`.

---

### Task 8: Pages publiques et espace du chargé

**Files:**
- Modify: `src/components/results/RankingTable.tsx` (prop facultative `decorate?: (teamId: string) => ReactNode`, rendue après le nom), `src/components/results/LiveStandings.tsx`, `src/components/closure/*` qui rend `RankingTable` pour les résultats publics, `src/app/(tournoi)/t/[slug]/(pages)/equipe/[numero]/page.tsx`, `src/app/(tournoi)/t/[slug]/(pages)/page.tsx`, `src/app/(tournoi)/espace/tournois/[id]/equipes/[teamId]/page.tsx`, la page de l'onglet Résultats du chargé (bouton « Recalculer les trophées »)
- Create: `src/components/gamification/TeamGamification.tsx`, `src/components/gamification/TournamentChallenges.tsx`, `src/components/gamification/RowDecoration.tsx`

**Interfaces:**
- Consumes: Task 7.
- Produces:
  - `TeamGamification({ slug; teamId })` (client) — tournoi non clos : `TeamBadges size="page"` puis `ChallengeCard` ; clos (`data.trophies` présent) : `TrophyStrip size="page"` avec rareté, puis `TeamBadges`.
  - `TournamentChallenges({ slug })` (client) — `CollectiveChallenges` ; clos : états enregistrés (`data.trophies.collective`).
  - `RowDecoration({ teamId; state; data })` — non clos : `TeamBadges size="list"` + « ⬢ n » (défis `won`, `aria-label` « n défis réussis ») si n > 0 ; clos : `TrophyStrip size="list"` puis `TeamBadges size="list"` en petit groupe.
- Placement : page équipe, entre l'en-tête de l'équipe et `LiveHeader` ; page du tournoi, sous le lien vers le classement quand le planning est publié ; classement public et résultats publics de clôture : `decorate` ; fiche équipe du chargé : `TeamGamification` (mêmes données publiques, `slug` du tournoi) ; onglet Résultats du chargé, tournoi `finished` : bouton « Recalculer les trophées » → `recomputeTrophies`, message de succès « Trophées recalculés. ».
- Décision (spec § 4, « si la place le permet ») : pas de badges dans les derniers résultats, les prochaines rencontres ni le tableau de phase finale.

- [ ] **Step 1: Implement** les trois composants et le branchement.
- [ ] **Step 2: Run** `pnpm typecheck && pnpm lint && pnpm vitest run tests/unit` — Expected: PASS (aucune régression des tests de `RankingTable`).
- [ ] **Step 3: Run** `pnpm exec playwright test tests/e2e/public-schedule.spec.ts tests/e2e/results.spec.ts tests/e2e/closure.spec.ts --trace off` — Expected: PASS (pas de régression).
- [ ] **Step 4: Commit** `feat(gamification): défis, badges et trophées sur les pages`.

---

### Task 9: Carte d'équipe « jeu vidéo » (PNG)

**Files:**
- Create: `src/lib/gamification/team-card.ts`, `src/components/gamification/TeamCardDownload.tsx`
- Modify: `src/components/gamification/TeamGamification.tsx` (bouton)
- Test: `tests/unit/gamification/team-card.test.ts`

**Interfaces:**
- Produces:
  - `TeamCardData = { name: string; number: number | null; category: string; rank: number | null; radar: RadarAxis[]; trophies: { code; label }[]; challenges: { code; label; state }[]; badges: LoyaltyTier[]; tournament: string; logos: { ufolep: string; ufolep54: string; structure: string | null } }`.
  - `teamCardLines(data: TeamCardData): { title: string; subtitle: string; rankLabel: string; footer: string }` — titre « N° 7 LES COMÈTES » (sans numéro : nom seul, en capitales), sous-titre catégorie · tournoi, `rankLabel` « 2e du groupe » / « 1re du groupe » / « » si `rank` null, pied « Fais vivre le ballon ».
  - `drawTeamCard(ctx: CanvasRenderingContext2D, data: TeamCardData, images: { ufolep: HTMLImageElement; ufolep54: HTMLImageElement; structure: HTMLImageElement | null }): void` — 1080 × 1080, fond noir, bandeau blanc des logos en haut (même ordre que le site), radar avec `radarPoints` (`src/lib/stats/chart-geometry.ts`), écussons, badges, Bebas Neue (attendre `document.fonts.load("64px 'Bebas Neue'")`).
  - `TeamCardDownload({ slug; teamId })` — bouton « Télécharger la carte de l'équipe » ; au clic : `fetchSportStats` (radar, rang), état de `useGamification`, chargement des logos (même origine), dessin, `canvas.toBlob("image/png")`, téléchargement `carte-equipe-<numero>.png`. Échec → message « La carte n'a pas pu être créée. ».
- [ ] **Step 1: Write failing tests** pour `teamCardLines` (avec et sans numéro, rang 1, 2, null).
- [ ] **Step 2: Run** `pnpm vitest run tests/unit/gamification/team-card.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS ; `pnpm typecheck && pnpm lint`.
- [ ] **Step 5: Commit** `feat(gamification): carte d'équipe téléchargeable`.

---

### Task 10: Écran géant — avancement, vue des défis, badges, animations

**Files:**
- Modify: `src/lib/live/screen-views.ts` (`ScreenView` gagne `{ kind: "challenges" }`, ajoutée après `recent`), `src/components/screen/PresenterScreen.tsx`, `src/components/screen/ScreenStandings.tsx` (prop `decorate`)
- Create: `src/components/screen/ScreenChallenges.tsx`, `src/components/screen/ChallengeAnimation.tsx`, `src/components/screen/useChallengeAnimations.ts`
- Test: `tests/unit/screen-views.test.ts` (existant : ajouter le cas), `tests/unit/gamification/animation-hook.test.ts`

**Interfaces:**
- Consumes: `newEvents`, `pickAnimation`, `ANIMATION_MS` (Task 4) ; Task 7.
- Produces:
  - `screenViews` : `{ kind: "challenges" }` après `recent`, avant `next`.
  - `useChallengeAnimations(state: GamificationState | null, opts: { blocked: boolean; now: number }): AnimationGroup[] | null` — garde l'état précédent (le premier état non nul ne produit rien), la file, `lastStartedAt` ; affiche pendant `ANIMATION_MS`. La logique pure testable vit dans une fonction `stepAnimations(mem, state, opts)` exportée du même fichier.
  - `ChallengeAnimation({ groups; workshops; teams })` — plein écran 9 s : grand écusson du premier groupe, nom du défi, équipes concernées (« 3 équipes ont réussi Muraille » si plusieurs), défilement des autres groupes ; version fixe sous `prefers-reduced-motion` ; bip via `sound.beep` si le son est activé.
  - `PresenterScreen` : `ProgressBar` dans le bandeau ; vue `challenges` → `ScreenChallenges` (défis collectifs) ; `ScreenStandings decorate` → `RowDecoration` ; `blocked = playJustEnded || finalEnded || live?.screen.mode === "announcement" || live?.screen.mode === "podium"`.
- [ ] **Step 1: Write failing tests** — `screenViews` contient `challenges` juste avant `next` ; `stepAnimations` : premier état → rien ; nouvel acquis → animation ; second acquis 60 s plus tard → en file, affiché à 180 s ; bloqué à 180 s → attend.
- [ ] **Step 2: Run** `pnpm vitest run tests/unit/screen-views.test.ts tests/unit/gamification/animation-hook.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS ; `pnpm typecheck && pnpm lint` ; `pnpm exec playwright test tests/e2e/live.spec.ts --trace off` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(ecran): avancement, défis du tournoi et animations`.

---

### Task 11: Parcours e2e et documentation

**Files:**
- Create: `tests/e2e/gamification.spec.ts`
- Modify: `docs/superpowers/specs/2026-11-30-plateforme-tournois-ufostreet-design.md` (§ 18 : « Fait », lien vers la spec du module 8, axes d’amélioration notés : radar individuel, pronostics du public)

- [ ] **Step 1: Write `gamification.spec.ts`** (aides de `tests/e2e/helpers.ts`, modèle `closure.spec.ts`) :
  - tournoi publié sans résultat : la page publique d'une équipe montre la carte de défis, tous « à réussir » ; la page du tournoi montre « 0 % des matchs joués » ;
  - un joueur avec 3 participations passées (fixture SQL) : la page équipe et le classement affichent un badge, aucun nom de joueur·se, aucun libellé « autre département » ;
  - après 3 victoires saisies pour une équipe : « Série » acquis sur sa page et « ⬢ 1 » au classement ;
  - clôture par le chargé : la page équipe affiche le trophée « Série » avec « % des équipes du tournoi » ;
  - téléchargement de la carte : un fichier `carte-equipe-<n>.png` non vide.
- [ ] **Step 2: Run** `pnpm exec playwright test tests/e2e/gamification.spec.ts --trace off` — Expected: PASS (chauffer le serveur de dev par `curl` avant si la première exécution expire).
- [ ] **Step 3: Update docs.**
- [ ] **Step 4: Run** `pnpm typecheck && pnpm lint && pnpm test:unit && pnpm test:db` — Expected: PASS.
- [ ] **Step 5: Commit** `test(e2e): parcours gamification ; docs module 8`.
