import { Button } from "@/components/ui/Button";

/**
 * Relecture en erreur après une décision : les dernières données restent affichées, avec l'erreur
 * et « Réessayer » (relit sans repasser par l'état de chargement).
 */
export function RefreshError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-2 border-2 border-l-8 border-accent bg-background p-4 text-sm font-semibold">
      <p>{message}</p>
      <Button type="button" variant="neutral" onClick={onRetry}>
        Réessayer
      </Button>
    </div>
  );
}
