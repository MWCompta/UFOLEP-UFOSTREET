import { describe, expect, it } from "vitest";
import {
  checkMigrations,
  parseApplied,
  report,
  versionsFromFiles,
} from "../../scripts/ops/check-migrations";

const FILES = [
  "20261201000100_core.sql",
  "20261202000600_explicit_table_grants.sql",
  "20270102002900_backups_bucket.sql",
  "README.md",
];

describe("contrôle des migrations : versions du dépôt", () => {
  it("lit la version (préfixe daté) des seuls fichiers .sql, triée", () =>
    expect(versionsFromFiles([...FILES].reverse())).toEqual([
      "20261201000100",
      "20261202000600",
      "20270102002900",
    ]));
});

describe("contrôle des migrations : versions appliquées", () => {
  it("une version par ligne, espaces et lignes vides ignorés", () =>
    expect(parseApplied(" 20261201000100 \n\n20261202000600\r\n")).toEqual(["20261201000100", "20261202000600"]));
});

describe("contrôle des migrations : comparaison", () => {
  it("aucune manquante : succès sans message d'erreur", () => {
    const r = checkMigrations(FILES, ["20261201000100", "20261202000600", "20270102002900"]);
    expect(r).toEqual({ missing: [], unknown: [] });
    const out = report(r);
    expect(out.exitCode).toBe(0);
    expect(out.errors).toEqual([]);
    expect(out.warnings).toEqual([]);
  });

  it("une manquante : échec avec le message attendu", () => {
    const r = checkMigrations(FILES, ["20261201000100", "20261202000600"]);
    expect(r.missing).toEqual(["20270102002900"]);
    const out = report(r);
    expect(out.exitCode).toBe(1);
    expect(out.errors).toEqual([
      "Migrations à appliquer en production avant la mise en ligne : 20270102002900",
    ]);
  });

  it("plusieurs manquantes : toutes listées dans l'ordre", () => {
    const out = report(checkMigrations(FILES, ["20261201000100"]));
    expect(out.errors).toEqual([
      "Migrations à appliquer en production avant la mise en ligne : 20261202000600, 20270102002900",
    ]);
  });

  it("version en base inconnue du dépôt : avertissement, pas d'échec", () => {
    const r = checkMigrations(FILES, ["20261201000100", "20261202000600", "20270102002900", "20990101000000"]);
    expect(r).toEqual({ missing: [], unknown: ["20990101000000"] });
    const out = report(r);
    expect(out.exitCode).toBe(0);
    expect(out.errors).toEqual([]);
    expect(out.warnings).toEqual([
      "Version présente en production mais absente du dépôt : 20990101000000",
    ]);
  });

  it("aucune version appliquée lue : tout est manquant (échec)", () => {
    expect(report(checkMigrations(FILES, [])).exitCode).toBe(1);
  });
});
