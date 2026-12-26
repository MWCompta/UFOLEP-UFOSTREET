import { SectionTitle } from "@/components/ui/SectionTitle";
import { capacityNotice } from "@/domain/schedule/capacity";
import { roundsOf } from "@/domain/schedule/conflicts";
import { evaluateRotation } from "@/domain/schedule/quality";
import type { ScheduleDraft, TeamRef, WorkshopRef } from "@/domain/schedule/types";
import { NOTICE } from "@/components/ui/Notice";

/** Rapport de qualité de la rotation (calcul léger, refait à chaque modification). */
export function QualityPanel({
  draft,
  teams,
  workshops,
  truncated,
  optimal = false,
}: {
  draft: ScheduleDraft;
  teams: TeamRef[];
  workshops: WorkshopRef[];
  truncated: boolean;
  /** Rotation générée au minorant de son coût et non retouchée depuis. */
  optimal?: boolean;
}) {
  const rounds = roundsOf(draft);
  const rotation = draft.matches.filter((m) => m.phase === "rotation");
  if (rounds.length === 0) {
    return (
      <section aria-labelledby="qualite-titre" className="panel flex flex-col gap-3 p-5 text-sm">
        <SectionTitle id="qualite-titre">Rapport de qualité</SectionTitle>
        <p>Aucun tour de rotation : le planning ne contient que des temps forts.</p>
      </section>
    );
  }
  const report = evaluateRotation(rotation, { rounds, teams, workshops });
  const capacity = workshops.some((w) => w.inRotation)
    ? capacityNotice({ rounds, teams, workshops, oddTeamMode: draft.settings.oddTeamMode })
    : null;
  const rows: [string, string][] = [
    ["Adversaires rencontrés deux fois", String(report.repeatedPairs)],
    ["Passages par atelier (min – max)", `${report.visitsMin} – ${report.visitsMax}`],
    ["Ateliers non visités (équipe × atelier)", String(report.unvisited.length)],
    ["Tours au repos par équipe (min – max)", `${report.restsMin} – ${report.restsMax}`],
    ["Équipes au repos sur un même tour (au plus)", String(report.restsPerRound)],
  ];
  return (
    <section aria-labelledby="qualite-titre" className="panel flex flex-col gap-3 p-5 text-sm">
      <SectionTitle id="qualite-titre">Rapport de qualité</SectionTitle>
      {optimal && !truncated && (
        <p className="w-fit bg-secondary px-2 py-1 font-semibold text-on-secondary">
          Rotation optimale : aucune autre rotation ne fait mieux avec ces équipes et ces ateliers.
        </p>
      )}
      {truncated && (
        <p role="alert" className={NOTICE.inline}>
          Génération interrompue (temps limite), résultat partiel.
        </p>
      )}
      <table className="w-full max-w-xl">
        <caption className="sr-only">Indicateurs de la rotation</caption>
        <tbody>
          {rows.map(([label, value]) => (
            <tr key={label} className="border-b-2 border-primary/15">
              <th scope="row" className="py-1.5 pr-2 text-left font-normal">
                {label}
              </th>
              <td className="py-1.5 text-right font-heading text-2xl leading-none">{value}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {capacity && capacity.restingPerRound > 0 && (
        <p>
          Capacité : {capacity.restingPerRound} équipe{capacity.restingPerRound > 1 ? "s" : ""} au repos par tour (pas
          assez d&apos;ateliers pour toutes les équipes).
        </p>
      )}
      {capacity?.workshopsUnreachable && <p>Certains ateliers ne seront pas visités par toutes les équipes.</p>}
      {report.hardViolations.length > 0 && (
        <div role="alert" className="border-2 border-l-8 border-accent bg-background px-4 py-3">
          <p className="font-semibold">Règles non respectées :</p>
          <ul className="list-disc pl-5">
            {report.hardViolations.map((v, i) => (
              <li key={i}>{v}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
