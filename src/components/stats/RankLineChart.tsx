import { endLabel, lineSegments } from "@/lib/stats/chart-geometry";

const WIDTH = 360;
const LEFT = 28;
const RIGHT = 44;
const TOP = 12;
const BOTTOM = 34;
const ROW = 20;

// Couleurs du thème croisées avec des pointillés ; le numéro en fin de ligne identifie la série.
const COLORS = ["var(--color-primary)", "var(--color-accent)", "var(--color-muted)"];
const DASHES = ["", "7 4", "2 3"];
const styleOf = (i: number) => ({
  stroke: COLORS[i % COLORS.length],
  strokeDasharray: DASHES[(i + Math.floor(i / COLORS.length)) % DASHES.length],
});

/** Évolution du rang tour après tour (1er en haut) ; `ranks[i]` correspond à `rounds[i]`, null = pas de point. */
export function RankLineChart({
  series,
  rounds,
  title,
}: {
  series: { label: string; ranks: (number | null)[] }[];
  rounds: number[];
  title: string;
}) {
  const maxRank = Math.max(1, series.length, ...series.flatMap((s) => s.ranks.map((r) => r ?? 1)));
  const plot = Math.max(100, (maxRank - 1) * ROW);
  const height = TOP + plot + BOTTOM;
  const inner = WIDTH - LEFT - RIGHT;
  const x = (i: number) => LEFT + (rounds.length > 1 ? (i * inner) / (rounds.length - 1) : inner / 2);
  const y = (rank: number) => TOP + (maxRank > 1 ? ((rank - 1) * plot) / (maxRank - 1) : 0);
  const every = Math.ceil(rounds.length / 10);
  // Numéros de fin de ligne ; les ex æquo au même endroit partagent une étiquette « ×N ».
  const ends = new Map<string, { x: number; y: number; ids: number[] }>();
  series.forEach((s, i) => {
    const end = lineSegments(s.ranks.slice(0, rounds.length)).at(-1)?.at(-1);
    if (!end) return;
    const key = `${end.index}-${end.value}`;
    const label = ends.get(key) ?? { x: x(end.index), y: y(end.value), ids: [] };
    label.ids.push(i + 1);
    ends.set(key, label);
  });
  return (
    <figure className="relative max-w-md overflow-hidden">
      <svg role="img" aria-label={title} viewBox={`0 0 ${WIDTH} ${height}`} className="w-full">
        <g stroke="var(--color-muted)" strokeOpacity={0.25}>
          {Array.from({ length: maxRank }, (_, i) => (
            <line key={i} x1={LEFT} x2={WIDTH - RIGHT} y1={y(i + 1)} y2={y(i + 1)} />
          ))}
        </g>
        <g fontSize={11} fill="var(--color-muted)">
          {Array.from({ length: maxRank }, (_, i) => (
            <text key={i} x={LEFT - 10} y={y(i + 1) + 4} textAnchor="end">
              {i + 1}
            </text>
          ))}
          {rounds.map((round, i) =>
            i % every === 0 ? (
              <text key={round} x={x(i)} y={TOP + plot + 18} textAnchor="middle">
                {round}
              </text>
            ) : null,
          )}
          <text x={LEFT + inner / 2} y={height - 3} textAnchor="middle">
            Tour
          </text>
        </g>
        {series.map((s, i) => (
          <g key={i} fill="none" strokeWidth={2} strokeLinejoin="round">
            <title>{s.label}</title>
            {lineSegments(s.ranks.slice(0, rounds.length)).map((segment) => (
              <g key={segment[0].index}>
                <polyline points={segment.map((p) => `${x(p.index)},${y(p.value)}`).join(" ")} {...styleOf(i)} />
                {segment.map((p) => (
                  <circle key={p.index} cx={x(p.index)} cy={y(p.value)} r={3} fill={styleOf(i).stroke} />
                ))}
              </g>
            ))}
          </g>
        ))}
        <g fontSize={11} fill="var(--color-text)">
          {[...ends].map(([key, end]) => (
            <text key={key} x={end.x + 8} y={end.y + 4}>
              {endLabel(end.ids)}
            </text>
          ))}
        </g>
      </svg>
      <ol aria-hidden="true" className="text-sm">
        {series.map((s, i) => (
          <li key={i} className="flex items-center gap-2">
            <span className="w-5 text-right font-heading text-lg leading-none tabular-nums">{i + 1}</span>
            <svg width={24} height={4} className="shrink-0">
              <line x2={24} y1={2} y2={2} strokeWidth={3} {...styleOf(i)} />
            </svg>
            <span className="break-words">{s.label}</span>
          </li>
        ))}
      </ol>
      <table className="sr-only">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th scope="col">Équipe</th>
            {rounds.map((round) => (
              <th key={round} scope="col">
                Tour {round}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {series.map((s, i) => (
            <tr key={i}>
              <th scope="row">{s.label}</th>
              {rounds.map((round, j) => (
                <td key={round}>{s.ranks[j] ?? "—"}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
