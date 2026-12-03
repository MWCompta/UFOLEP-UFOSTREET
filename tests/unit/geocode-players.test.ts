import { afterEach, describe, expect, it, vi } from "vitest";
import type { ImportPlayer, ImportTeam } from "@/lib/registration/excel-template";
import { geocodeImportTeams } from "@/lib/registration/geocode-players";

const player = (street: string, city = "Lunéville"): ImportPlayer => ({
  lastName: "Durand",
  firstName: "Léa",
  birthDate: "2010-01-01",
  gender: "F",
  streetNumber: "1",
  street,
  postalCode: "54300",
  city,
  parentalConsent: true,
  imageConsent: false,
  affiliation: "none",
  licenceNumber: "",
});

const team = (players: ImportPlayer[]): ImportTeam => ({
  name: "Lions",
  categoryId: "c1",
  organization: "",
  referentName: "R",
  referentEmail: "r@example.org",
  referentPhone: "",
  players,
});

const found = {
  features: [
    {
      geometry: { type: "Point", coordinates: [6.49, 48.59] },
      properties: { score: 0.9, id: "54329_0001_00001", postcode: "54300", citycode: "54329", city: "Lunéville" },
    },
  ],
};

const json = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

afterEach(() => vi.useRealTimers());

describe("geocodeImportTeams", () => {
  it("localise, distingue non trouvée et service injoignable, une requête par adresse distincte", async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn(async (url: string) => {
      if (url.includes("Inconnue")) return json(200, { features: [] });
      if (url.includes("Panne")) throw new Error("réseau");
      return json(200, found);
    });
    const promise = geocodeImportTeams(
      [team([player("rue A"), player("rue A"), player("rue Inconnue"), player("rue Panne")])],
      () => {},
      fetcher,
    );
    await vi.runAllTimersAsync();
    const result = await promise;
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(result.outcomes).toEqual([["located", "located", "not_found", "unavailable"]]);
    expect(result.teams[0].players[0]).toMatchObject({ longitude: 6.49, latitude: 48.59, inseeCode: "54329" });
    expect(result.teams[0].players[2].longitude).toBeUndefined();
  });

  it("réessaie après une réponse 429, puis abandonne proprement si le refus persiste", async () => {
    vi.useFakeTimers();
    let calls = 0;
    const retried = vi.fn(async () => (++calls === 1 ? json(429) : json(200, found)));
    const p1 = geocodeImportTeams([team([player("rue A")])], () => {}, retried);
    await vi.runAllTimersAsync();
    expect((await p1).outcomes).toEqual([["located"]]);
    expect(retried).toHaveBeenCalledTimes(2);

    const refused = vi.fn(async () => json(429));
    const p2 = geocodeImportTeams([team([player("rue B")])], () => {}, refused);
    await vi.runAllTimersAsync();
    expect((await p2).outcomes).toEqual([["unavailable"]]);
    expect(refused).toHaveBeenCalledTimes(3);
  });
});
