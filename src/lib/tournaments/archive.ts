/**
 * Archivage automatique (module 6c, spec § 6.2) : ligne affichée au chargé sur un tournoi terminé.
 * `dueOn` = archive_due_on (fin prévue ou clôture réelle + 30 jours, « AAAA-MM-JJ ») ; la tâche
 * nocturne archive les tournois dont l'échéance est passée, donc la nuit qui suit : c'est cette
 * date qui est annoncée.
 */
export type ArchiveInfo = { kind: "due"; label: string } | { kind: "suspended" };

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

const longDate = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** « 1er juin 2027 », « 15 mars 2027 ». */
function frenchLongDate(utcMs: number): string {
  return longDate
    .formatToParts(new Date(utcMs))
    .map((p) => (p.type === "day" && p.value === "1" ? "1er" : p.value))
    .join("");
}

/**
 * Date annoncée de l'archivage automatique : la nuit qui suit l'échéance (« 1er juin 2027 ») ;
 * null pour une échéance inconnue ou illisible. Même date sur l'onglet Résultats et la liste
 * « Archivage suspendu ».
 */
export function autoArchiveDate(dueOn: string | null): string | null {
  const m = dueOn === null ? null : DAY.exec(dueOn);
  if (!m) return null;
  const [y, mo, d] = m.slice(1).map(Number);
  const due = Date.UTC(y, mo - 1, d);
  const check = new Date(due);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  return frenchLongDate(due + 86_400_000);
}

export function archiveInfo(input: { status: string; dueOn: string | null; suspended: boolean }): ArchiveInfo | null {
  if (input.status !== "finished") return null;
  if (input.suspended) return { kind: "suspended" };
  const date = autoArchiveDate(input.dueOn);
  return date === null ? null : { kind: "due", label: `Archivage automatique le ${date}` };
}
