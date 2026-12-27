import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RowDecoration } from "@/components/gamification/RowDecoration";
import type { GamificationState } from "@/domain/gamification/types";
import type { PublicGamification } from "@/lib/gamification/schemas";

const state: GamificationState = {
  teams: {
    a: [
      { code: "serie", state: "won" },
      { code: "muraille", state: "won" },
      { code: "rebond", state: "pending" },
    ],
  },
  collective: [],
  progress: { played: 0, planned: 0 },
};

const data: PublicGamification = {
  badges: [{ teamId: "a", previous: [1, 3] }],
  scoredWorkshopIds: [],
  freeze: null,
  checks: [],
  launchDelays: [],
  trophies: null,
};

const closed: PublicGamification = {
  ...data,
  trophies: {
    teams: [{ teamId: "a", code: "demarrage", workshopId: null }],
    collective: [],
    rarity: { scope: "tournament", teams: 8, counts: { demarrage: 1 } },
  },
};

const render = (d: PublicGamification | null, teamId = "a") =>
  renderToStaticMarkup(<RowDecoration teamId={teamId} state={state} data={d} />);

describe("RowDecoration", () => {
  it("pendant le tournoi : badges et nombre de défis réussis", () => {
    const html = render(data);
    expect(html).toContain('aria-label="2 badges de fidélité"');
    expect(html).toContain('aria-label="2 défis réussis"');
    expect(html).toContain("⬢ 2");
  });

  it("après la clôture : trophées enregistrés devant les badges, pas l'état recalculé", () => {
    const html = render(closed);
    expect(html).not.toContain("défis réussis");
    expect(html).not.toContain("Série");
    expect(html.indexOf("Démarrage canon")).toBeGreaterThan(-1);
    expect(html.indexOf("Démarrage canon")).toBeLessThan(html.indexOf("badges de fidélité"));
  });

  it("écran géant : nombre de défis réussis en 28 px, badges toujours en 18 px ; listes inchangées", () => {
    const screen = renderToStaticMarkup(<RowDecoration teamId="a" state={state} data={data} size="screen" />);
    expect(screen).toContain("text-[28px]");
    expect(screen).not.toContain("text-sm");
    const badgeSizes = (html: string) => [...html.matchAll(/width="(\d+)"/g)].map((m) => m[1]);
    expect(badgeSizes(screen)).toEqual(badgeSizes(render(data)));
    expect(screen).toContain("width:18px");
    expect(render(data)).toContain("text-sm");
    expect(render(data)).not.toContain("text-[28px]");
  });

  it("rien à montrer : rien", () => {
    expect(render(data, "b")).toBe("");
  });
});
