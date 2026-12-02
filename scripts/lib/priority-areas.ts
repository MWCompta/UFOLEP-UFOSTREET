/**
 * Lecture des jeux de données officiels QPV (GeoJSON) et FRR (CSV) en lignes
 * prêtes pour les tables qpv_areas et frr_communes. Fonctions pures (aucun accès
 * réseau ni base) : testées dans tests/unit/priority-areas-loader.test.ts.
 */

export type Position = [number, number];
/** Anneaux d'un polygone : le premier est l'extérieur, les suivants des trous. */
export type Polygon = Position[][];

export type QpvRow = {
  code: string;
  name: string | null;
  commune_insee: string | null;
  min_lon: number;
  min_lat: number;
  max_lon: number;
  max_lat: number;
  /** Multipolygone : tableau de polygones, chacun tableau d'anneaux [[lon, lat], ...]. */
  rings: Polygon[];
};

export type FrrRow = { insee_code: string; name: string | null };

export type QpvFields = { code: string; name: string; commune: string };
export type FrrFields = { insee: string; name: string; delimiter?: string };

/** Noms de propriétés du fichier « QPV 2024 » de data.gouv.fr (modifiables en option). */
export const DEFAULT_QPV_FIELDS: QpvFields = { code: "code_qp", name: "lib_qp", commune: "insee_com" };
/** Colonnes de la liste des communes FRR (modifiables en option). */
export const DEFAULT_FRR_FIELDS: FrrFields = { insee: "insee_com", name: "nom_com" };

const INSEE = /^[0-9AB]{5}$/;

function position(value: unknown, where: string): Position {
  if (
    !Array.isArray(value) ||
    value.length < 2 ||
    typeof value[0] !== "number" ||
    typeof value[1] !== "number" ||
    !Number.isFinite(value[0]) ||
    !Number.isFinite(value[1]) ||
    value[0] < -180 ||
    value[0] > 180 ||
    value[1] < -90 ||
    value[1] > 90
  ) {
    throw new Error(`${where} : coordonnée invalide (WGS84 [lon, lat] attendu)`);
  }
  return [value[0], value[1]];
}

function polygon(value: unknown, where: string): Polygon {
  if (!Array.isArray(value) || value.length === 0) throw new Error(`${where} : polygone vide`);
  return value.map((ring, i) => {
    if (!Array.isArray(ring) || ring.length < 3) throw new Error(`${where} : anneau ${i} invalide`);
    return ring.map((p) => position(p, where));
  });
}

function text(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  return s === "" ? null : s;
}

/** GeoJSON (FeatureCollection de Polygon / MultiPolygon, WGS84) → lignes qpv_areas. */
export function parseQpvGeoJson(input: string | unknown, fields: QpvFields = DEFAULT_QPV_FIELDS): QpvRow[] {
  const doc = typeof input === "string" ? JSON.parse(input) : input;
  if (!doc || typeof doc !== "object" || (doc as { type?: unknown }).type !== "FeatureCollection") {
    throw new Error("GeoJSON : FeatureCollection attendue");
  }
  const features = (doc as { features?: unknown }).features;
  if (!Array.isArray(features)) throw new Error("GeoJSON : features manquantes");

  const byCode = new Map<string, QpvRow>();
  features.forEach((feature: unknown, index) => {
    const f = feature as { properties?: Record<string, unknown>; geometry?: { type?: unknown; coordinates?: unknown } };
    const props = f?.properties ?? {};
    const code = text(props[fields.code]);
    const where = `entité ${index}${code ? ` (${code})` : ""}`;
    if (!code) throw new Error(`${where} : propriété « ${fields.code} » absente`);
    const geometry = f.geometry;
    let polygons: Polygon[];
    if (geometry?.type === "Polygon") {
      polygons = [polygon(geometry.coordinates, where)];
    } else if (geometry?.type === "MultiPolygon" && Array.isArray(geometry.coordinates)) {
      polygons = geometry.coordinates.map((p) => polygon(p, where));
    } else {
      throw new Error(`${where} : géométrie Polygon ou MultiPolygon attendue`);
    }
    if (polygons.length === 0) throw new Error(`${where} : géométrie vide`);
    const commune = text(props[fields.commune]);

    // Un même quartier découpé en plusieurs entités : polygones réunis.
    const previous = byCode.get(code);
    const all = previous ? [...previous.rings, ...polygons] : polygons;
    let minLon = Infinity;
    let minLat = Infinity;
    let maxLon = -Infinity;
    let maxLat = -Infinity;
    // Le rectangle englobant ne dépend que des anneaux extérieurs.
    for (const [lon, lat] of all.flatMap((p) => p[0])) {
      minLon = Math.min(minLon, lon);
      minLat = Math.min(minLat, lat);
      maxLon = Math.max(maxLon, lon);
      maxLat = Math.max(maxLat, lat);
    }
    byCode.set(code, {
      code,
      name: previous?.name ?? text(props[fields.name]),
      commune_insee: previous?.commune_insee ?? (commune && INSEE.test(commune) ? commune : null),
      min_lon: minLon,
      min_lat: minLat,
      max_lon: maxLon,
      max_lat: maxLat,
      rings: all,
    });
  });
  return [...byCode.values()];
}

/** Découpe une ligne CSV (guillemets doublés gérés). */
function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
      } else {
        cur += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === delimiter) {
      out.push(cur);
      cur = "";
    } else {
      cur += c;
    }
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

/** CSV des communes FRR → lignes frr_communes (séparateur « ; » ou « , » détecté). */
export function parseFrrCsv(input: string, fields: FrrFields = DEFAULT_FRR_FIELDS): FrrRow[] {
  const lines = input.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim() !== "");
  if (lines.length === 0) throw new Error("CSV FRR vide");
  const delimiter = fields.delimiter ?? (lines[0].includes(";") ? ";" : ",");
  const header = splitCsvLine(lines[0], delimiter).map((h) => h.toLowerCase());
  const inseeIdx = header.indexOf(fields.insee.toLowerCase());
  if (inseeIdx < 0) throw new Error(`CSV FRR : colonne « ${fields.insee} » absente`);
  const nameIdx = header.indexOf(fields.name.toLowerCase());

  const byCode = new Map<string, FrrRow>();
  lines.slice(1).forEach((line, i) => {
    const cells = splitCsvLine(line, delimiter);
    // Code INSEE parfois enregistré comme nombre (zéro initial perdu) : complété.
    const raw = (cells[inseeIdx] ?? "").toUpperCase();
    const code = /^[0-9]{4}$/.test(raw) ? `0${raw}` : raw;
    if (!INSEE.test(code)) throw new Error(`CSV FRR ligne ${i + 2} : code INSEE invalide « ${raw} »`);
    if (!byCode.has(code)) {
      byCode.set(code, { insee_code: code, name: nameIdx >= 0 ? text(cells[nameIdx]) : null });
    }
  });
  return [...byCode.values()];
}

/** Découpe en lots (upserts de 500 lignes au plus). */
export function chunk<T>(rows: T[], size = 500): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}
