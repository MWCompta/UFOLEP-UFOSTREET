import { describe, expect, it } from "vitest";
import { GEOCODE_MIN_SCORE, geocodeQuery, geocodeUrl, mapGeocodeResponse } from "@/domain/address/geocode-import";

const input = { streetNumber: "1", street: "rue de l'Exemple", postalCode: "54300", city: "Lunéville" };
const response = (props: Record<string, unknown> = {}, coordinates: unknown = [6.49, 48.59]) => ({
  features: [
    {
      geometry: { type: "Point", coordinates },
      properties: { score: 0.9, id: "54329_0001_00001", postcode: "54300", citycode: "54329", city: "Lunéville", ...props },
    },
  ],
});

describe("geocodeUrl", () => {
  it("une requête à un résultat sur l'index adresse, adresse seule", () => {
    const url = geocodeUrl(input)!;
    expect(url).toContain("https://data.geopf.fr/geocodage/search?q=1%20rue%20de%20l'Exemple%2054300%20Lunéville".replace("é", "%C3%A9"));
    expect(url).toContain("&limit=1&index=address");
    expect(geocodeQuery({ ...input, streetNumber: "" })).toBe("rue de l'Exemple 54300 Lunéville");
  });
  it("null sans voie", () => {
    expect(geocodeUrl({ ...input, street: " " })).toBeNull();
  });
});

describe("mapGeocodeResponse", () => {
  it("accepte un bon résultat et reprend code INSEE et identifiant", () => {
    expect(mapGeocodeResponse(response(), input)).toEqual({
      longitude: 6.49,
      latitude: 48.59,
      inseeCode: "54329",
      banId: "54329_0001_00001",
    });
  });
  it("seuil de score", () => {
    expect(mapGeocodeResponse(response({ score: GEOCODE_MIN_SCORE }), input)).not.toBeNull();
    expect(mapGeocodeResponse(response({ score: GEOCODE_MIN_SCORE - 0.01 }), input)).toBeNull();
    expect(mapGeocodeResponse(response({ score: undefined }), input)).toBeNull();
  });
  it("code postal ou ville différents de la ligne : refusé", () => {
    expect(mapGeocodeResponse(response({ postcode: "54000" }), input)).toBeNull();
    expect(mapGeocodeResponse(response({ city: "Nancy" }), input)).toBeNull();
  });
  it("ville comparée sans accents ni casse ; code postal absent du fichier toléré", () => {
    expect(mapGeocodeResponse(response(), { ...input, city: "LUNEVILLE" })).not.toBeNull();
    expect(mapGeocodeResponse(response(), { ...input, postalCode: "" })).not.toBeNull();
  });
  it("réponses vides ou incomplètes : null, sans lever", () => {
    expect(mapGeocodeResponse(null, input)).toBeNull();
    expect(mapGeocodeResponse({ features: [] }, input)).toBeNull();
    expect(mapGeocodeResponse(response({ citycode: "" }), input)).toBeNull();
    expect(mapGeocodeResponse(response({}, [200, 48]), input)).toBeNull();
    expect(mapGeocodeResponse(response({}, "x"), input)).toBeNull();
  });
});
