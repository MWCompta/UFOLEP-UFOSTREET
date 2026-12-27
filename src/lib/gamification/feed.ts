/**
 * Lecture périodique du planning publié et de `public_gamification` (hook `useGamification`), sans
 * React. Les deux sont lus ensemble, au démarrage puis au plus toutes les 60 s (début à début) tant
 * que l'onglet est visible ; un retour sur l'onglet relit si l'écart est atteint. Jamais deux lectures
 * à la fois : une lecture plus longue que l'intervalle est suivie de la suivante dès sa fin. `ready`
 * n'est publié qu'après une lecture terminée (réussie ou non) ; un échec garde les dernières données.
 * Données définitives (`isFinal` : tournoi terminé) et planning lus : plus aucune lecture, ni
 * périodique ni au retour sur l'onglet.
 */
import type { PolledDocument } from "@/lib/results/polled-feed";

/** `public_gamification` est lourde : jamais au rythme des résultats. */
export const GAMIFICATION_INTERVAL_MS = 60_000;

export type GamificationFeedState<S, D> = { schedule: S | null; data: D | null; ready: boolean };

/** Démarre le flux ; renvoie la fonction d'arrêt. Une lecture renvoie null (ou échoue) si inutilisable. */
export function startGamificationFeed<S, D>({
  readSchedule,
  readGamification,
  isFinal,
  onState,
  document: doc,
}: {
  readSchedule: () => Promise<S | null>;
  readGamification: () => Promise<D | null>;
  /** Les données ne changeront plus (tournoi terminé). */
  isFinal: (data: D) => boolean;
  onState: (state: GamificationFeedState<S, D>) => void;
  document: PolledDocument;
}): () => void {
  let state: GamificationFeedState<S, D> = { schedule: null, data: null, ready: false };
  let stopped = false;
  let reading = false;
  let startedAt = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const load = async () => {
    reading = true;
    startedAt = Date.now();
    const [schedule, data] = await Promise.all([
      readSchedule().catch(() => null),
      readGamification().catch(() => null),
    ]);
    reading = false;
    if (stopped) return;
    state = { schedule: schedule ?? state.schedule, data: data ?? state.data, ready: true };
    onState(state);
    // Planning manquant : relu à la lecture suivante, même pour un tournoi terminé.
    if (state.schedule !== null && state.data !== null && isFinal(state.data)) finish();
    else next();
  };

  /** Lit si l'écart est atteint, sinon attend le reste ; rien onglet caché ou lecture en cours. */
  const next = () => {
    clearTimeout(timer);
    if (stopped || reading || doc.hidden) return;
    const wait = startedAt + GAMIFICATION_INTERVAL_MS - Date.now();
    if (wait > 0) timer = setTimeout(next, wait);
    else void load();
  };

  const finish = () => {
    stopped = true;
    clearTimeout(timer);
    doc.removeEventListener("visibilitychange", next);
  };

  doc.addEventListener("visibilitychange", next);
  void load();

  return finish;
}
