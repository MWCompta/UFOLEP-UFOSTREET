"use client";

import { useState } from "react";
import { cancelQualification, qualifyCategory } from "@/app/(tournoi)/staff/table/finals-actions";
import { CategoryBadge } from "@/components/categories/CategoryBadge";
import { qualificationRanking, type StandingRow } from "@/domain/ranking/standings";
import { FINALS_LABELS, type FinalsConfig } from "@/domain/tournament/finals";
import { callAction, NETWORK_ACTION_MESSAGE } from "@/lib/actions/call-action";
import { useActionTransition } from "@/lib/actions/use-action-transition";
import type { PublicFinals, PublicFinalsCategory } from "@/lib/finals/schemas";
import {
  bracketView,
  finalsState,
  qualificationOrder,
  qualificationUnits,
  unitTeamTags,
  type QualificationUnit,
} from "@/lib/finals/views";
import { categoryTags } from "@/lib/results/standings-tables";
import type { TiedGroup } from "@/lib/results/table";
import { FinalMatchEntry } from "./FinalMatchEntry";

export type FinalsPanelProps = {
  tournamentId: string;
  /** Phase finale lue (`public_finals`) ; null avant la première lecture ou sans tableau lisible. */
  finals: PublicFinals | null;
  /** Une lecture valide au moins : avant, l'état des catégories est inconnu. */
  loaded: boolean;
  /** Configuration `finals` du tournoi (format, règle d'égalité) ; null si illisible : pas de qualification. */
  config: FinalsConfig | null;
  /** Catégories du planning publié, dans l'ordre d'affichage (elles fixent le nom des groupes et les badges). */
  categories: { id: string; label: string; groupId: string }[];
  /** Filtre de la table (« all » ou une catégorie) : unités qui contiennent cette catégorie. */
  categoryFilter: string;
  /** Classement préliminaire par groupe de rencontre calculé dans le navigateur ; null tant qu'il n'est pas lu. */
  standings: Record<string, StandingRow[]> | null;
  /** Égalités non départagées à trancher par tirage au sort (`tiedGroups`). */
  ties: TiedGroup[];
  /** Groupes « réglés » (`settledGroups`). */
  settled: Set<string>;
  /** Rencontres préliminaires encore à saisir, par groupe (ateliers fermés exclus). */
  openMatches: Map<string, number>;
  teamLabel: (teamId: string) => string;
  workshops: { id: string; label: string }[];
  /** Tournoi terminé : consultation seulement. */
  readOnly: boolean;
  /** Relit la phase finale après une action. */
  refresh: () => void;
};

const button = "min-h-11 border-2 border-primary px-3 pt-1.5 pb-1 font-heading text-lg leading-none tracking-wide focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
const primary = `${button} bg-primary text-on-primary sticker-accent`;
const secondary = `${button} bg-background text-text`;

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;

/**
 * Désignation d'une unité dans les textes : la catégorie (« Mixte », accord au féminin), ou le groupe
 * (« le groupe Mixte + Féminine », accord au masculin).
 */
function unitWords(u: QualificationUnit) {
  return u.isGroup
    ? { name: `le groupe ${u.label}`, of: `du groupe ${u.label}`, title: `Groupe ${u.label}`, e: "" }
    : { name: u.label, of: `de ${u.label}`, title: u.label, e: "e" };
}

/**
 * Bloc « Phase finale » de la table de marque (spec § 5.1, 5.3–5.5, 5.7) : par unité de qualification, état (non
 * qualifiable avec ce qui manque, qualifiable, qualifiée, terminée), « Qualifier » avec l'ordre du
 * classement préliminaire calculé ici (équipes forfait exclues ; une égalité à tirer au sort qui touche
 * les qualifiés bloque), tableau et saisie des rencontres, « Annuler la qualification » tant que rien
 * n'a commencé. Le lancement des périodes se fait dans le bloc « Déroulé en direct ».
 */
export function FinalsPanel(props: FinalsPanelProps) {
  const { tournamentId, finals, loaded, config, standings, readOnly, teamLabel } = props;
  const [pending, startTransition] = useActionTransition();
  const [message, setMessage] = useState<{ alert: boolean; text: string } | null>(null);
  const supported = config !== null && config.format !== "none" && config.format !== "custom";
  // Configuration illisible : aucune qualification ; la saisie des catégories déjà qualifiées reste
  // possible avec l'aide « mort subite » (défaut de _final_tie_rule), la base appliquant sa règle.
  const tieBreak = config?.tieBreak ?? "sudden_death";

  const run = (action: () => Promise<{ ok: true } | { ok: false; message: string }>, done: string) =>
    startTransition(async () => {
      const r = await callAction(action, { message: NETWORK_ACTION_MESSAGE });
      setMessage(r.ok ? { alert: false, text: done } : { alert: true, text: r.message });
      if (r.ok) props.refresh();
    });

  const groups = finals?.groups ?? [];

  // Badges des catégories des groupes fusionnés.
  const tags = categoryTags(props.categories);

  const unitBlock = (c: QualificationUnit) => {
    const cat: PublicFinalsCategory | undefined = finals?.categories.find((x) => x.categoryId === c.id);
    const state = finalsState(cat);
    if (cat && state !== "none") return qualified(c, cat, state);
    if (!supported || !config || !loaded || !standings) return null;

    // Classement de l'unité : le groupe fusionné jusqu'à la fin, sinon le groupe filtré sur la catégorie ;
    // égalités, rencontres à saisir et « réglé » : celles du groupe de rencontre.
    const order = qualificationOrder(
      qualificationRanking(standings, groups, c.id),
      config,
      props.ties.filter((g) => g.groupId === c.groupId),
    );
    const open = props.openMatches.get(c.groupId) ?? 0;
    let blocker: string | null = null;
    if (!props.settled.has(c.groupId))
      blocker =
        open > 0
          ? `Non qualifiable : ${plural(open, "rencontre")} du classement préliminaire à saisir.`
          : `Non qualifiable : aucune rencontre ${c.isGroup ? "de ce groupe" : "de cette catégorie"} dans le planning publié.`;
    else if (order.ranked.length < 2)
      blocker = "Moins de 2 équipes classées (hors forfaits) : pas de phase finale, le classement préliminaire est final.";
    else if (order.tie)
      blocker = `Égalité à départager par tirage au sort (${order.tie.map(teamLabel).join(", ")}) : faites d'abord le tirage dans « Égalités et tirages au sort ».`;
    const words = unitWords(c);
    const teamCategory = new Map((standings[c.groupId] ?? []).map((r) => [r.teamId, r.categoryId]));

    return (
      <li key={c.id} className="flex flex-col gap-2 border-2 border-primary/40 p-3">
        <h3 className="font-heading text-xl">
          {words.title} · <span className="text-base text-muted">{blocker ? "non qualifiable" : "qualifiable"}</span>
        </h3>
        {blocker ? (
          <p className="text-sm">{blocker}</p>
        ) : (
          <>
            <p className="text-sm">
              Qualifiés dans l&apos;ordre du classement préliminaire ({FINALS_LABELS[config.format]}) :
            </p>
            <ol className="list-decimal pl-6 text-sm">
              {order.ranked.map((id) => {
                const tag = c.isGroup ? tags.get(teamCategory.get(id) ?? "") : undefined;
                return (
                  <li key={id} className="break-words">
                    {teamLabel(id)}
                    {tag && <CategoryBadge {...tag} />}
                  </li>
                );
              })}
            </ol>
          </>
        )}
        {!readOnly && (
          <button
            type="button"
            className={`${primary} self-start`}
            disabled={pending || blocker !== null}
            onClick={() => {
              if (
                !window.confirm(
                  `Qualifier ${words.name} (${plural(order.ranked.length, "équipe")}) ? Le classement préliminaire ${c.isGroup ? "du groupe" : "de la catégorie"} sera verrouillé jusqu'à l'annulation de la qualification.`,
                )
              )
                return;
              run(
                () => qualifyCategory(tournamentId, c.id, order.ranked, order.teamCount),
                `${words.title} qualifié${words.e} : tableau généré.`,
              );
            }}
          >
            Qualifier {words.name}
          </button>
        )}
      </li>
    );
  };

  const qualified = (c: QualificationUnit, cat: PublicFinalsCategory, state: "in_progress" | "done") => {
    const started = cat.matches.some((m) => m.done || m.periods.some((p) => p.launchedAt !== null || p.entered));
    const prelimRank = new Map(cat.seeds.map((s) => [s.teamId, s.prelimRank]));
    const { rounds } = bracketView(cat, finals!);
    const words = unitWords(c);
    // Tableau d'un groupe : la catégorie de chaque équipe suit son nom (« n° 3 Les Lynx (Féminine) »).
    const teamTags = unitTeamTags(cat, groups, tags);
    const unitTeamLabel = (id: string) => {
      const tag = teamTags?.get(id);
      return tag ? `${teamLabel(id)} (${tag.label})` : teamLabel(id);
    };
    return (
      <li key={c.id} className="flex flex-col gap-3 border-2 border-primary/40 p-3">
        <h3 className="font-heading text-xl">
          {words.title} ·{" "}
          <span className="text-base text-muted">
            {state === "done" ? `terminé${words.e}` : `qualifié${words.e}`}
          </span>
        </h3>
        {rounds.map((r) => (
          <section key={r.round} aria-label={r.label} className="flex flex-col gap-2">
            <h4 className="font-semibold">{r.label}</h4>
            <ul className="grid gap-2 md:grid-cols-2">
              {r.matches.map((card) => {
                const m = cat.matches.find((x) => x.id === card.id)!;
                return (
                  <FinalMatchEntry
                    key={card.id}
                    match={m}
                    card={card}
                    tieBreak={tieBreak}
                    prelimRank={prelimRank}
                    teamLabel={unitTeamLabel}
                    workshops={props.workshops}
                    readOnly={readOnly}
                    onChanged={props.refresh}
                  />
                );
              })}
            </ul>
          </section>
        ))}
        {!readOnly && !started && (
          <button
            type="button"
            className={`${secondary} self-start`}
            disabled={pending}
            onClick={() => {
              if (
                !window.confirm(
                  `Annuler la qualification ${words.of} ? Le tableau est supprimé et le classement préliminaire déverrouillé.`,
                )
              )
                return;
              run(() => cancelQualification(tournamentId, c.id), `Qualification ${words.of} annulée.`);
            }}
          >
            Annuler la qualification
          </button>
        )}
      </li>
    );
  };

  const blocks = qualificationUnits(props.categories, groups)
    .filter(
      (u) =>
        props.categoryFilter === "all" || u.categoryIds.includes(props.categoryFilter),
    )
    .map(unitBlock)
    .filter((b) => b !== null);

  return (
    <section aria-label="Phase finale" className="panel flex min-w-0 flex-col gap-3 p-4">
      <h2 className="font-heading text-3xl leading-none">Phase finale</h2>
      {message && (
        <p role={message.alert ? "alert" : "status"} className="border-2 border-primary p-2 text-sm">
          {message.text}
        </p>
      )}
      {config === null && (
        <p role="alert" className="text-sm">
          Configuration de la phase finale illisible — vérifiez l&apos;onglet Format.
        </p>
      )}
      {config?.format === "none" && (
        <p className="text-sm">Aucune phase finale prévue (classement seul) : le format se modifie dans l&apos;onglet Format.</p>
      )}
      {config?.format === "custom" && (
        <p className="text-sm">
          Format « Personnalisé » : la phase finale ne se conduit pas ici. Choisissez un autre format dans l&apos;onglet
          Format pour qualifier les catégories.
        </p>
      )}
      {supported && (!loaded || !standings) && <p className="text-sm text-muted">Lecture de la phase finale…</p>}
      {blocks.length > 0 && <ul className="flex flex-col gap-3">{blocks}</ul>}
    </section>
  );
}
