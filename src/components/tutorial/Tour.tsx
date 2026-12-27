"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { buttonClass } from "@/components/ui/Button";
import type { TourStep } from "@/content/tutorial/tours";
import { placeBubble, type Placement, type Rect } from "@/lib/tutorial/place";
import type { TourId } from "@/lib/tutorial/types";

/** Largeur de la bulle hors écran étroit (px). */
const BUBBLE_WIDTH = 360;
/** Marge de la découpe autour de l'élément pointé (px). */
const CUTOUT_PAD = 6;

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Premier élément `data-tour="…"` réellement affiché (le menu d'administration existe en double, mobile et large). */
function findTarget(target: string | null): HTMLElement | null {
  if (!target) return null;
  const all = document.querySelectorAll<HTMLElement>(`[data-tour="${CSS.escape(target)}"]`);
  for (const el of all) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  return null;
}

const toRect = (r: DOMRect): Rect => ({ top: r.top, left: r.left, width: r.width, height: r.height });

/**
 * Bulle du didacticiel, une étape à la fois (spec module 9 § 6) : dialogue modal, l'élément pointé
 * détouré sur un fond assombri, « Précédent » / « Suivant » (« Terminer » à la dernière), « Passer »
 * toujours ; Échap vaut « Passer ». Cible absente : bulle centrée ; écran étroit : feuille en bas.
 * Aucune animation (rien à couper sous « réduire les animations »).
 */
export function Tour({
  tourId,
  steps,
  onClose,
}: {
  tourId: TourId;
  steps: TourStep[];
  onClose: (reason: "skip" | "done") => void;
}) {
  const [index, setIndex] = useState(0);
  const [placement, setPlacement] = useState<Placement>({ mode: "centered" });
  const [cutout, setCutout] = useState<Rect | null>(null);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const titleId = `tour-${tourId}-titre`;
  const bodyId = `tour-${tourId}-texte`;
  const step = steps[index];
  const last = index === steps.length - 1;

  // Élément actif d'avant l'ouverture, lu au premier rendu (avant que la bulle prenne le focus),
  // et rendu à la fermeture.
  const [previous] = useState(() =>
    typeof document !== "undefined" && document.activeElement instanceof HTMLElement ? document.activeElement : null,
  );
  useEffect(() => () => previous?.focus(), [previous]);

  const measure = useCallback(() => {
    const bubble = bubbleRef.current;
    if (!bubble || !step) return;
    const el = findTarget(step.target);
    const rect = el ? toRect(el.getBoundingClientRect()) : null;
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const next = placeBubble(rect, viewport, { width: bubble.offsetWidth, height: bubble.offsetHeight });
    setPlacement(next);
    setCutout(next.mode === "anchored" || next.mode === "sheet" ? rect : null);
  }, [step]);

  // À chaque étape : cible défilée au centre, bulle placée, focus dans la bulle.
  useLayoutEffect(() => {
    findTarget(step?.target ?? null)?.scrollIntoView({ block: "center" });
    measure();
    // Le bouton cliqué peut disparaître (« Précédent » à la 1re étape) : focus repris par la bulle.
    const bubble = bubbleRef.current;
    if (bubble && !bubble.contains(document.activeElement)) bubble.focus();
  }, [measure, step]);

  // Échap vaut « Passer », où que soit le focus.
  useEffect(() => {
    const onEscape = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      onClose("skip");
    };
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [onClose]);

  useEffect(() => {
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [measure]);

  if (!step) return null;

  // Clic hors de la bulle : sans effet, et le focus reste dans la bulle.
  const onBackdropMouseDown = (e: MouseEvent<HTMLDivElement>) => {
    if (!bubbleRef.current?.contains(e.target as Node)) e.preventDefault();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Tab") return;
    // Focus gardé dans la bulle.
    const items = [...(bubbleRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])];
    if (items.length === 0) return;
    const first = items[0];
    const end = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === bubbleRef.current)) {
      e.preventDefault();
      end.focus();
    } else if (!e.shiftKey && document.activeElement === end) {
      e.preventDefault();
      first.focus();
    }
  };

  const position =
    placement.mode === "anchored"
      ? { className: "fixed", style: { top: placement.top, left: placement.left, width: BUBBLE_WIDTH } }
      : placement.mode === "sheet"
        ? { className: "fixed inset-x-0 bottom-0 max-h-[70vh] overflow-y-auto", style: undefined }
        : {
            className: "fixed top-1/2 left-1/2 max-h-[85vh] -translate-x-1/2 -translate-y-1/2 overflow-y-auto",
            style: { width: `min(${BUBBLE_WIDTH}px, calc(100vw - 24px))` },
          };

  return (
    <div className="fixed inset-0 z-50" onMouseDown={onBackdropMouseDown}>
      {/* Fond : assombrit la page et bloque les clics ; la découpe laisse voir l'élément pointé. */}
      {cutout ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed border-4 border-secondary"
          style={{
            top: cutout.top - CUTOUT_PAD,
            left: cutout.left - CUTOUT_PAD,
            width: cutout.width + CUTOUT_PAD * 2,
            height: cutout.height + CUTOUT_PAD * 2,
            boxShadow: "0 0 0 9999px rgb(17 17 17 / 0.6)",
          }}
        />
      ) : (
        <div aria-hidden="true" className="fixed inset-0 bg-[rgb(17_17_17/0.6)]" />
      )}
      <div
        ref={bubbleRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className={`${position.className} panel flex flex-col gap-3 p-5 text-text focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-accent`}
        style={position.style}
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id={titleId} className="font-heading text-3xl leading-none font-normal">
            {step.title}
          </h2>
          <span className="shrink-0 bg-secondary px-2 pt-1 pb-0.5 font-heading text-lg leading-none text-on-secondary">
            {index + 1} / {steps.length}
          </span>
        </div>
        <p id={bodyId} className="text-sm">
          {step.body}
        </p>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onClose("skip")}
            className="min-h-11 px-1 text-sm font-semibold underline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Passer
          </button>
          <div className="flex flex-wrap gap-2">
            {index > 0 && (
              <button type="button" onClick={() => setIndex(index - 1)} className={buttonClass("neutral")}>
                Précédent
              </button>
            )}
            <button
              type="button"
              onClick={() => (last ? onClose("done") : setIndex(index + 1))}
              className={buttonClass("primary")}
            >
              {last ? "Terminer" : "Suivant"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
