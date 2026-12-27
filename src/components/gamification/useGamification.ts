"use client";

import { useEffect, useMemo, useState } from "react";
import { computeGamification } from "@/domain/gamification/compute";
import type { GamificationState } from "@/domain/gamification/types";
import { startGamificationFeed, type GamificationFeedState } from "@/lib/gamification/feed";
import { readGamification } from "@/lib/gamification/fetch";
import { gamificationInput, type LiveInput } from "@/lib/gamification/projection";
import type { PublicGamification } from "@/lib/gamification/schemas";
import type { PublicResults } from "@/lib/results/schemas";
import { publishedScheduleSchema, type PublishedSchedule } from "@/lib/schedule/published";
import { createBrowserSupabase } from "@/lib/supabase/browser";

type Read = GamificationFeedState<PublishedSchedule, PublicGamification> & { slug: string };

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
 * Défis et trophées d'un tournoi, calculés dans le navigateur. Résultats et déroulé sont ceux que
 * la page a déjà lus (le hook ne les relit pas) ; il relit ensemble le planning publié et
 * `public_gamification` toutes les 60 s (`startGamificationFeed`), jusqu'à la clôture.
 * `state` reste null tant que le planning, les résultats et la première lecture de la gamification
 * manquent. Le tournoi est clos quand la lecture publique renvoie ses trophées (elle ne le fait que
 * pour un tournoi terminé ou archivé) : la page n'a pas à le dire.
 */
export function useGamification(
  slug: string,
  { results, live }: { results: PublicResults | null; live: LiveInput | null },
): {
  state: GamificationState | null;
  data: PublicGamification | null;
  workshops: { id: string; label: string }[];
} {
  const [read, setRead] = useState<Read>(() => empty(slug));

  useEffect(() => {
    const supabase = createBrowserSupabase();
    return startGamificationFeed<PublishedSchedule, PublicGamification>({
      readSchedule: () => readSchedule(supabase, slug),
      readGamification: () => readGamification(supabase, slug),
      // Trophées publiés : tournoi terminé, plus rien à relire.
      isFinal: (data) => data.trophies != null,
      onState: (s) => setRead({ ...s, slug }),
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
