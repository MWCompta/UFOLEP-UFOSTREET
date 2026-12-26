const hhmm = (iso: string) => iso.slice(11, 16);

/** Prochain évènement du déroulé, à l'heure décalée du retard (heure prévue barrée si elle diffère). */
export function ScreenNext({
  next,
  dateLabel,
}: {
  next: { label: string; start: string; plannedStart: string } | null;
  /** Date du créneau s'il n'a pas lieu aujourd'hui. */
  dateLabel: string | null;
}) {
  const shown = next ? hhmm(next.start) : null;
  const planned = next ? hhmm(next.plannedStart) : null;
  return (
    <section
      aria-label="Prochain évènement"
      className="flex flex-1 flex-col items-center justify-center gap-8 text-center"
    >
      <h2 className="text-6xl">
        <span className="brush">Prochain</span> évènement
      </h2>
      {next ? (
        <>
          <p className="font-heading text-[min(10rem,14.8vh,8.33vw)] leading-none break-words">{next.label}</p>
          <p className="flex items-baseline gap-8 font-heading text-8xl tabular-nums">
            {dateLabel && <span className="text-6xl">{dateLabel}</span>}
            <span>{shown}</span>
            {planned !== shown && (
              <s className="text-5xl text-muted">
                <span className="sr-only">prévu à </span>
                {planned}
              </s>
            )}
          </p>
        </>
      ) : (
        <p className="font-heading text-8xl">Fin du programme</p>
      )}
    </section>
  );
}
