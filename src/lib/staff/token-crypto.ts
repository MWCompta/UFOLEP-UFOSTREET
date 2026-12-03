/**
 * Chiffrement du jeton staff pour pouvoir réafficher le lien d'accès au chargé du tournoi.
 * AES-GCM 256 (Web Crypto), IV aléatoire de 12 octets, identifiant de l'accès en données
 * associées (un chiffré ne peut pas être déplacé vers un autre accès).
 * Format : « v1.<iv base64url>.<chiffré + étiquette base64url> ».
 * Clé : secret STAFF_TOKEN_KEY, 32 octets en base64 (`openssl rand -base64 32`).
 * Les erreurs ne portent jamais la clé, le jeton ni le chiffré.
 */

const VERSION = "v1";
const IV_BYTES = 12;
/** 32 octets en base64 standard : 43 caractères puis « = ». */
const KEY_PATTERN = /^[A-Za-z0-9+/]{43}=$/;
const CIPHERTEXT_PATTERN = /^v1\.([A-Za-z0-9_-]{16})\.([A-Za-z0-9_-]{22,400})$/;

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Vrai si la valeur est une clé de 32 octets en base64. */
export function isValidStaffTokenKey(keyB64: string | null | undefined): keyB64 is string {
  return typeof keyB64 === "string" && KEY_PATTERN.test(keyB64) && fromBase64(keyB64).length === 32;
}

async function importKey(keyB64: string, usage: "encrypt" | "decrypt"): Promise<CryptoKey> {
  if (!isValidStaffTokenKey(keyB64)) throw new Error("INVALID_STAFF_TOKEN_KEY");
  return globalThis.crypto.subtle.importKey("raw", fromBase64(keyB64), { name: "AES-GCM" }, false, [usage]);
}

function additionalData(tokenId: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(tokenId);
}

export async function encryptStaffToken(token: string, keyB64: string, tokenId: string): Promise<string> {
  const key = await importKey(keyB64, "encrypt");
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const encrypted = await globalThis.crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: additionalData(tokenId) },
    key,
    new TextEncoder().encode(token),
  );
  return `${VERSION}.${toBase64Url(iv)}.${toBase64Url(new Uint8Array(encrypted))}`;
}

/** Déchiffre ; toute anomalie (format, clé, accès, altération) → STAFF_TOKEN_DECRYPT_FAILED. */
export async function decryptStaffToken(ciphertext: string, keyB64: string, tokenId: string): Promise<string> {
  const key = await importKey(keyB64, "decrypt");
  const match = CIPHERTEXT_PATTERN.exec(ciphertext);
  if (!match) throw new Error("STAFF_TOKEN_DECRYPT_FAILED");
  try {
    const plain = await globalThis.crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromBase64(match[1]), additionalData: additionalData(tokenId) },
      key,
      fromBase64(match[2]),
    );
    return new TextDecoder("utf-8", { fatal: true }).decode(plain);
  } catch {
    throw new Error("STAFF_TOKEN_DECRYPT_FAILED");
  }
}
