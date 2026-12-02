const TZ = "Europe/Paris";

const parts = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

/** Heure murale de Paris pour un instant, exprimée comme si c'était de l'UTC (ms). */
function parisWallAsUtc(instant: number): number {
  const p = Object.fromEntries(parts.formatToParts(new Date(instant)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
}

const LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/** « 2027-04-23T18:30 » (datetime-local, heure de Paris) → ISO avec décalage (UTC), ou null si invalide. */
export function parisLocalToIso(local: string): string | null {
  const m = LOCAL.exec(local);
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  const check = new Date(wall);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  if (h > 23 || mi > 59) return null;
  // Deux passes : l'écart de Paris dépend de l'instant recherché (changements d'heure).
  let instant = wall - (parisWallAsUtc(wall) - wall);
  instant = wall - (parisWallAsUtc(instant) - instant);
  if (parisWallAsUtc(instant) !== wall) return null; // heure inexistante (saut du printemps)
  return new Date(instant).toISOString();
}

/** ISO → valeur de datetime-local en heure de Paris (« » si vide ou invalide). */
export function isoToParisLocal(iso: string | null): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  return new Date(parisWallAsUtc(t)).toISOString().slice(0, 16);
}
