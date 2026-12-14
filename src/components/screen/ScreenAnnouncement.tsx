/** Annonce de la table, en très grand jusqu'à son retrait (280 caractères au plus). */
export function ScreenAnnouncement({ text }: { text: string }) {
  const size = text.length <= 60 ? "text-9xl" : text.length <= 140 ? "text-7xl" : "text-6xl";
  return (
    <section aria-label="Annonce" className="flex flex-1 items-center justify-center p-12">
      <p className={`${size} text-center font-heading leading-tight break-words whitespace-pre-line`}>{text}</p>
    </section>
  );
}
