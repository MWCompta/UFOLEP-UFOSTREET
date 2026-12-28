import { spawnSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";

// scripts/ops/pg-env.sh, sourcé comme dans les workflows (set -euo pipefail).
const SCRIPT = path.resolve(__dirname, "../../scripts/ops/pg-env.sh");

function source(url: string) {
  const r = spawnSync(
    "bash",
    ["-c", `set -euo pipefail; source "${SCRIPT}"; echo "SUITE PGHOST=$PGHOST PGPASSWORD=$PGPASSWORD"`],
    { env: { NODE_ENV: "test", PATH: process.env.PATH ?? "", SUPABASE_DB_URL: url }, encoding: "utf8" },
  );
  return { status: r.status, out: r.stdout + r.stderr };
}

const GENERIC =
  "::error::SUPABASE_DB_URL illisible : vérifiez la chaîne de connexion (caractères spéciaux à encoder).";

describe("pg-env.sh", () => {
  it("exporte les variables et masque hôte, utilisateur et mot de passe (encodé)", () => {
    const r = source("postgresql://postgres.abcref:Mot%2Fde%23passe@aws-0-eu-west-1.pooler.supabase.com:5432/postgres");
    expect(r.status).toBe(0);
    expect(r.out).toContain("::add-mask::Mot/de#passe");
    expect(r.out).toContain("::add-mask::postgres.abcref");
    expect(r.out).toContain("SUITE PGHOST=aws-0-eu-west-1.pooler.supabase.com PGPASSWORD=Mot/de#passe");
  });

  for (const [label, secret] of [
    ["/", "Zq7/Kx9secret"],
    ["#", "Zq7#Kx9secret"],
    ["?", "Zq7?Kx9secret"],
    ["/ puis chiffres", "4242/Kx9secret"],
  ] as const) {
    it(`mot de passe avec « ${label} » non encodé : message générique, aucun morceau affiché, échec`, () => {
      const r = source(`postgresql://postgres.abcref:${secret}@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`);
      expect(r.status).not.toBe(0);
      expect(r.out.trim()).toBe(GENERIC);
      for (const part of secret.split(/[/#?]/)) expect(r.out).not.toContain(part);
      expect(r.out).not.toContain("SUITE");
    });
  }

  for (const [label, code] of [
    ["%0A", "%0A"],
    ["%0D", "%0D"],
    ["%00", "%00"],
    ["%7F", "%7F"],
  ] as const) {
    it(`caractère de contrôle ${label} dans le mot de passe : message générique, rien d'affiché, échec`, () => {
      const r = source(
        `postgresql://postgres.abcref:Zq7${code}Kx9secret@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`,
      );
      expect(r.status).not.toBe(0);
      expect(r.out.trim()).toBe(GENERIC);
      for (const part of ["Zq7", "Kx9secret", "SUITE", "::add-mask::"]) expect(r.out).not.toContain(part);
    });
  }

  it("chaîne absente : échec", () => {
    const r = source("");
    expect(r.status).not.toBe(0);
    expect(r.out).not.toContain("SUITE");
  });
});
