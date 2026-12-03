/**
 * Charge les périmètres QPV et la liste des communes FRR dans qpv_areas et
 * frr_communes (idempotent : insert ... on conflict do update, lots de 500 lignes).
 *
 * Usage :
 *   pnpm load:priority-areas <qpv.geojson> <frr.csv> [options]
 *
 * Connexion : par défaut l'API Supabase avec la clé de service
 * (NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY, lues dans .env.local
 * s'il existe) ; ou une base PostgreSQL directe avec --pg <url> (base locale).
 *
 * Sources officielles attendues (à télécharger à la main, rien n'est téléchargé ici) :
 *  - QPV : data.gouv.fr, « Quartiers prioritaires de la politique de la ville
 *    (QPV) — 2024 » (ANCT), export GeoJSON en WGS84 (EPSG:4326), entités
 *    Polygon / MultiPolygon avec les propriétés code_qp, lib_qp, insee_com.
 *  - FRR : data.gouv.fr / ANCT, liste des communes classées « France Ruralités
 *    Revitalisation » (FRR, arrêté de 2024), au format CSV avec une colonne de
 *    code INSEE de la commune (séparateur « ; » ou « , »).
 *  Adresses exactes des jeux à vérifier sur data.gouv.fr au moment du chargement
 *  (pages de l'ANCT) ; les noms de colonnes se règlent par les options ci-dessous.
 *
 * Options (noms de propriétés / colonnes, si le fichier diffère) :
 *   --pg <url>              connexion PostgreSQL directe au lieu de l'API
 *   --qpv-code <nom>        propriété du code quartier (défaut code_qp)
 *   --qpv-name <nom>        propriété du nom du quartier (défaut lib_qp)
 *   --qpv-commune <nom>     propriété du code INSEE de la commune (défaut insee_com)
 *   --frr-insee <nom>       colonne du code INSEE (défaut insee_com)
 *   --frr-name <nom>        colonne du nom de commune (défaut nom_com)
 *   --frr-delimiter <c>     séparateur CSV (défaut : détecté)
 */
import { existsSync, readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { createClient } from "@supabase/supabase-js";
import { Client } from "pg";
import {
  DEFAULT_FRR_FIELDS,
  DEFAULT_QPV_FIELDS,
  chunk,
  parseFrrCsv,
  parseQpvGeoJson,
  type FrrRow,
  type QpvRow,
} from "./lib/priority-areas";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

type Upsert = (table: "qpv_areas" | "frr_communes", key: string, rows: (QpvRow | FrrRow)[]) => Promise<void>;

function supabaseUpsert(): Upsert {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont requis (ou --pg <url>)");
  }
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return async (table, key, rows) => {
    const { error } = await db.from(table).upsert(rows, { onConflict: key });
    if (error) throw new Error(`${table} : ${error.message}`);
  };
}

function pgUpsert(client: Client): Upsert {
  return async (table, key, rows) => {
    const columns = Object.keys(rows[0]);
    const params: unknown[] = [];
    const values = rows.map((row) => {
      const cells = columns.map((c) => {
        const v = (row as Record<string, unknown>)[c];
        params.push(c === "rings" ? JSON.stringify(v) : v);
        return `$${params.length}`;
      });
      return `(${cells.join(", ")})`;
    });
    const updates = columns.filter((c) => c !== key).map((c) => `${c} = excluded.${c}`);
    await client.query(
      `insert into public.${table} (${columns.join(", ")}) values ${values.join(", ")}
       on conflict (${key}) do update set ${updates.join(", ")}`,
      params,
    );
  };
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      pg: { type: "string" },
      "qpv-code": { type: "string", default: DEFAULT_QPV_FIELDS.code },
      "qpv-name": { type: "string", default: DEFAULT_QPV_FIELDS.name },
      "qpv-commune": { type: "string", default: DEFAULT_QPV_FIELDS.commune },
      "frr-insee": { type: "string", default: DEFAULT_FRR_FIELDS.insee },
      "frr-name": { type: "string", default: DEFAULT_FRR_FIELDS.name },
      "frr-delimiter": { type: "string" },
    },
  });
  const [qpvPath, frrPath] = positionals;
  if (!qpvPath || !frrPath) {
    throw new Error("Usage : pnpm load:priority-areas <qpv.geojson> <frr.csv> [--pg <url>]");
  }

  const qpv = parseQpvGeoJson(readFileSync(qpvPath, "utf8"), {
    code: values["qpv-code"],
    name: values["qpv-name"],
    commune: values["qpv-commune"],
  });
  const frr = parseFrrCsv(readFileSync(frrPath, "utf8"), {
    insee: values["frr-insee"],
    name: values["frr-name"],
    delimiter: values["frr-delimiter"],
  });
  if (qpv.length === 0 || frr.length === 0) throw new Error("Fichier vide : rien n'est chargé.");

  // Cible affichée avant toute écriture (aucun mot de passe).
  const target = values.pg ? new URL(values.pg).host : new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://inconnu").host;
  console.log(`Cible : ${target}`);

  let client: Client | null = null;
  let upsert: Upsert;
  if (values.pg) {
    client = new Client({ connectionString: values.pg });
    await client.connect();
    upsert = pgUpsert(client);
  } else {
    upsert = supabaseUpsert();
  }
  try {
    // Lots réduits : un quartier porte de gros multipolygones.
    for (const batch of chunk(qpv, 50)) await upsert("qpv_areas", "code", batch);
    for (const batch of chunk(frr)) await upsert("frr_communes", "insee_code", batch);
  } finally {
    await client?.end();
  }
  console.log(`${qpv.length} quartiers prioritaires et ${frr.length} communes FRR chargés.`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
