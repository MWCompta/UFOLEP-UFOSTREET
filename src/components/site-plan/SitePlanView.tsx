export type PlanMarker = { workshopId: string; label: string; x: number; y: number };

/**
 * Plan du site : image responsive, repères numérotés positionnés en pourcentage, légende textuelle.
 * Utilisable depuis une page serveur (aucun hook). Le numéro d'un repère est `number` s'il est fourni
 * (ordre de l'atelier dans le tournoi), sinon sa position dans la liste.
 */
export function SitePlanView({
  imageUrl,
  markers,
  highlightId,
  highlightSuffix = "cet atelier",
}: {
  imageUrl: string;
  markers: (PlanMarker & { number?: number })[];
  highlightId?: string;
  /** Texte entre parenthèses ajouté au repère surligné dans la légende. */
  highlightSuffix?: string;
}) {
  const numbered = markers.map((m, i) => ({ ...m, n: m.number ?? i + 1 }));
  return (
    <figure className="flex flex-col gap-2">
      <div className="relative w-full overflow-hidden border-2 border-primary">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={imageUrl} alt="Plan du site du tournoi" className="block h-auto w-full" />
        {numbered.map((m) => {
          const on = m.workshopId === highlightId;
          return (
            <span
              key={m.workshopId}
              aria-hidden="true"
              data-marker={m.n}
              className={`absolute flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 font-bold ${
                on
                  ? "z-10 size-9 border-text bg-accent text-sm text-white ring-4 ring-primary"
                  : "size-6 border-on-primary bg-primary text-xs text-on-primary"
              }`}
              style={{ left: `${m.x * 100}%`, top: `${m.y * 100}%` }}
            >
              {m.n}
            </span>
          );
        })}
      </div>
      {numbered.length > 0 && (
        <figcaption>
          <ul className="flex flex-col gap-1 text-sm">
            {numbered.map((m) => (
              <li key={m.workshopId} className={m.workshopId === highlightId ? "font-semibold" : undefined}>
                <span className="font-heading text-lg leading-none">{m.n}</span> {m.label}
                {m.workshopId === highlightId ? ` (${highlightSuffix})` : ""}
              </li>
            ))}
          </ul>
        </figcaption>
      )}
    </figure>
  );
}
