import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Le compteur de consultations reçoit le slug enregistré du tournoi (`tournament.slug` / `t.slug`),
// jamais le paramètre brut de l'adresse (casse ou encodage différents d'un même tournoi).
const root = join(process.cwd(), "src/app/(tournoi)/t");
const pages = (readdirSync(root, { recursive: true }) as string[])
  .filter((f) => f.endsWith("page.tsx"))
  .map((f) => ({ file: f, source: readFileSync(join(root, f), "utf8") }))
  .filter((p) => p.source.includes("<PageViewPing"));

describe("PageViewPing sur les pages publiques", () => {
  it("trouve les pages publiques comptées", () => {
    expect(pages.length).toBeGreaterThanOrEqual(9);
  });

  it.each(pages.map((p) => [p.file, p.source]))("%s : slug enregistré du tournoi", (_file, source) => {
    const props = [...source.matchAll(/<PageViewPing\s+slug=\{([^}]+)\}/g)].map((m) => m[1]);
    expect(props.length).toBeGreaterThan(0);
    for (const p of props) expect(p).toMatch(/^(tournament|t)\.slug$/);
  });
});
