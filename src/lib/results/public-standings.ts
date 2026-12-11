/**
 * Instantané réduit au classement (`StandingsSnapshot`) : la page publique le lit
 * dans `public_schedule` et ne l'envoie qu'à lui au navigateur (pas de libellés
 * d'ateliers ni d'horaires de rencontres). Contrôle de forme seulement : aucun calcul.
 */
import { z } from "zod";
import type { StandingsSnapshot } from "@/domain/ranking/standings";

const schema = z.object({
  days: z.array(z.object({ dayIndex: z.number(), categoryIds: z.array(z.string()).nullable() })),
  rounds: z.array(z.object({ round: z.number(), dayIndex: z.number(), end: z.string() })),
  matches: z.array(
    z.object({
      phase: z.enum(["rotation", "rupture"]),
      round: z.number().nullable(),
      categoryId: z.string(),
      teams: z.array(z.object({ teamId: z.string() })),
    }),
  ),
  teams: z.array(
    z.object({ teamId: z.string(), number: z.number().nullable(), name: z.string(), categoryId: z.string() }),
  ),
  categories: z.array(z.object({ id: z.string(), label: z.string() })),
});

/** Sous-ensemble de l'instantané lu par le classement (rencontres de rotation seules) ; null si illisible. */
export function parseStandingsSnapshot(raw: unknown): StandingsSnapshot | null {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return null;
  const s = parsed.data;
  return { ...s, matches: s.matches.filter((m) => m.phase === "rotation") };
}
