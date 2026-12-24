/** Erreur d'export dont le message est montré tel quel (lecture impossible, rien à exporter). */
export class ExportError extends Error {}

export const EXPORT_FAILED = "Le fichier n'a pas pu être préparé. Réessayez.";

/** Message montré après l'échec d'un export : celui d'une `ExportError`, sinon un message générique. */
export function exportFailureMessage(e: unknown): string {
  return e instanceof ExportError ? e.message : EXPORT_FAILED;
}
