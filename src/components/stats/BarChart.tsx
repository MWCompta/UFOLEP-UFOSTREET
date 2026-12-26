import { niceTicks, truncateLabel } from "@/lib/stats/chart-geometry";

const WIDTH = 360;
const ROW = 40;
const RIGHT = 8;
/** Place réservée à droite de la plus longue barre pour sa valeur. */
const VALUE = 48;
/** Longueur d'un libellé qui tient dans la largeur du dessin. */
const LABEL_CHARS = 45;

const format = (value: number) => value.toLocaleString("fr-FR");

/** Barres horizontales (libellé au-dessus de chaque barre, lisible sur téléphone). */
export function BarChart({ bars, title }: { bars: { label: string; value: number }[]; title: string }) {
  const ticks = niceTicks(Math.max(0, ...bars.map((b) => b.value)));
  const max = ticks[ticks.length - 1] || 1;
  const length = (value: number) => (Math.max(0, value) / max) * (WIDTH - RIGHT - VALUE);
  const height = bars.length * ROW;
  return (
    <figure className="relative max-w-md overflow-hidden">
      <svg role="img" aria-label={title} viewBox={`0 0 ${WIDTH} ${height + 18}`} className="w-full">
        <g stroke="var(--color-muted)" strokeOpacity={0.25}>
          {ticks.map((t) => (
            <line key={t} x1={length(t) + 0.5} x2={length(t) + 0.5} y2={height} />
          ))}
        </g>
        <g fontSize={11} fill="var(--color-muted)">
          {ticks.map((t, i) => (
            <text key={t} x={length(t)} y={height + 14} textAnchor={i === 0 ? "start" : "middle"}>
              {format(t)}
            </text>
          ))}
        </g>
        {bars.map((b, i) => (
          <g key={i} transform={`translate(0 ${i * ROW})`} fontSize={13} fill="var(--color-text)">
            <title>{`${b.label} : ${format(b.value)}`}</title>
            <text y={14}>{truncateLabel(b.label, LABEL_CHARS)}</text>
            <rect
              y={20}
              width={length(b.value)}
              height={14}
              fill={i % 2 === 0 ? "var(--color-secondary)" : "var(--color-primary)"}
              stroke="var(--color-primary)"
              strokeWidth={1.5}
            />
            <text x={length(b.value) + 6} y={34} fontFamily="var(--font-heading)" fontSize={18}>
              {format(b.value)}
            </text>
          </g>
        ))}
      </svg>
      <table className="sr-only">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th scope="col">Libellé</th>
            <th scope="col">Valeur</th>
          </tr>
        </thead>
        <tbody>
          {bars.map((b, i) => (
            <tr key={i}>
              <th scope="row">{b.label}</th>
              <td>{format(b.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
