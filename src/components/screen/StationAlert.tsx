"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const SOUND_KEY = "ufo-ecran-son";

function readSoundPref(): boolean {
  try {
    return window.localStorage.getItem(SOUND_KEY) === "1";
  } catch {
    return false;
  }
}

function writeSoundPref(on: boolean) {
  try {
    if (on) window.localStorage.setItem(SOUND_KEY, "1");
    else window.localStorage.removeItem(SOUND_KEY);
  } catch {
    // Stockage indisponible (navigation privée) : le choix vaut pour cette page seulement.
  }
}

/**
 * Son de l'alerte (bip WebAudio) : le navigateur n'autorise le son qu'après un clic,
 * d'où le bouton « Activer le son ». Le choix est gardé (localStorage) ; après un
 * rechargement, un clic reste nécessaire pour débloquer l'audio (`ready` faux).
 */
export function useStationSound() {
  const [wanted, setWanted] = useState(false);
  const [ready, setReady] = useState(false);
  const ctx = useRef<AudioContext | null>(null);

  useEffect(() => {
    // Préférence lue après le montage (le rendu serveur ne connaît pas le stockage).
    const id = setTimeout(() => setWanted(readSoundPref()), 0);
    return () => {
      clearTimeout(id);
      void ctx.current?.close();
      ctx.current = null;
    };
  }, []);

  const enable = useCallback(() => {
    try {
      ctx.current ??= new AudioContext();
      void ctx.current.resume().then(() => setReady(ctx.current?.state === "running"));
    } catch {
      // WebAudio absent : pas de son.
    }
    writeSoundPref(true);
    setWanted(true);
  }, []);

  const disable = useCallback(() => {
    writeSoundPref(false);
    setWanted(false);
  }, []);

  const beep = useCallback(() => {
    const audio = ctx.current;
    if (!wanted || !audio || audio.state !== "running") return;
    // Trois bips courts à 880 Hz.
    for (let i = 0; i < 3; i++) {
      const at = audio.currentTime + i * 0.35;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.5, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.25);
      osc.connect(gain).connect(audio.destination);
      osc.start(at);
      osc.stop(at + 0.3);
    }
  }, [wanted]);

  return { on: wanted && ready, wanted, enable, disable, beep };
}

/** Alerte plein écran « Changement de station » (fin de la phase de jeu, 10 s). */
export function StationAlert() {
  return (
    <div
      role="alert"
      className="fixed inset-0 z-20 flex flex-col items-center justify-center gap-6 bg-secondary p-16 text-center text-on-secondary"
    >
      <p className="font-heading text-[min(11rem,16.3vh,9.17vw)] leading-none tracking-wide uppercase">Changement de station</p>
      <p className="text-5xl font-semibold">Fin du jeu : rejoignez votre prochain atelier.</p>
    </div>
  );
}

/** Alerte plein écran « Fin de la période » (créneau de phase finale ; la table reste maîtresse de la suite). */
export function PeriodEndAlert() {
  return (
    <div
      role="alert"
      className="fixed inset-0 z-20 flex flex-col items-center justify-center gap-6 bg-secondary p-16 text-center text-on-secondary"
    >
      <p className="font-heading text-[min(11rem,16.3vh,9.17vw)] leading-none tracking-wide uppercase">Fin de la période</p>
      <p className="text-5xl font-semibold">Posez le jeu : la table de marque saisit le score.</p>
    </div>
  );
}
