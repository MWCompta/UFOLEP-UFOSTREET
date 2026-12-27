/**
 * Garde-fou des documents produits (document technique, présentation) :
 * refuse un texte qui contient une valeur ressemblant à un secret. Les
 * réglages se citent par leur nom et leur rôle, jamais par leur valeur.
 */

const PATTERNS: { label: string; re: RegExp }[] = [
  { label: "jeton JWT (eyJ…)", re: /eyJ[A-Za-z0-9_-]{20,}/ },
  { label: "clé Stripe (sk_live_ / sk_test_)", re: /sk_(live|test)_/ },
  { label: "jeton d'accès Supabase (sbp_…)", re: /sbp_[A-Za-z0-9]{20,}/ },
  { label: "identifiant du projet Supabase", re: /arzaaffnwzaxrkzmnkti/ },
  { label: "clé privée (-----BEGIN)", re: /-----BEGIN/ },
  { label: "valeur de service_role", re: /service_role\s*[=:]\s*\S/ },
  { label: "mot de passe en clair", re: /password\s*[=:]\s*\S/i },
];

export function assertNoSecrets(text: string, source: string): void {
  for (const { label, re } of PATTERNS) {
    if (re.test(text)) {
      throw new Error(
        `${source} : le texte contient une valeur ressemblant à un secret (${label}). Fichier non produit.`,
      );
    }
  }
}
