import type { ReactNode } from "react";

/** Page vide : un titre, une phrase qui dit quoi faire, le bouton pour le faire. */
export function EmptyState({ title, text, action }: { title: ReactNode; text: ReactNode; action?: ReactNode }) {
  return (
    <div className="panel flex flex-col items-start gap-3 p-6">
      <h2 className="font-heading text-3xl leading-none font-normal">{title}</h2>
      <p className="text-sm">{text}</p>
      {action}
    </div>
  );
}
