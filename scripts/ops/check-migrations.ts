/**
 * Contrôle avant mise en ligne : toutes les migrations du dépôt (supabase/migrations/*.sql)
 * sont-elles appliquées dans la base visée ?
 *
 * Usage : pnpm exec tsx scripts/ops/check-migrations.ts <fichier-des-versions-appliquées>
 * Le fichier contient une version par ligne (sortie de
 * `psql -At -c "select version from supabase_migrations.schema_migrations"`).
 * Code de sortie 1 s'il manque une migration ; une version en base absente du dépôt
 * donne seulement un avertissement.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export type MigrationCheck = { missing: string[]; unknown: string[] };

/** Versions (préfixe daté avant « _ ») des fichiers .sql, triées. */
export function versionsFromFiles(files: string[]): string[] {
  return files
    .filter((f) => f.endsWith(".sql"))
    .map((f) => path.basename(f).split("_")[0])
    .filter((v) => /^\d+$/.test(v))
    .sort();
}

/** Une version par ligne ; espaces et lignes vides ignorés. */
export function parseApplied(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== "");
}

export function checkMigrations(files: string[], applied: string[]): MigrationCheck {
  const repo = versionsFromFiles(files);
  const inDb = new Set(applied);
  const inRepo = new Set(repo);
  return {
    missing: repo.filter((v) => !inDb.has(v)),
    unknown: [...inDb].filter((v) => !inRepo.has(v)).sort(),
  };
}

export function report(r: MigrationCheck): { exitCode: 0 | 1; errors: string[]; warnings: string[] } {
  const warnings = r.unknown.map((v) => `Version présente en production mais absente du dépôt : ${v}`);
  if (r.missing.length === 0) return { exitCode: 0, errors: [], warnings };
  return {
    exitCode: 1,
    errors: [`Migrations à appliquer en production avant la mise en ligne : ${r.missing.join(", ")}`],
    warnings,
  };
}

function main() {
  const appliedFile = process.argv[2];
  if (!appliedFile) throw new Error("Usage : check-migrations.ts <fichier-des-versions-appliquées>");
  const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../supabase/migrations");
  const files = readdirSync(dir);
  const out = report(checkMigrations(files, parseApplied(readFileSync(appliedFile, "utf8"))));
  // Annotations GitHub Actions (« ::warning:: », « ::error:: ») : visibles dans le résumé de l'exécution.
  const gh = process.env.GITHUB_ACTIONS === "true";
  for (const w of out.warnings) console.log(gh ? `::warning::${w}` : `Avertissement : ${w}`);
  for (const e of out.errors) console.error(gh ? `::error::${e}` : e);
  if (out.exitCode === 0) console.log(`Migrations à jour (${versionsFromFiles(files).length} dans le dépôt).`);
  process.exit(out.exitCode);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}
