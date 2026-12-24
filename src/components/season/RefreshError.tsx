import { Button } from "@/components/ui/Button";

/**
 * Relecture en erreur après une décision : les dernières données restent affichées, avec l'erreur
 * et « Réessayer » (relit sans repasser par l'état de chargement).
 */
export function RefreshError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-2 rounded border border-primary p-3 text-sm">
      <p>{message}</p>
      <Button type="button" variant="secondary" onClick={onRetry}>
        Réessayer
      </Button>
    </div>
  );
}
