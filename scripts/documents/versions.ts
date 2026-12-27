/**
 * Dates de version des documents produits, lues par la page Documents de
 * l'administration : src/content/documents/versions.json.
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export type DocumentKey = "technique" | "presentation";
export type Versions = Record<DocumentKey, string | null>;

export const VERSIONS_FILE = path.resolve(__dirname, "../../src/content/documents/versions.json");

/** Date du jour au format AAAA-MM-JJ (heure locale de la machine). */
export function todayVersion(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Enregistre la date de version d'un document, sans toucher aux autres. */
export async function writeVersion(key: DocumentKey, version: string): Promise<Versions> {
  let current: Versions = { technique: null, presentation: null };
  try {
    current = { ...current, ...(JSON.parse(await readFile(VERSIONS_FILE, "utf8")) as Partial<Versions>) };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  const next: Versions = { technique: current.technique, presentation: current.presentation, [key]: version };
  await writeFile(VERSIONS_FILE, `${JSON.stringify(next, null, 2)}\n`);
  return next;
}
