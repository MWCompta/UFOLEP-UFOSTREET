import { geocodeUrl, mapGeocodeResponse } from "@/domain/address/geocode-import";
import type { ImportTeam } from "@/lib/registration/excel-template";

/** Requêtes simultanées au plus (l'API Géoplateforme tolère bien davantage). */
export const GEOCODE_CONCURRENCY = 8;
const REQUEST_TIMEOUT_MS = 8000;
/** Pause après chaque requête d'un même « fil » (8 fils × 1 requête / 200 ms ≤ 40 req/s). */
export const REQUEST_SPACING_MS = 200;
/** Pauses avant les nouvelles tentatives en cas de réponse 429 ou 5xx. */
export const RETRY_DELAYS_MS = [1000, 3000];

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** located : coordonnées trouvées ; not_found : adresse non reconnue ; unavailable : service injoignable. */
export type GeocodeOutcome = "located" | "not_found" | "unavailable";

export type GeocodedImport = {
  /** Équipes avec coordonnées, code INSEE et identifiant BAN pour les adresses localisées. */
  teams: ImportTeam[];
  /** Même forme que `teams[i].players[j]`. */
  outcomes: GeocodeOutcome[][];
};

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

/**
 * Localise chaque joueur·se du fichier (une requête par adresse distincte, quelques-unes à
 * la fois). Un échec réseau n'interrompt pas l'import : l'adresse reste « inconnue ».
 */
export async function geocodeImportTeams(
  teams: ImportTeam[],
  onProgress: (done: number, total: number) => void,
  fetcher: Fetcher = (url, init) => fetch(url, init),
): Promise<GeocodedImport> {
  const urls = new Set<string>();
  for (const team of teams) {
    for (const player of team.players) {
      const url = geocodeUrl(player);
      if (url) urls.add(url);
    }
  }

  // Réponse JSON par URL ; null = requête échouée.
  const responses = new Map<string, unknown>();
  const queue = [...urls];
  const total = queue.length;
  let done = 0;
  onProgress(0, total);

  async function fetchJson(url: string): Promise<unknown> {
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await fetcher(url, {
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          credentials: "omit",
          referrerPolicy: "no-referrer",
        });
        if (res.ok) return await res.json();
        // Trop de requêtes ou erreur passagère du service : on réessaie après une pause.
        if ((res.status === 429 || res.status >= 500) && attempt < RETRY_DELAYS_MS.length) {
          await sleep(RETRY_DELAYS_MS[attempt]);
          continue;
        }
        return null;
      } catch {
        return null;
      }
    }
  }

  async function worker() {
    for (let url = queue.shift(); url !== undefined; url = queue.shift()) {
      responses.set(url, await fetchJson(url));
      // Espacement : 8 requêtes simultanées au plus et une pause par requête, pour rester
      // sous la limite de l'API (environ 50 requêtes par seconde et par adresse IP).
      if (queue.length > 0) await sleep(REQUEST_SPACING_MS);
      done += 1;
      onProgress(done, total);
    }
  }
  await Promise.all(Array.from({ length: Math.min(GEOCODE_CONCURRENCY, total) }, worker));

  const outcomes: GeocodeOutcome[][] = [];
  const located = teams.map((team, t) => {
    outcomes[t] = [];
    return {
      ...team,
      players: team.players.map((player, p) => {
        const url = geocodeUrl(player);
        const json = url ? responses.get(url) : undefined;
        if (json === null) {
          outcomes[t][p] = "unavailable";
          return player;
        }
        const found = json === undefined ? null : mapGeocodeResponse(json, player);
        if (!found) {
          outcomes[t][p] = "not_found";
          return player;
        }
        outcomes[t][p] = "located";
        return { ...player, longitude: found.longitude, latitude: found.latitude, inseeCode: found.inseeCode, banId: found.banId };
      }),
    };
  });
  return { teams: located, outcomes };
}
