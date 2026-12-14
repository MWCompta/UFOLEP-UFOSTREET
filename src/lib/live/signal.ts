/**
 * Signal temps réel du tournoi : la base envoie un message Realtime *broadcast*
 * sans contenu (événement `changed`) sur le canal public `tournament:<id>` après
 * chaque écriture utile ; il ne sert qu'à déclencher une relecture.
 *
 * Un même client Supabase ne garde qu'un canal par sujet (`channel()` rend le
 * canal existant) : les abonnés d'une page (déroulé, résultats de la table) se
 * partagent donc un canal, compté par abonnés. Le canal est retiré peu après le
 * départ du dernier abonné (un démontage suivi d'un remontage immédiat, comme en
 * mode strict de React, réutilise le canal au lieu de le réabonner).
 */

/** Sous-ensemble du canal Realtime utilisé (satisfait par `RealtimeChannel`). */
export type SignalChannel = {
  on(type: "broadcast", filter: { event: string }, callback: () => void): SignalChannel;
  subscribe(callback?: (status: string) => void): SignalChannel;
};

/** Sous-ensemble du client Supabase utilisé. */
export type SignalClient = {
  channel(topic: string): SignalChannel;
  removeChannel(channel: SignalChannel): unknown;
};

/** Délai avant de retirer un canal sans abonné. */
export const RELEASE_DELAY_MS = 1_000;

type Entry = { channel: SignalChannel; listeners: Set<() => void>; release: ReturnType<typeof setTimeout> | null };

const hubs = new WeakMap<SignalClient, Map<string, Entry>>();

export const liveTopic = (tournamentId: string) => `tournament:${tournamentId}`;

/**
 * Appelle `onSignal` à chaque signal du tournoi, et à chaque reconnexion du canal
 * après une coupure (des signaux ont pu être perdus). Rend la fonction de désabonnement.
 */
export function subscribeLiveSignal(client: SignalClient, tournamentId: string, onSignal: () => void): () => void {
  const topics = hubs.get(client) ?? new Map<string, Entry>();
  hubs.set(client, topics);
  const topic = liveTopic(tournamentId);
  let entry = topics.get(topic);
  if (!entry) {
    const listeners = new Set<() => void>();
    const notify = () => {
      for (const fn of [...listeners]) fn();
    };
    let joined = false;
    const channel = client
      .channel(topic)
      .on("broadcast", { event: "changed" }, notify)
      .subscribe((status) => {
        if (status !== "SUBSCRIBED") return;
        if (joined) notify();
        joined = true;
      });
    entry = { channel, listeners, release: null };
    topics.set(topic, entry);
  }
  const current = entry;
  if (current.release !== null) {
    clearTimeout(current.release);
    current.release = null;
  }
  // Un abonnement = une entrée (la même fonction abonnée deux fois reste deux abonnements).
  const listener = () => onSignal();
  current.listeners.add(listener);

  let active = true;
  return () => {
    if (!active) return;
    active = false;
    current.listeners.delete(listener);
    if (current.listeners.size > 0) return;
    current.release = setTimeout(() => {
      current.release = null;
      if (current.listeners.size > 0) return;
      topics.delete(topic);
      void client.removeChannel(current.channel);
    }, RELEASE_DELAY_MS);
  };
}
