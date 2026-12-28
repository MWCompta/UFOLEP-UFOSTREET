import { useCallback, useState } from "react";

/**
 * Remplace `useTransition` pour appeler une action serveur : même forme `[pending, start]`, mais
 * l'action est lancée hors d'une transition React. Le routeur de Next place chaque action serveur
 * dans sa propre transition ; lancée depuis celle du composant, elle la garderait « en cours » tant
 * que la requête n'a pas abouti, même quand `callAction` a déjà rendu la main (délai dépassé) : le
 * bouton resterait sur « Enregistrement… ». Ici, `pending` revient à faux dès que `run` se termine.
 */
export function useActionTransition(): [boolean, (run: () => Promise<void>) => void] {
  const [count, setCount] = useState(0);
  const start = useCallback((run: () => Promise<void>) => {
    setCount((n) => n + 1);
    void run().finally(() => setCount((n) => n - 1));
  }, []);
  return [count > 0, start];
}
