import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { NextStation } from "@/components/public-schedule/NextStation";
import { SitePlanView } from "@/components/site-plan/SitePlanView";
import { contrastRatio, ON_ACCENT, PROVISIONAL_UFOSTREET_THEME, validateTheme } from "@/domain/theme/tokens";

vi.mock("@/components/live/LiveProvider", () => ({ useLive: () => ({ live: null, offsetMs: 0 }) }));

const classesOf = (tag: string | undefined) => tag?.match(/class="([^"]*)"/)?.[1].split(/\s+/) ?? [];

describe("texte sur la couleur d'accent : « Prochaine station » et repère du plan", () => {
  it("« Prochaine station » est en blanc sur l'accent", () => {
    const html = renderToStaticMarkup(<NextStation steps={[]} plan={{ imageUrl: null, markers: [] }} />);
    const classes = classesOf(html.match(/<p [^>]*role="status"[^>]*>/)?.[0]);
    expect(classes).toEqual(expect.arrayContaining(["bg-accent", "text-white"]));
    expect(classes).not.toContain("text-text");
  });

  it("le repère surligné du plan est en blanc sur l'accent", () => {
    const html = renderToStaticMarkup(
      <SitePlanView imageUrl="/plan.png" markers={[{ workshopId: "a", label: "A", x: 0.5, y: 0.5 }]} highlightId="a" />,
    );
    const classes = classesOf(html.match(/<span [^>]*data-marker="1"[^>]*>/)?.[0]);
    expect(classes).toEqual(expect.arrayContaining(["bg-accent", "text-white"]));
    expect(classes).not.toContain("text-text");
  });

  it("la paire est exigée de tout thème enregistré par l'architecte", () => {
    const { colors } = PROVISIONAL_UFOSTREET_THEME;
    expect(contrastRatio(ON_ACCENT, colors.accent)).toBeGreaterThanOrEqual(4.5);
    const r = validateTheme({ ...PROVISIONAL_UFOSTREET_THEME, colors: { ...colors, accent: "#FF8FA0" } });
    expect(r.ok).toBe(false);
  });
});
