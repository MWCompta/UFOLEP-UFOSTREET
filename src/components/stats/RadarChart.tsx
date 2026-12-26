import { radarPoints, wrapLabel } from "@/lib/stats/chart-geometry";
import type { RadarAxis } from "@/lib/stats/sport";

const WIDTH = 360;
const HEIGHT = 280;
const RADIUS = 90;

const percent = (value: number | null) => (value === null ? "—" : `${Math.round(value * 100)} %`);
const path = (values: (number | null)[]) =>
  radarPoints(values, RADIUS)
    .map((p) => `${p.x},${p.y}`)
    .join(" ");

/**
 * Radar par famille d'ateliers (part des points obtenus) ; `compare` superpose un second tracé
 * (pointillés), rapproché par famille. Axe sans valeur : point au centre, « — » dans la légende.
 */
export function RadarChart({
  axes,
  compare,
  title,
  label,
  compareLabel = "Comparaison",
}: {
  axes: RadarAxis[];
  compare?: RadarAxis[];
  title: string;
  /** Nom du tracé principal (équipe). */
  label: string;
  /** Nom du tracé superposé. */
  compareLabel?: string;
}) {
  const series = [
    {
      name: label,
      values: axes.map((a) => a.value),
      color: "var(--color-primary)",
      fill: "var(--color-secondary)",
      fillOpacity: 0.55,
      dash: "",
    },
  ];
  if (compare) {
    series.push({
      name: compareLabel,
      values: axes.map((a) => compare.find((c) => c.familyId === a.familyId)?.value ?? null),
      color: "var(--color-accent)",
      fill: "var(--color-accent)",
      fillOpacity: 0.12,
      dash: "6 4",
    });
  }
  const spokes = radarPoints(
    axes.map(() => 1),
    RADIUS,
  );
  return (
    <figure className="relative max-w-md overflow-hidden">
      <svg role="img" aria-label={title} viewBox={`${-WIDTH / 2} ${-HEIGHT / 2} ${WIDTH} ${HEIGHT}`} className="w-full">
        <g fill="none" stroke="var(--color-muted)" strokeOpacity={0.35}>
          {[0.25, 0.5, 0.75, 1].map((share) => (
            <circle key={share} r={RADIUS * share} />
          ))}
          {spokes.map((p, i) => (
            <line key={i} x2={p.x} y2={p.y} />
          ))}
        </g>
        {series.map((s, k) => (
          <g key={k} fill={s.color} stroke={s.color}>
            <polygon
              points={path(s.values)}
              fill={s.fill}
              fillOpacity={s.fillOpacity}
              strokeWidth={2}
              strokeDasharray={s.dash}
            />
            {radarPoints(s.values, RADIUS).map((p, i) =>
              s.values[i] === null ? null : (
                <circle key={i} cx={p.x} cy={p.y} r={4} stroke="var(--color-background)" />
              ),
            )}
          </g>
        ))}
        <g fontSize={12} fill="var(--color-text)">
          {spokes.map((p, i) => {
            const lines = wrapLabel(axes[i].label, 12);
            const x = p.x * 1.13;
            const anchor = Math.abs(p.x) < 1 ? "middle" : p.x > 0 ? "start" : "end";
            // Au-dessus du point en haut, au-dessous en bas, centré sur les côtés.
            const y = p.y * 1.13 + ((p.y / RADIUS - 1) * (lines.length - 1) * 14) / 2 + (p.y / RADIUS) * 4 + 4;
            return (
              <text key={i} x={x} y={y} textAnchor={anchor}>
                {lines.map((line, j) => (
                  <tspan key={j} x={x} dy={j === 0 ? 0 : 14}>
                    {line}
                  </tspan>
                ))}
              </text>
            );
          })}
        </g>
      </svg>
      <div aria-hidden="true" className="text-sm">
        {compare && (
          <p className="flex flex-wrap gap-4">
            {series.map((s, k) => (
              <span key={k} className="flex items-center gap-1.5">
                <svg width={24} height={4}>
                  <line x2={24} y1={2} y2={2} stroke={s.color} strokeWidth={3} strokeDasharray={s.dash} />
                </svg>
                {s.name}
              </span>
            ))}
          </p>
        )}
        <ul>
          {axes.map((a, i) => (
            <li key={i} className="flex items-baseline justify-between gap-2 border-b-2 border-primary/15 py-0.5">
              <span className="break-words">{a.label}</span>
              <span className="font-heading text-lg leading-none whitespace-nowrap tabular-nums">
                {series.map((s) => percent(s.values[i])).join(" / ")}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <table className="sr-only">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th scope="col">Famille</th>
            {series.map((s, k) => (
              <th key={k} scope="col">
                {s.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {axes.map((a, i) => (
            <tr key={i}>
              <th scope="row">{a.label}</th>
              {series.map((s, k) => (
                <td key={k}>{percent(s.values[i])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
