import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Anciens navigateurs (Safari < 15.4…) : `timeZoneName: "longOffset"`, voire
 * "shortOffset", lèvent une RangeError. Le module doit se charger et donner
 * les mêmes décalages Europe/Paris.
 */
const Original = Intl.DateTimeFormat;

function refuse(names: string[]) {
  const Fake = function (locale?: string | string[], options?: Intl.DateTimeFormatOptions) {
    if (options?.timeZoneName && names.includes(options.timeZoneName)) {
      throw new RangeError(`timeZoneName ${options.timeZoneName} non pris en charge`);
    }
    return new Original(locale, options);
  } as unknown as typeof Intl.DateTimeFormat;
  Object.defineProperty(Intl, "DateTimeFormat", { value: Fake, configurable: true, writable: true });
}

afterEach(() => {
  Object.defineProperty(Intl, "DateTimeFormat", { value: Original, configurable: true, writable: true });
  vi.resetModules();
});

describe("toParisIso sans longOffset", () => {
  for (const refused of [["longOffset"], ["longOffset", "shortOffset"]]) {
    it(`refus de ${refused.join(" et ")} : chargement sans erreur, décalages justes`, async () => {
      refuse(refused);
      vi.resetModules();
      const { toParisIso } = await import("@/domain/schedule/timeline");
      expect(toParisIso("2026-06-20", 13 * 60 + 30)).toBe("2026-06-20T13:30:00+02:00");
      expect(toParisIso("2026-12-05", 9 * 60 + 30)).toBe("2026-12-05T09:30:00+01:00");
      // Lendemain du passage à l'heure d'hiver (25 octobre 2026).
      expect(toParisIso("2026-10-25", 10 * 60)).toBe("2026-10-25T10:00:00+01:00");
      expect(toParisIso("2026-03-29", 12 * 60)).toBe("2026-03-29T12:00:00+02:00");
    });
  }
});
