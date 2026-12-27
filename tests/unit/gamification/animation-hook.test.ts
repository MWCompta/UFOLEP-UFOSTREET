import { describe, expect, it } from "vitest";
import { ANIMATION_GAP_MS, ANIMATION_MS } from "@/domain/gamification/animations";
import type { ChallengeState, CollectiveState, GamificationState } from "@/domain/gamification/types";
import { INITIAL_ANIMATIONS, stepAnimations, type AnimationMemory } from "@/components/screen/useChallengeAnimations";

const state = (
  teams: Record<string, { muraille?: ChallengeState; serie?: ChallengeState }>,
  suspense: CollectiveState = "pending",
): GamificationState => ({
  teams: Object.fromEntries(
    Object.entries(teams).map(([id, t]) => [
      id,
      [
        { code: "muraille" as const, state: t.muraille ?? "pending" },
        { code: "serie" as const, state: t.serie ?? "pending" },
      ],
    ]),
  ),
  collective: [{ code: "suspense", state: suspense }],
  progress: { played: 0, planned: 10 },
});

const T0 = 1_000_000;
const free = (now: number) => ({ now, blocked: false, ready: true });

/** Rejoue une suite de pas ; renvoie la mémoire et ce qui est affiché à chaque pas. */
function run(steps: [GamificationState | null, { now: number; blocked: boolean; ready: boolean }][]) {
  let mem: AnimationMemory = INITIAL_ANIMATIONS;
  const shown: (string[] | null)[] = [];
  for (const [s, opts] of steps) {
    mem = stepAnimations(mem, s, opts);
    shown.push(mem.showing ? mem.showing.groups.map((g) => `${g.code}:${g.teamIds.join(",")}`) : null);
  }
  return { mem, shown };
}

const base = state({ A: {}, B: {} });
const aWall = state({ A: { muraille: "won" }, B: {} });
const bothWall = state({ A: { muraille: "won" }, B: { muraille: "won" } });

describe("stepAnimations", () => {
  it("premier état : déjà annoncé, rien n'est affiché", () => {
    const { shown, mem } = run([[aWall, free(T0)]]);
    expect(shown).toEqual([null]);
    expect(mem.queue).toEqual([]);
    expect(mem.lastStartedAt).toBeNull();
  });

  it("nouvel acquis : animation tout de suite, pendant ANIMATION_MS", () => {
    const { shown } = run([
      [base, free(T0)],
      [aWall, free(T0 + 1_000)],
      [aWall, free(T0 + 1_000 + ANIMATION_MS - 1)],
      [aWall, free(T0 + 1_000 + ANIMATION_MS)],
    ]);
    expect(shown).toEqual([null, ["muraille:A"], ["muraille:A"], null]);
  });

  it("second acquis 60 s plus tard : en file, affiché à 180 s du premier début", () => {
    const { shown } = run([
      [base, free(T0)],
      [aWall, free(T0)],
      [bothWall, free(T0 + 60_000)],
      [bothWall, free(T0 + ANIMATION_GAP_MS - 1)],
      [bothWall, free(T0 + ANIMATION_GAP_MS)],
    ]);
    expect(shown).toEqual([null, ["muraille:A"], null, null, ["muraille:B"]]);
  });

  it("événements arrivés pendant l'attente : regroupés, défi collectif d'abord", () => {
    const all = state({ A: { muraille: "won" }, B: { muraille: "won", serie: "won" } }, "won");
    const { shown } = run([
      [base, free(T0)],
      [state({ A: { serie: "won" }, B: {} }), free(T0)],
      [all, free(T0 + 30_000)],
      [all, free(T0 + ANIMATION_GAP_MS)],
    ]);
    expect(shown[3]).toEqual(["suspense:", "muraille:A,B", "serie:B"]);
  });

  it("bloqué à 180 s : attend, puis s'affiche dès la fin du blocage", () => {
    const at = T0 + ANIMATION_GAP_MS;
    const { shown } = run([
      [base, free(T0)],
      [aWall, free(T0)],
      [bothWall, free(T0 + 60_000)],
      [bothWall, { now: at, blocked: true, ready: true }],
      [bothWall, { now: at + 20_000, blocked: true, ready: true }],
      [bothWall, free(at + 21_000)],
    ]);
    expect(shown).toEqual([null, ["muraille:A"], null, null, null, ["muraille:B"]]);
  });

  it("bloqué pendant une animation : interrompue, elle repasse dès la fin du blocage", () => {
    const { shown, mem } = run([
      [base, free(T0)],
      [aWall, free(T0)],
      [aWall, { now: T0 + 2_000, blocked: true, ready: true }],
      [aWall, free(T0 + 4_000)],
      [aWall, free(T0 + 4_000 + ANIMATION_MS)],
    ]);
    expect(shown).toEqual([null, ["muraille:A"], null, ["muraille:A"], null]);
    expect(mem.queue).toEqual([]);
    expect(mem.lastStartedAt).toBe(T0 + 4_000);
  });

  it("animation interrompue : le délai court depuis la précédente animation terminée", () => {
    const second = T0 + ANIMATION_GAP_MS;
    const { shown } = run([
      [base, free(T0)],
      [aWall, free(T0)],
      [bothWall, free(T0 + 60_000)],
      [bothWall, free(second)],
      [bothWall, { now: second + 1_000, blocked: true, ready: true }],
      [bothWall, free(second + 2_000)],
    ]);
    // Le délai depuis T0 est écoulé : l'animation de B repasse aussitôt, sans attendre 3 min de plus.
    expect(shown).toEqual([null, ["muraille:A"], null, ["muraille:B"], null, ["muraille:B"]]);
  });

  it("animation interrompue puis défaite par une correction : pas rejouée (R16)", () => {
    const { shown, mem } = run([
      [base, free(T0)],
      [aWall, free(T0)],
      [aWall, { now: T0 + 2_000, blocked: true, ready: true }],
      [base, { now: T0 + 3_000, blocked: true, ready: true }],
      [base, free(T0 + 4_000)],
    ]);
    expect(shown).toEqual([null, ["muraille:A"], null, null, null]);
    expect(mem.queue).toEqual([]);
  });

  it("défi retiré par une correction pendant l'attente : jamais annoncé (R16)", () => {
    const { shown } = run([
      [base, free(T0)],
      [aWall, free(T0)],
      [bothWall, free(T0 + 60_000)],
      [aWall, free(T0 + 90_000)],
      [aWall, free(T0 + ANIMATION_GAP_MS)],
    ]);
    expect(shown).toEqual([null, ["muraille:A"], null, null, null]);
  });

  it("défi retiré puis repris pendant l'attente : annoncé une fois", () => {
    const { shown } = run([
      [base, free(T0)],
      [aWall, free(T0)],
      [bothWall, free(T0 + 60_000)],
      [aWall, free(T0 + 90_000)],
      [bothWall, free(T0 + 120_000)],
      [bothWall, free(T0 + ANIMATION_GAP_MS)],
    ]);
    expect(shown[5]).toEqual(["muraille:B"]);
  });

  it("lectures incomplètes : pas de référence, rien d'annoncé à la première lecture complète (R27)", () => {
    const { shown } = run([
      [base, { now: T0, blocked: false, ready: false }],
      [aWall, { now: T0 + 10_000, blocked: false, ready: false }],
      [bothWall, free(T0 + 20_000)],
      [bothWall, free(T0 + 30_000)],
    ]);
    expect(shown).toEqual([null, null, null, null]);
  });

  it("lecture revenue après un échec : nouvelle référence, rien d'annoncé (R27)", () => {
    const { shown } = run([
      [base, free(T0)],
      [base, { now: T0 + 10_000, blocked: false, ready: false }],
      [aWall, free(T0 + 20_000)],
      [aWall, free(T0 + 30_000)],
      [bothWall, free(T0 + 40_000)],
    ]);
    expect(shown).toEqual([null, null, null, null, ["muraille:B"]]);
  });

  it("état absent : rien, sans perdre la file", () => {
    const { mem } = run([
      [base, free(T0)],
      [aWall, free(T0)],
      [bothWall, free(T0 + 60_000)],
      [null, free(T0 + 70_000)],
    ]);
    expect(mem.queue).toEqual([{ kind: "team", code: "muraille", teamId: "B" }]);
    expect(mem.showing).toBeNull();
  });

  it("horloge revenue en arrière : l'animation interrompue repasse, le délai repart de son nouveau début", () => {
    const back = T0 - 3_600_000;
    const { shown } = run([
      [base, free(T0)],
      [aWall, free(T0)],
      [aWall, free(back)],
      [bothWall, free(back + 1_000)],
      [bothWall, free(back + ANIMATION_GAP_MS)],
    ]);
    expect(shown).toEqual([null, ["muraille:A"], ["muraille:A"], ["muraille:A"], ["muraille:B"]]);
  });
});
