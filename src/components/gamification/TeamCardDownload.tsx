"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { NOTICE } from "@/components/ui/Notice";
import type { GamificationState } from "@/domain/gamification/types";
import { BRAND } from "@/lib/brand/assets";
import type { PublicGamification } from "@/lib/gamification/schemas";
import { CARD_FONT, CARD_SIZE, cardAwards, drawTeamCard, type TeamCardData } from "@/lib/gamification/team-card";
import { fetchSportStats } from "@/lib/stats/fetch";
import { createBrowserSupabase } from "@/lib/supabase/browser";
import type { Workshop } from "./ChallengeCard";
import { badgeTiers } from "./TeamBadges";

/** Ce que la page sait déjà de l'équipe et du tournoi. */
export type TeamCardInfo = {
  name: string;
  number: number | null;
  category: string;
  tournament: string;
  structureLogoUrl: string | null;
};

/**
 * Image chargée par `fetch` puis adresse locale : le logo de structure (autre origine, stockage
 * Supabase) ne « teinte » pas le canvas, qui reste exportable.
 */
async function loadImage(url: string): Promise<HTMLImageElement> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} : ${res.status}`);
  const local = URL.createObjectURL(await res.blob());
  try {
    const img = new Image();
    img.src = local;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(local);
  }
}

async function downloadCard(data: TeamCardData): Promise<void> {
  const [ufolep, ufolep54, structure] = await Promise.all([
    loadImage(data.logos.ufolep),
    loadImage(data.logos.ufolep54),
    // Logo de structure illisible : carte sans lui, comme le bandeau du site.
    data.logos.structure ? loadImage(data.logos.structure).catch(() => null) : null,
    document.fonts.load(`64px ${CARD_FONT}`),
  ]);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = CARD_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas indisponible");
  drawTeamCard(ctx, data, { ufolep, ufolep54, structure });
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("image vide");
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = data.number === null ? "carte-equipe.png" : `carte-equipe-${data.number}.png`;
  a.click();
  // Libérée trop tôt, l'URL peut annuler le téléchargement (Safari, Firefox) : libération différée.
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/**
 * « Télécharger la carte de l'équipe » (spec module 8 § 9) : radar et rang lus au clic, défis, trophées
 * et badges repris de la lecture de la page ; image dessinée dans le navigateur.
 */
export function TeamCardDownload({
  slug,
  teamId,
  card,
  state,
  data,
  workshops,
  disabled,
}: {
  slug: string;
  teamId: string;
  card: TeamCardInfo;
  state: GamificationState | null;
  data: PublicGamification | null;
  workshops: Workshop[];
  disabled?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function generate() {
    setBusy(true);
    setFailed(false);
    try {
      const read = await fetchSportStats(createBrowserSupabase(), slug, { closed: data?.trophies != null });
      if (!read.ok) throw new Error(read.reason);
      const team = read.stats.teams.find((t) => t.teamId === teamId);
      const { structureLogoUrl, ...info } = card;
      await downloadCard({
        ...info,
        // Aucune rencontre jouée : le rang ne veut rien dire.
        rank: team && team.radar.some((a) => a.value !== null) ? team.rank : null,
        radar: team?.radar ?? [],
        ...cardAwards(teamId, state, data, workshops),
        badges: badgeTiers(data?.badges.find((b) => b.teamId === teamId)?.previous ?? []),
        logos: { ufolep: BRAND.ufolep.color, ufolep54: BRAND.ufolep54.color, structure: structureLogoUrl },
      });
    } catch (e) {
      console.error("carte d'équipe", e);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-col items-start gap-2">
      <Button type="button" variant="secondary" onClick={generate} disabled={disabled || busy}>
        Télécharger la carte de l&apos;équipe
      </Button>
      {failed && (
        <p role="alert" className={NOTICE.alert}>
          La carte n&apos;a pas pu être créée.
        </p>
      )}
    </div>
  );
}
