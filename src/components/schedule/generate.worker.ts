/**
 * Web Worker de génération : la rotation (recherche locale, quelques
 * secondes) tourne hors du fil principal pour ne pas figer l'écran, et
 * jamais côté serveur (limite de calcul de Cloudflare).
 */
import {
  generateSchedule,
  generateScheduleRest,
  type GenerateRequest,
  type GenerateRestRequest,
  type GenerateResult,
} from "@/lib/schedule/generate";

/** Génération complète (requête seule) ou recalcul de la suite du planning. */
export type WorkerMessage = GenerateRequest | { kind: "rest"; request: GenerateRestRequest };

export type WorkerResponse = { ok: true; result: GenerateResult } | { ok: false; code: string };

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<WorkerMessage>) => void) | null;
  postMessage: (message: WorkerResponse) => void;
};

scope.onmessage = (event) => {
  try {
    const message = event.data;
    const result =
      "kind" in message && message.kind === "rest"
        ? generateScheduleRest(message.request)
        : generateSchedule(message as GenerateRequest);
    scope.postMessage({ ok: true, result });
  } catch (error) {
    scope.postMessage({ ok: false, code: error instanceof Error ? error.message : "GENERATION_FAILED" });
  }
};
