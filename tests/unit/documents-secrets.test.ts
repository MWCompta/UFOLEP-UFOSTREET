import { describe, expect, it } from "vitest";
import { assertNoSecrets } from "../../scripts/documents/secrets";

const SOURCE = "docs/documents/technique/08-maintenance.md";

describe("assertNoSecrets", () => {
  it.each([
    ["un jeton JWT", "jeton eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9 collé"],
    ["une clé Stripe live", "clé sk_live_abc123"],
    ["une clé Stripe test", "clé sk_test_abc123"],
    ["un jeton d'accès Supabase", "sbp_0123456789abcdefghijABCD"],
    ["l'identifiant du projet Supabase", "https://arzaaffnwzaxrkzmnkti.supabase.co"],
    ["une clé privée", "-----BEGIN PRIVATE KEY-----"],
    ["une valeur de service_role (=)", "service_role=abc"],
    ["une valeur de service_role (:)", "service_role: abc"],
    ["un mot de passe (=)", "password=hunter2"],
    ["un mot de passe (:)", "password : hunter2"],
  ])("refuse %s en nommant la source", (_label, text) => {
    expect(() => assertNoSecrets(text, SOURCE)).toThrow(SOURCE);
  });

  it("accepte un réglage cité par son nom, sans valeur", () => {
    expect(() =>
      assertNoSecrets(
        "la clé de service (`SUPABASE_SERVICE_ROLE_KEY`) sert aux scripts ; le rôle service_role contourne la RLS.",
        SOURCE,
      ),
    ).not.toThrow();
  });

  it("accepte un texte ordinaire", () => {
    expect(() =>
      assertNoSecrets("Le mot de passe se choisit à la première connexion.", SOURCE),
    ).not.toThrow();
  });
});
