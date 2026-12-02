const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/** 4 caractères [a-z0-9] tirés de crypto.getRandomValues (suffixe d'adresse de tournoi). */
export function randomSlugSuffix(): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
}
