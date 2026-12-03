export type AddressSuggestion = {
  label: string;
  streetNumber: string | null;
  street: string;
  postalCode: string;
  city: string;
  banId: string;
  longitude: number;
  latitude: number;
  inseeCode: string;
};

const SEARCH_ENDPOINT = "https://data.geopf.fr/geocodage/search";
const MIN_USEFUL_CHARS = 3;
const MAX_QUERY_CHARS = 200;

/** URL de recherche d'adresse (Géoplateforme). Seul le texte saisi est envoyé. */
export function banSearchUrl(text: string): string | null {
  const trimmed = text.trim().replace(/\s+/g, " ");
  if (trimmed.replace(/\s/g, "").length < MIN_USEFUL_CHARS) return null;
  const query = trimmed.slice(0, MAX_QUERY_CHARS);
  return `${SEARCH_ENDPOINT}?q=${encodeURIComponent(query)}&autocomplete=1&limit=5&index=address`;
}

function nonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isCoordinate(value: unknown, bound: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= bound;
}

/** Features GeoJSON → suggestions. Ignore les entrées incomplètes, ne lève jamais. */
export function parseBanResponse(json: unknown): AddressSuggestion[] {
  if (!isRecord(json) || !Array.isArray(json.features)) return [];
  const suggestions: AddressSuggestion[] = [];
  for (const feature of json.features) {
    if (!isRecord(feature) || !isRecord(feature.properties)) continue;
    const p = feature.properties;
    const label = nonEmptyString(p.label);
    const street = nonEmptyString(p.street) ?? (p.type === "street" ? nonEmptyString(p.name) : null);
    const postalCode = nonEmptyString(p.postcode);
    const city = nonEmptyString(p.city);
    const banId = nonEmptyString(p.id);
    const inseeCode = nonEmptyString(p.citycode);
    const coordinates = isRecord(feature.geometry) ? feature.geometry.coordinates : null;
    const longitude = Array.isArray(coordinates) ? coordinates[0] : null;
    const latitude = Array.isArray(coordinates) ? coordinates[1] : null;
    if (!label || !street || !postalCode || !city || !banId || !inseeCode) continue;
    if (!isCoordinate(longitude, 180) || !isCoordinate(latitude, 90)) continue;
    suggestions.push({
      label,
      streetNumber: nonEmptyString(p.housenumber),
      street,
      postalCode,
      city,
      banId,
      longitude,
      latitude,
      inseeCode,
    });
  }
  return suggestions;
}
