"use client";

import { useState } from "react";
import { buttonClass } from "@/components/ui/Button";
import { TIE_BREAKER_LABELS, TIE_BREAKERS } from "@/domain/tournament/settings";

type Criterion = (typeof TIE_BREAKERS)[number];

/** Liste réordonnable des critères de départage ; l'ordre part dans des champs cachés « tieBreakers ». */
export function TieBreakerOrder({ initial }: { initial: Criterion[] }) {
  const [order, setOrder] = useState<Criterion[]>(initial);
  const unused = TIE_BREAKERS.filter((c) => !order.includes(c));

  function move(i: number, delta: number) {
    const j = i + delta;
    if (j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j], next[i]];
    setOrder(next);
  }

  const btn = `${buttonClass("neutral")} px-3!`;
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 font-heading text-3xl leading-[0.95] sm:text-4xl">Ordre de départage</legend>
      <ol className="flex flex-col gap-2">
        {order.map((c, i) => (
          <li key={c} className="flex flex-wrap items-center gap-2 border-b-2 border-primary/15 pb-2 text-sm">
            <input type="hidden" name="tieBreakers" value={c} />
            <span className="w-8 font-heading text-3xl leading-none">{i + 1}.</span>
            <span className="min-w-0 flex-1 font-semibold">{TIE_BREAKER_LABELS[c]}</span>
            <button type="button" className={btn} disabled={i === 0} onClick={() => move(i, -1)}>
              <span aria-hidden="true">↑</span>
              <span className="sr-only">Monter {TIE_BREAKER_LABELS[c]}</span>
            </button>
            <button type="button" className={btn} disabled={i === order.length - 1} onClick={() => move(i, 1)}>
              <span aria-hidden="true">↓</span>
              <span className="sr-only">Descendre {TIE_BREAKER_LABELS[c]}</span>
            </button>
            <button
              type="button"
              className={btn}
              disabled={order.length === 1}
              onClick={() => setOrder(order.filter((x) => x !== c))}
            >
              Retirer<span className="sr-only"> {TIE_BREAKER_LABELS[c]}</span>
            </button>
          </li>
        ))}
      </ol>
      {unused.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-heading text-lg leading-none">Ajouter :</span>
          {unused.map((c) => (
            <button key={c} type="button" className={btn} onClick={() => setOrder([...order, c])}>
              {TIE_BREAKER_LABELS[c]}
            </button>
          ))}
        </div>
      )}
    </fieldset>
  );
}
