"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { NOTICE } from "@/components/ui/Notice";

/**
 * « Recalculer les trophées » (spec module 8 § 8) : tournoi terminé, relance l'enregistrement s'il a
 * échoué après une correction.
 */
export function RecomputeTrophies({
  tournamentId,
  recomputeTrophies,
}: {
  tournamentId: string;
  recomputeTrophies: (tournamentId: string) => Promise<{ ok: true } | { ok: false; message: string }>;
}) {
  const [result, setResult] = useState<{ ok: true } | { ok: false; message: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const recompute = () =>
    startTransition(async () => {
      setResult(null);
      setResult(await recomputeTrophies(tournamentId));
    });

  return (
    <div className="flex min-w-0 flex-col items-start gap-2">
      <Button type="button" variant="neutral" disabled={pending} onClick={recompute}>
        Recalculer les trophées
      </Button>
      {result?.ok && (
        <p role="status" className={NOTICE.ok}>
          Trophées recalculés.
        </p>
      )}
      {result && !result.ok && (
        <p role="alert" className={`${NOTICE.inline} text-sm`}>
          {result.message}
        </p>
      )}
    </div>
  );
}
