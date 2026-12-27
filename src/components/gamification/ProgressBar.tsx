/** Part des rencontres comptées qui ont un résultat, en pourcentage entier (0 sans rencontre prévue). */
export function progressPercent(played: number, planned: number): number {
  return planned === 0 ? 0 : Math.round((played / planned) * 100);
}

/** Barre d'avancement du tournoi (spec module 8 § 6.2) : ce n'est pas un défi. */
export function ProgressBar({
  played,
  planned,
  large = false,
}: {
  played: number;
  planned: number;
  /** Écran géant : texte et barre lisibles de loin. */
  large?: boolean;
}) {
  const percent = progressPercent(played, planned);
  const text = `${percent} % des matchs joués`;
  return (
    <div className={`flex min-w-0 flex-col ${large ? "gap-2" : "gap-1"}`}>
      <span className={`font-heading leading-none tracking-wide ${large ? "text-4xl" : "text-lg"}`}>{text}</span>
      <div
        role="progressbar"
        aria-label="Avancement du tournoi"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={text}
        className={`w-full border-2 border-[#111111] bg-[#FFFFFF] ${large ? "h-6" : "h-3"}`}
      >
        <div className="h-full bg-[#FFD400]" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}
