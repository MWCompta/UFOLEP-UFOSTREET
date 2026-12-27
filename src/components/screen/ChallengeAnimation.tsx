"use client";

import { useEffect, useRef } from "react";
import { EMBLEMS, SHIELD } from "@/components/gamification/ChallengeShield";
import { COLLECTIVE_CHALLENGES, TEAM_CHALLENGES } from "@/domain/gamification/catalogue";
import type { AnimationGroup } from "@/domain/gamification/animations";
import type { CollectiveCode, TeamChallengeCode } from "@/domain/gamification/types";

/** Emblème des défis collectifs (les défis d'équipe ont le leur, `EMBLEMS`). */
const COLLECTIVE_EMBLEMS: Record<CollectiveCode, string> = {
  personne_banc: "1V",
  zero_forfait: "0F",
  dans_les_temps: "15'",
  tous_presents: "OK",
  suspense: "?!",
};

type Team = { teamId: string; number: number | null; name: string };

const teamLabel = (t: Team | undefined) => (t ? (t.number !== null ? `n° ${t.number} ${t.name}` : t.name) : "Équipe");

/** Nom du défi d'un groupe : celui du catalogue, avec l'atelier d'une Meilleure attaque. */
export function groupName(group: AnimationGroup, workshops: { id: string; label: string }[]): string {
  if (group.kind === "collective") return COLLECTIVE_CHALLENGES.find((c) => c.code === group.code)?.name ?? "";
  const name = TEAM_CHALLENGES.find((c) => c.code === group.code)?.name ?? "";
  const workshop = group.workshopId ? workshops.find((w) => w.id === group.workshopId)?.label : undefined;
  return workshop ? `${name} · ${workshop}` : name;
}

/** Qui a réussi : l'équipe, « 3 équipes », ou « Tout le tournoi » pour un défi collectif. */
function groupWho(group: AnimationGroup, teams: Map<string, Team>): string {
  if (group.kind === "collective") return "Tout le tournoi";
  if (group.teamIds.length === 1) return teamLabel(teams.get(group.teamIds[0]));
  return `${group.teamIds.length} équipes`;
}

/** Nombre de noms d'équipe listés sous un défi réussi par plusieurs équipes. */
const MAX_NAMES = 6;

/**
 * Animation plein écran « Défi réussi » (spec module 8 § 10), 9 s : grand écusson du premier groupe, nom
 * du défi, équipes concernées (« 3 équipes ont réussi Muraille » si plusieurs), puis les autres groupes
 * en défilement. Version fixe sous `prefers-reduced-motion` (globals.css). Un bip au début si le son
 * est activé (`beep` ne joue rien sinon). Aucune donnée de joueur·se.
 */
export function ChallengeAnimation({
  groups,
  workshops,
  teams,
  beep,
}: {
  groups: AnimationGroup[];
  workshops: { id: string; label: string }[];
  teams: Team[];
  beep?: () => void;
}) {
  const beeped = useRef<AnimationGroup[] | null>(null);
  useEffect(() => {
    if (!beep || beeped.current === groups) return;
    beeped.current = groups;
    beep();
  }, [groups, beep]);

  const [first, ...others] = groups;
  if (!first) return null;
  const byId = new Map(teams.map((t) => [t.teamId, t]));
  const name = groupName(first, workshops);
  const collective = first.kind === "collective";
  const emblem = collective ? COLLECTIVE_EMBLEMS[first.code as CollectiveCode] : EMBLEMS[first.code as TeamChallengeCode];
  const rule = collective ? COLLECTIVE_CHALLENGES.find((c) => c.code === first.code)?.rule : undefined;
  const several = first.teamIds.length > 1;
  const names = first.teamIds.slice(0, MAX_NAMES).map((id) => teamLabel(byId.get(id)));
  const more = first.teamIds.length - names.length;

  return (
    <section
      aria-label="Défi réussi"
      aria-live="polite"
      className="challenge-anim bg-wall pointer-events-none fixed inset-0 z-30 flex flex-col items-center justify-center gap-6 overflow-hidden p-12 text-center text-[#FFFFFF]"
    >
      <div className="relative flex items-center justify-center">
        <svg aria-hidden="true" viewBox="0 0 200 200" className="challenge-rays absolute h-[52vh] w-[52vh] opacity-30">
          {Array.from({ length: 12 }, (_, i) => (
            <path key={i} d="M100 100 L92 0 H108 Z" fill="#FFD400" transform={`rotate(${i * 30} 100 100)`} />
          ))}
        </svg>
        <svg aria-hidden="true" viewBox="0 0 100 100" className="challenge-pop relative h-[36vh] w-[36vh]">
          <path d={SHIELD} fill={collective ? "#FFD400" : "#111111"} stroke={collective ? "#111111" : "#FFD400"} strokeWidth="5" />
          <path d="M11 22 H89 V32 H11 Z" fill="#E4002B" />
          <text
            x="50"
            y="70"
            textAnchor="middle"
            fontFamily="Bebas Neue, Impact, sans-serif"
            fontSize={emblem.length > 2 ? 34 : 46}
            fill={collective ? "#111111" : first.code === "meilleure_attaque" ? "#FFD400" : "#FFFFFF"}
          >
            {emblem}
          </text>
        </svg>
      </div>

      <p className="challenge-rise font-heading text-6xl leading-none tracking-wide text-[#FFD400] uppercase">
        {collective ? "Défi du tournoi réussi !" : "Défi réussi !"}
      </p>
      <h2 className="challenge-rise font-heading text-[min(9rem,13vh,7.5vw)] leading-none break-words uppercase">
        {name}
      </h2>
      {collective ? (
        <p className="challenge-rise text-5xl font-semibold">{rule}</p>
      ) : several ? (
        <div className="challenge-rise flex flex-col items-center gap-3">
          <p className="font-heading text-7xl leading-none">
            {first.teamIds.length} équipes ont réussi {name}
          </p>
          <p className="max-w-[80vw] text-4xl font-semibold">
            {names.join(" · ")}
            {more > 0 && ` · +${more}`}
          </p>
        </div>
      ) : (
        <p className="challenge-rise font-heading text-8xl leading-none break-words">{names[0]}</p>
      )}

      {others.length > 0 && (
        <div className="absolute inset-x-0 bottom-0 overflow-hidden border-t-8 border-[#FFD400] bg-[#111111] py-4">
          <ul aria-label="Autres défis réussis" className="challenge-marquee flex w-max gap-12 px-12 text-4xl whitespace-nowrap">
            {others.map((g) => (
              <li key={`${g.kind}:${g.code}:${g.workshopId ?? ""}`}>
                <span className="font-heading tracking-wide text-[#FFD400]">{groupName(g, workshops)}</span>{" "}
                <span className="font-semibold">{groupWho(g, byId)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
