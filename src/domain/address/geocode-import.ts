/**
 * Localisation des adresses d'un import Excel (Géoplateforme, même service que la saisie
 * d'adresse en ligne). Fonctions pures : l'appel réseau est fait par l'appelant.
 */

/** Score minimal (0 à 1) de l'API pour accepter un résultat. */
export const GEOCODE_MIN_SCORE = 0.6;

const SEARCH_ENDPOINT = "https://data.geopf.fr/geocodage/search";
const MAX_QUERY_CHARS = 200;

export type GeocodeInput = { streetNumber: string; street: string; postalCode: string; city: string };

export type GeocodedAddress = { longitude: number; latitude: number; inseeCode: string; banId: string };

/** Texte envoyé à l'API : adresse de la ligne du fichier, rien d'autre (ni nom, ni date). */
export function geocodeQuery(input: GeocodeInput): string {
  return [input.streetNumber, input.street, input.postalCode, input.city]
    .join(" ")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, MAX_QUERY_CHARS);
}

/** URL de recherche d'une adresse complète (un seul résultat), null si l'adresse est vide. */
export function geocodeUrl(input: GeocodeInput): string | null {
  const query = geocodeQuery(input);
  if (input.street.trim() === "" || query === "") return null;
  return `${SEARCH_ENDPOINT}?q=${encodeURIComponent(query)}&limit=1&index=address`;
}

/** Minuscules, sans accents, ponctuation et tirets ramenés à une espace. */
function normalizeCity(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function sameCity(a: string, b: string): boolean {
  const x = normalizeCity(a);
  const y = normalizeCity(b);
  if (x === "" || y === "") return true; // ville absente d'un côté : on s'en remet au code postal
  return x === y || x.startsWith(`${y} `) || y.startsWith(`${x} `);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/**
 * Réponse de l'API → coordonnées, ou null (résultat absent, score trop bas, code postal ou
 * ville différents de la ligne du fichier, données incomplètes). Ne lève jamais.
 */
export function mapGeocodeResponse(json: unknown, input: GeocodeInput): GeocodedAddress | null {
  if (!isRecord(json) || !Array.isArray(json.features)) return null;
  const feature: unknown = json.features[0];
  if (!isRecord(feature) || !isRecord(feature.properties) || !isRecord(feature.geometry)) return null;
  const p = feature.properties;
  const score = p.score;
  if (typeof score !== "number" || !Number.isFinite(score) || score < GEOCODE_MIN_SCORE) return null;

  const postcode = text(p.postcode);
  if (input.postalCode.trim() !== "" && postcode !== input.postalCode.trim()) return null;
  if (!sameCity(text(p.city), input.city)) return null;

  const inseeCode = text(p.citycode);
  if (!/^[0-9AB]{5}$/.test(inseeCode)) return null;
  const banId = text(p.id);
  const [longitude, latitude] = Array.isArray(feature.geometry.coordinates) ? feature.geometry.coordinates : [];
  if (typeof longitude !== "number" || typeof latitude !== "number") return null;
  if (!Number.isFinite(longitude) || !Number.isFinite(latitude) || Math.abs(longitude) > 180 || Math.abs(latitude) > 90) {
    return null;
  }
  return { longitude, latitude, inseeCode, banId: banId.slice(0, 100) };
}
