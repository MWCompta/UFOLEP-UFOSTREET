/**
 * Lecture de la version publiée (staff_schedule / public_schedule) : contrôle
 * de forme de l'instantané et mise en page par jour pour une vue en lecture
 * seule. L'instantané ne contient ni joueur·se ni éducateur·rice.
 */
import { z } from "zod";

const iso = z.string();
const ruptureFormat = z.enum(["together", "duels", "passages", "free"]);

/** Champs de groupe d'une rencontre publiée (tous facultatifs à la lecture). */
export const matchGroupFields = {
  groupId: z.string().optional(),
  groupLabel: z.string().optional(),
  categoryId: z.string().optional(),
  categoryLabel: z.string().optional(),
};

type MatchGroupFields = { groupId?: string; groupLabel?: string; categoryId?: string; categoryLabel?: string };

/** Une rencontre publiée porte son groupe, ou (instantané ancien) sa catégorie. */
export const hasMatchGroup = (m: MatchGroupFields) => m.groupId !== undefined || m.categoryId !== undefined;

/**
 * Groupe d'une rencontre publiée. Instantané ancien (sans groupe) : le groupe
 * est la catégorie. Groupe fusionné : pas de catégorie.
 */
export function withMatchGroup<T extends MatchGroupFields>({ groupId, groupLabel, ...m }: T) {
  return {
    ...m,
    groupId: (groupId ?? m.categoryId)!,
    groupLabel: groupLabel ?? m.categoryLabel ?? "",
  };
}

/** Catégorie publiée : sans groupe (instantané ancien), elle forme son propre groupe. */
export const categorySchema = z
  .object({ id: z.string(), label: z.string(), groupId: z.string().optional() })
  .transform((c) => ({ ...c, groupId: c.groupId ?? c.id }));

const matchSchema = z
  .object({
    phase: z.enum(["rotation", "rupture"]),
    round: z.number().nullable(),
    breakIndex: z.number().nullable(),
    workshopId: z.string(),
    workshopLabel: z.string(),
    locationLabel: z.string(),
    ...matchGroupFields,
    teams: z.array(
      z.object({
        teamId: z.string(),
        position: z.number(),
        number: z.number().nullable(),
        name: z.string(),
        plannedAt: z.string().nullable(),
      }),
    ),
  })
  .refine(hasMatchGroup, { message: "groupId ou categoryId attendu" })
  .transform(withMatchGroup);

const snapshotSchema = z.object({
  days: z.array(z.object({ dayIndex: z.number(), date: z.string(), categoryIds: z.array(z.string()).nullable() })),
  timeline: z.array(
    z.object({
      dayIndex: z.number(),
      kind: z.string(),
      round: z.number().nullable(),
      breakIndex: z.number().nullable(),
      label: z.string(),
      start: iso,
      end: iso,
    }),
  ),
  matches: z.array(matchSchema),
  workshops: z.array(z.object({ id: z.string(), label: z.string(), locationLabel: z.string() })),
  teams: z.array(
    z.object({
      teamId: z.string(),
      number: z.number().nullable(),
      name: z.string(),
      categoryId: z.string(),
      fromRound: z.number().int().optional(),
      absentRounds: z.array(z.tuple([z.number().int(), z.number().int().nullable()])).optional(),
    }),
  ),
  categories: z.array(categorySchema),
  /** Horaires des tours (classement public : repos acquis à la fin du tour). */
  rounds: z.array(z.object({ round: z.number(), dayIndex: z.number(), end: iso })).optional(),
  breaks: z.array(
    z.object({
      breakIndex: z.number(),
      kind: z.string(),
      ruptureFormat: ruptureFormat.nullable(),
      workshopId: z.string().nullable(),
    }),
  ),
});

export const publishedScheduleSchema = z.object({
  version: z.number().int(),
  publishedAt: z.string(),
  snapshot: snapshotSchema,
});

export type PublishedSchedule = z.infer<typeof publishedScheduleSchema>;
type Snapshot = PublishedSchedule["snapshot"];
type SnapshotMatch = Snapshot["matches"][number];

export type PublishedEntry = {
  kind: string;
  label: string;
  start: string;
  end: string;
  round: number | null;
  matches: {
    workshopId: string;
    workshopLabel: string;
    locationLabel: string;
    /** Nom du groupe de la rencontre (celui de la catégorie pour un groupe seul). */
    categoryLabel: string;
    teams: { label: string; plannedAt: string | null }[];
  }[];
};

export type PublishedDay = { dayIndex: number; date: string; entries: PublishedEntry[] };

export const teamLabel = (t: SnapshotMatch["teams"][number]) =>
  t.number !== null ? `n° ${t.number} ${t.name}` : t.name;

/**
 * Déroulé publié par jour ; avec un atelier, chaque tour ne garde que sa
 * rencontre sur cet atelier (les pauses et blocs restent, pour les horaires).
 */
export function publishedDays(snapshot: Snapshot, workshopId: string | null): PublishedDay[] {
  const matchesOf = (e: Snapshot["timeline"][number]) =>
    snapshot.matches
      .filter((m) =>
        e.round !== null
          ? m.phase === "rotation" && m.round === e.round
          : m.phase === "rupture" && m.breakIndex === e.breakIndex,
      )
      .filter((m) => workshopId === null || m.workshopId === workshopId)
      .sort(
        (a, b) =>
          a.workshopLabel.localeCompare(b.workshopLabel, "fr") || a.groupLabel.localeCompare(b.groupLabel, "fr"),
      )
      .map((m) => ({
        workshopId: m.workshopId,
        workshopLabel: m.workshopLabel,
        locationLabel: m.locationLabel,
        categoryLabel: m.groupLabel,
        teams: [...m.teams]
          .sort((a, b) => a.position - b.position)
          .map((t) => ({ label: teamLabel(t), plannedAt: t.plannedAt })),
      }));

  return [...snapshot.days]
    .sort((a, b) => a.dayIndex - b.dayIndex)
    .map((d) => ({
      dayIndex: d.dayIndex,
      date: d.date,
      entries: snapshot.timeline
        .filter((e) => e.dayIndex === d.dayIndex)
        .map((e) => ({
          kind: e.kind,
          label: e.label,
          start: e.start,
          end: e.end,
          round: e.round,
          matches: matchesOf(e),
        })),
    }));
}
