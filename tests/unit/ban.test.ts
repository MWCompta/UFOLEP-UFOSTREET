import { describe, expect, it } from "vitest";
import { banSearchUrl, parseBanResponse } from "@/domain/address/ban";
import fixture from "../fixtures/ban-search.json";

describe("banSearchUrl", () => {
  it("renvoie null sous 3 caractères utiles", () => {
    expect(banSearchUrl("ab")).toBeNull();
    expect(banSearchUrl("  a b  ")).toBeNull();
  });

  it("encode le texte et fixe les paramètres", () => {
    const url = banSearchUrl("13 rue Sainte");
    expect(url).not.toBeNull();
    expect(url).toContain("https://data.geopf.fr/geocodage/search?");
    expect(url).toContain("q=13%20rue%20Sainte");
    expect(url).toContain("autocomplete=1&limit=5");
    expect(url).toContain("index=address");
  });

  it("plafonne la requête à 200 caractères", () => {
    const url = banSearchUrl("a".repeat(500));
    expect(url).toContain(`q=${"a".repeat(200)}&`);
    expect(url).not.toContain("a".repeat(201));
  });

  it("encode les caractères réservés", () => {
    expect(banSearchUrl("rue & co #1")).toContain("q=rue%20%26%20co%20%231");
  });
});

describe("parseBanResponse", () => {
  it("convertit les features complètes et ignore les autres", () => {
    const result = parseBanResponse(fixture);
    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({
      label: "1 Rue de l'Exemple 54300 Lunéville",
      streetNumber: "1",
      street: "Rue de l'Exemple",
      postalCode: "54300",
      city: "Lunéville",
      banId: "54329_0001_00001",
      longitude: 6.4947,
      latitude: 48.5924,
      inseeCode: "54329",
    });
  });

  it("utilise name pour une rue sans numéro", () => {
    const street = parseBanResponse(fixture)[1];
    expect(street.streetNumber).toBeNull();
    expect(street.street).toBe("Rue de l'Exemple");
    expect(street.postalCode).toBe("54300");
    expect(street.city).toBe("Lunéville");
  });

  it("ignore une feature sans géométrie exploitable ou sans code commune", () => {
    const base = (over: Record<string, unknown>) => ({
      features: [
        {
          geometry: { type: "Point", coordinates: [6.5, 48.6] },
          properties: { label: "L", street: "R", postcode: "54300", city: "V", id: "i", citycode: "54329" },
          ...over,
        },
      ],
    });
    expect(parseBanResponse(base({}))).toHaveLength(1);
    expect(parseBanResponse(base({ geometry: undefined }))).toEqual([]);
    expect(parseBanResponse(base({ geometry: { coordinates: [6.5] } }))).toEqual([]);
    expect(parseBanResponse(base({ geometry: { coordinates: ["6.5", "48.6"] } }))).toEqual([]);
    expect(parseBanResponse(base({ geometry: { coordinates: [200, 48.6] } }))).toEqual([]);
    expect(
      parseBanResponse(base({ properties: { label: "L", street: "R", postcode: "54300", city: "V", id: "i" } })),
    ).toEqual([]);
  });

  it("ne lève jamais d'exception", () => {
    expect(parseBanResponse({})).toEqual([]);
    expect(parseBanResponse(null)).toEqual([]);
    expect(parseBanResponse("x")).toEqual([]);
    expect(parseBanResponse({ features: "nope" })).toEqual([]);
    expect(parseBanResponse({ features: [null, 3, { properties: null }] })).toEqual([]);
  });
});
