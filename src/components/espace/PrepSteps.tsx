import Link from "next/link";
import type { PrepStep } from "@/lib/tournaments/preparation";

/**
 * Parcours de préparation : 5 étapes en rangée, chacune liée à son onglet. Faite : rond jaune ✓ ;
 * à faire : rond pointillé numéroté. L'état est dit aux lecteurs d'écran (« (fait) », « (à faire) »).
 */
export function PrepSteps({ tournamentId, steps }: { tournamentId: string; steps: PrepStep[] }) {
  return (
    <ol className="flex flex-wrap gap-x-5 gap-y-3" id={`preparation-${tournamentId}`}>
      {steps.map((s, i) => (
        <li key={s.key}>
          <Link
            href={s.href}
            className="group flex min-h-11 items-center gap-2 text-sm font-semibold focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <span
              aria-hidden="true"
              className={`flex size-8 shrink-0 items-center justify-center rounded-full border-2 font-heading text-lg leading-none ${
                s.done ? "border-primary bg-secondary text-on-secondary" : "border-dashed border-primary bg-background text-text"
              }`}
            >
              {s.done ? "✓" : i + 1}
            </span>
            <span className="group-hover:underline">
              {s.label} <span className="sr-only">{s.done ? "(fait)" : "(à faire)"}</span>
            </span>
          </Link>
        </li>
      ))}
    </ol>
  );
}
