"use client";

import { useId, useState } from "react";
import { setScreen } from "@/app/(tournoi)/staff/table/live-actions";
import { callAction, NETWORK_ACTION_MESSAGE } from "@/lib/actions/call-action";
import { useActionTransition } from "@/lib/actions/use-action-transition";
import type { PublicLive } from "@/lib/live/schemas";

const MAX = 280;

export type ScreenControlsProps = {
  tournamentId: string;
  slug: string;
  /** État actuel de l'écran géant (lu dans `public_live`). */
  screen: PublicLive["screen"];
  onDone: () => void;
};

/**
 * Pilotage de l'écran géant (spec § 5.4) : annonce plein écran (280 caractères au
 * plus) jusqu'à retrait, podium, reprise du défilement ; lien vers l'écran.
 */
export function ScreenControls({ tournamentId, slug, screen, onDone }: ScreenControlsProps) {
  const [text, setText] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useActionTransition();
  const countId = useId();
  const count = [...text.trim()].length;

  const send = (mode: "rotation" | "announcement" | "podium" | "finals") =>
    startTransition(async () => {
      const r = await callAction(
        () => setScreen({ tournamentId, mode, ...(mode === "announcement" && { announcement: text }) }),
        { message: NETWORK_ACTION_MESSAGE },
      );
      if (!r.ok) {
        setMessage(r.message);
        return;
      }
      setMessage(null);
      if (mode === "announcement") setText("");
      onDone();
    });

  const current =
    screen.mode === "announcement"
      ? `annonce « ${screen.announcement ?? ""} »`
      : screen.mode === "podium"
        ? "podium"
        : screen.mode === "finals"
          ? "phase finale"
          : "défilement automatique";
  const base = "min-h-11 border-2 border-primary px-3 pt-1.5 pb-1 font-heading text-lg leading-none tracking-wide focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
  const button = `${base} bg-background text-text`;

  return (
    <fieldset className="flex flex-col gap-2 border-2 border-primary/40 p-2">
      <legend className="px-1 text-sm font-semibold">Écran géant</legend>
      <p role="status" className="text-sm">
        Affiché : {current}
      </p>
      {message && (
        <p role="alert" className="border-2 border-primary p-2 text-sm">
          {message}
        </p>
      )}
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          send("announcement");
        }}
      >
        <label className="flex flex-col gap-1 text-sm">
          Annonce (plein écran jusqu&apos;à retrait)
          <textarea
            rows={2}
            maxLength={MAX * 2}
            className="border-2 border-primary/40 bg-paper p-2 text-base"
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-describedby={countId}
          />
        </label>
        <p id={countId} className={`text-xs ${count > MAX ? "font-semibold" : "text-muted"}`}>
          {count} / {MAX} caractères{count > MAX ? " : trop long" : ""}
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            className={`${base} bg-primary text-on-primary`}
            disabled={pending || count === 0 || count > MAX}
          >
            Afficher l&apos;annonce
          </button>
          <button
            type="button"
            className={button}
            disabled={pending || screen.mode === "podium"}
            onClick={() => send("podium")}
          >
            Podium
          </button>
          <button
            type="button"
            className={button}
            disabled={pending || screen.mode === "finals"}
            onClick={() => send("finals")}
          >
            Phase finale
          </button>
          <button
            type="button"
            className={button}
            disabled={pending || screen.mode === "rotation"}
            onClick={() => send("rotation")}
          >
            Reprendre le défilement
          </button>
        </div>
      </form>
      <a
        href={`/t/${slug}/ecran`}
        target="_blank"
        rel="noopener"
        className="inline-flex min-h-11 items-center self-start text-sm font-semibold underline"
      >
        Ouvrir l&apos;écran géant
      </a>
    </fieldset>
  );
}
