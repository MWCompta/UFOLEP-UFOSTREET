/**
 * Web Worker de génération : la rotation (recherche locale, quelques
 * secondes) tourne hors du fil principal pour ne pas figer l'écran, et
 * jamais côté serveur (limite de calcul de Cloudflare).
 */
import { generateSchedule, type GenerateRequest, type GenerateResult } from "@/lib/schedule/generate";

export type WorkerResponse = { ok: true; result: GenerateResult } | { ok: false; code: string };

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<GenerateRequest>) => void) | null;
  postMessage: (message: WorkerResponse) => void;
};

scope.onmessage = (event) => {
  try {
    scope.postMessage({ ok: true, result: generateSchedule(event.data) });
  } catch (error) {
    scope.postMessage({ ok: false, code: error instanceof Error ? error.message : "GENERATION_FAILED" });
  }
};
