"use client";

import { useEffect, useMemo, useState } from "react";
import { useLive } from "@/components/live/LiveProvider";
import { useLiveResults } from "@/components/results/useLiveResults";
import { computeGamification } from "@/domain/gamification/compute";
import type { GamificationState } from "@/domain/gamification/types";
import { readGamification } from "@/lib/gamification/fetch";
import { gamificationInput } from "@/lib/gamification/projection";
import type { PublicGamification } from "@/lib/gamification/schemas";
import { startPolledFeed } from "@/lib/results/polled-feed";
import { publishedScheduleSchema, type PublishedSchedule } from "@/lib/schedule/published";
import { createBrowserSupabase } from "@/lib/supabase/browser";

/** `public_gamification` est lourde : relue toutes les 60 s, jamais au rythme des résultats. */
const INTERVAL_MS = 60_000;
/** Écart minimal entre deux lectures, retour sur l'onglet compris (marge pour le minuteur). */
const MIN_GAP_MS = 55_000;

type Read = {
  slug: string;
  schedule: PublishedSchedule | null;
  data: PublicGamification | null;
  /** La première lecture est terminée (réussie ou non). */
  ready: boolean;
};

const empty = (slug: string): Read => ({ slug, schedule: null, data: null, ready: false });

/** Planning publié, null s'il est absent ou illisible (nouvel essai à la lecture suivante). */
async function readSchedule(
  supabase: ReturnType<typeof createBrowserSupabase>,
  slug: string,
): Promise<PublishedSchedule | null> {
  const { data, error } = await supabase.rpc("public_schedule", { p_slug: slug });
  if (error || data == null) {
    if (error) console.error("public_schedule", error.message);
    return null;
  }
  const parsed = publishedScheduleSchema.safeParse(data);
  if (parsed.success) return parsed.data;
  console.error("public_schedule : forme invalide", parsed.error.message);
  return null;
}

/**
 * Défis et trophées d'un tournoi, calculés dans le navigateur : résultats en direct, déroulé du
 * `LiveProvider` de la page (facultatif), planning publié lu une fois et `public_gamification`.
 * `state` reste null tant que le planning, les résultats et la première lecture de la gamification
 * manquent. Le tournoi est clos quand la lecture publique renvoie ses trophées (elle ne le fait que
 * pour un tournoi terminé ou archivé) : la page n'a pas à le dire.
 */
export function useGamification(slug: string): {
  state: GamificationState | null;
  data: PublicGamification | null;
  workshops: { id: string; label: string }[];
} {
  const { results } = useLiveResults(slug);
  const { live } = useLive();
  const [read, setRead] = useState<Read>(() => empty(slug));

  useEffect(() => {
    const supabase = createBrowserSupabase();
    let schedule: PublishedSchedule | null = null;
    let data: PublicGamification | null = null;
    let readAt = -Infinity;
    return startPolledFeed<Read & { stale: boolean }>({
      initial: { ...empty(slug), stale: false },
      fetch: async () => {
        schedule ??= await readSchedule(supabase, slug).catch(() => null);
        if (Date.now() - readAt >= MIN_GAP_MS) {
          readAt = Date.now();
          // Échec : les dernières données lues restent.
          data = (await readGamification(supabase, slug)) ?? data;
        }
        return { data: null, error: null };
      },
      read: () => ({ slug, schedule, data, ready: true, stale: false }),
      onState: setRead,
      intervalMs: INTERVAL_MS,
      document,
    });
  }, [slug]);

  // Autre slug : rien de l'ancien tournoi.
  const current = read.slug === slug ? read : null;
  const schedule = current?.schedule ?? null;
  const data = current?.data ?? null;
  const ready = current?.ready ?? false;

  const state = useMemo(
    () =>
      ready && schedule && results
        ? computeGamification(
            gamificationInput({
              snapshot: schedule.snapshot,
              results,
              live,
              gamification: data,
              closed: data?.trophies != null,
            }),
          )
        : null,
    [ready, schedule, results, live, data],
  );
  const workshops = useMemo(
    () => schedule?.snapshot.workshops.map((w) => ({ id: w.id, label: w.label })) ?? [],
    [schedule],
  );

  return { state, data, workshops };
}
