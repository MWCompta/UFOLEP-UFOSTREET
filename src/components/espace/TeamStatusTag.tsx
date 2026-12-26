import { TEAM_STATUS_LABELS, type TeamStatus } from "@/domain/tournament/team-status";

const STYLES: Record<TeamStatus, string> = {
  pending: "border-dashed border-primary bg-background text-text",
  confirmed: "border-primary bg-secondary text-on-secondary",
  present: "border-primary bg-secondary text-on-secondary",
  waitlisted: "border-primary bg-primary text-secondary",
  rejected: "border-accent bg-background text-accent",
  forfeit: "border-[color-mix(in_srgb,var(--color-muted)_30%,var(--color-background))] bg-[color-mix(in_srgb,var(--color-muted)_30%,var(--color-background))] text-text",
};

/** Étiquette inclinée du statut d'une équipe (comme `StatusTag`) : toujours le mot avec la couleur. */
export function TeamStatusTag({ status, className = "" }: { status: TeamStatus; className?: string }) {
  return (
    <span
      className={`tag-tilt inline-flex shrink-0 items-center border-2 px-2 pt-1 pb-0.5 font-heading text-base leading-none tracking-wide whitespace-nowrap ${STYLES[status]} ${className}`}
    >
      {TEAM_STATUS_LABELS[status]}
    </span>
  );
}
