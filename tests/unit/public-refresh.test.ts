import { describe, expect, it } from "vitest";
import { DEFAULT_PUBLIC_REFRESH_MS, refreshMsFromSeconds } from "@/lib/settings/public-refresh";

describe("refreshMsFromSeconds", () => {
  it("convertit le réglage de l'architecte en millisecondes", () => {
    expect(refreshMsFromSeconds(3)).toBe(3_000);
    expect(refreshMsFromSeconds(30)).toBe(30_000);
    expect(refreshMsFromSeconds(120)).toBe(120_000);
  });
  it("revient à 10 s si la valeur manque ou sort des bornes", () => {
    for (const v of [undefined, null, 2, 121, 4.5, "30"]) expect(refreshMsFromSeconds(v)).toBe(DEFAULT_PUBLIC_REFRESH_MS);
    expect(DEFAULT_PUBLIC_REFRESH_MS).toBe(10_000);
  });
});
