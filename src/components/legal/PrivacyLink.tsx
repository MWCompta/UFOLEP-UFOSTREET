import Link from "next/link";

/**
 * Renvoi vers la page « Données personnelles », à côté des formulaires. Ouvre un nouvel
 * onglet pour ne pas perdre la saisie en cours.
 */
export function PrivacyLink() {
  return (
    <Link href="/donnees-personnelles" target="_blank" className="font-semibold underline">
      Données personnelles
    </Link>
  );
}
