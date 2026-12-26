import { STATUS_LABELS, type TournamentStatus } from "@/domain/tournament/status";

const STYLES: Record<TournamentStatus, string> = {
  draft: "border-dashed border-primary bg-background text-text",
  registration_open: "border-primary bg-secondary text-on-secondary",
  registration_closed: "border-primary bg-primary text-secondary",
  in_progress: "border-accent bg-accent text-white",
  finished: "border-primary bg-primary text-on-primary",
  archived: "border-[color-mix(in_srgb,var(--color-muted)_30%,var(--color-background))] bg-[color-mix(in_srgb,var(--color-muted)_30%,var(--color-background))] text-text",
};

/** Étiquette de statut inclinée, comme le tag « UFOSTREET » : toujours le mot avec la couleur. */
export function StatusTag({ status, className = "" }: { status: TournamentStatus; className?: string }) {
  return (
    <span
      className={`tag-tilt inline-flex items-center gap-1.5 border-2 px-2.5 pt-1 pb-0.5 font-heading text-lg leading-none tracking-wide whitespace-nowrap ${STYLES[status]} ${className}`}
    >
      {status === "in_progress" && <span data-status-dot="" aria-hidden="true" className="size-2 shrink-0 rounded-full bg-white" />}
      {STATUS_LABELS[status]}
    </span>
  );
}
