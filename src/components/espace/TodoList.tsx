import Link from "next/link";
import type { TodoItem } from "@/lib/espace/dashboard";

const LOOK: Record<TodoItem["kind"], { badge: string; action: string }> = {
  pending_registrations: { badge: "bg-accent text-white", action: "Valider" },
  publish_schedule: { badge: "bg-secondary text-on-secondary", action: "Publier" },
  confirm_qualification: { badge: "bg-primary text-on-primary", action: "Confirmer" },
};

/** « 3 inscriptions en attente », « Planning à publier », « Qualification nationale à confirmer ». */
function describe(item: TodoItem): string {
  if (item.kind === "pending_registrations") {
    const n = item.count ?? 0;
    return `${n} ${n > 1 ? "inscriptions" : "inscription"} en attente`;
  }
  return item.kind === "publish_schedule" ? "Planning à publier" : "Qualification nationale à confirmer";
}

/** Bloc « À faire maintenant » : une ligne par tâche, lien direct vers l'onglet concerné. */
export function TodoList({ items }: { items: TodoItem[] }) {
  return (
    <section aria-labelledby="a-faire" className="panel flex flex-col gap-3 p-5">
      <h2 id="a-faire" className="self-start border-b-4 border-secondary font-heading text-3xl leading-none font-normal">
        À faire maintenant
      </h2>
      {items.length === 0 ? (
        <p className="text-sm">Rien d&apos;urgent : vos tournois sont à jour.</p>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {items.map((item) => {
            const id = `todo-${item.kind}-${item.tournamentId}`;
            const look = LOOK[item.kind];
            return (
              <li key={id} className="flex items-center gap-3 text-sm">
                <span
                  aria-hidden="true"
                  className={`min-w-7 shrink-0 px-2 pt-0.5 text-center font-heading text-lg leading-tight ${look.badge}`}
                >
                  {item.kind === "pending_registrations" ? item.count : item.kind === "publish_schedule" ? "!" : "✓"}
                </span>
                <span id={id} className="min-w-0 flex-1 break-words">
                  {describe(item)} — {item.tournamentName}
                </span>
                <Link
                  href={item.href}
                  aria-describedby={id}
                  className="flex min-h-11 shrink-0 items-center font-bold underline focus-visible:outline-4 focus-visible:outline-accent"
                >
                  {look.action}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
