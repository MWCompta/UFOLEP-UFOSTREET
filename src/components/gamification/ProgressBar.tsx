/** Part des rencontres comptées qui ont un résultat, en pourcentage entier (0 sans rencontre prévue). */
export function progressPercent(played: number, planned: number): number {
  return planned === 0 ? 0 : Math.round((played / planned) * 100);
}

/** Barre d'avancement du tournoi (spec module 8 § 6.2) : ce n'est pas un défi. */
export function ProgressBar({ played, planned }: { played: number; planned: number }) {
  const percent = progressPercent(played, planned);
  const text = `${percent} % des matchs joués`;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="font-heading text-lg leading-none tracking-wide">{text}</span>
      <div
        role="progressbar"
        aria-label="Avancement du tournoi"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={text}
        className="h-3 w-full border-2 border-[#111111] bg-[#FFFFFF]"
      >
        <div className="h-full bg-[#FFD400]" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}
