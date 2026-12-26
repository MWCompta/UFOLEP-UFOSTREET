"use client";

import type { ReactNode } from "react";
import { useLive } from "./LiveProvider";
import { NOTICE } from "@/components/espace/TournamentFlash";

/** Vrai si l'atelier est fermé d'après la dernière lecture du déroulé. */
export function useWorkshopClosed(workshopId: string | null | undefined): boolean {
  const { live } = useLive();
  return !!workshopId && !!live?.closedWorkshopIds.includes(workshopId);
}

/** Libellé d'atelier : barré et suivi de « fermé » quand l'atelier est fermé. */
export function ClosedWorkshop({ workshopId, children }: { workshopId: string | null; children: ReactNode }) {
  const closed = useWorkshopClosed(workshopId);
  if (!closed) return <>{children}</>;
  return (
    <>
      <s>{children}</s>{" "}
      <span className="rounded border border-primary px-1.5 text-xs font-semibold text-primary uppercase">fermé</span>
    </>
  );
}

/** En-tête de la page d'un atelier fermé (aucun motif : il reste interne). */
export function ClosedNotice({ workshopId }: { workshopId: string }) {
  if (!useWorkshopClosed(workshopId)) return null;
  return (
    <div role="status" className={NOTICE.info}>
      <p className="font-heading text-2xl">Atelier fermé</p>
      <p>Les rencontres de cet atelier ne sont pas jouées et ne comptent pas au classement.</p>
    </div>
  );
}
