import type { DayDelay } from "@/domain/live/shift";
import { delayLabel } from "@/lib/live/display";

/** Bandeau du retard du jour (« Retard : +12 min » / « Avance : 5 min ») ; rien si nul. */
export function DelayBanner({ delays, dayIndex }: { delays: DayDelay[]; dayIndex: number }) {
  const label = delayLabel(delays, dayIndex);
  if (!label) return null;
  return (
    <p role="status" className="rounded border-2 border-primary px-3 py-1 text-sm font-semibold">
      {label}
    </p>
  );
}
