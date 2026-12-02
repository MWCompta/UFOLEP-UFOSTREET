import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col items-center justify-center gap-6 p-8 text-center">
      <h1 className="font-heading text-3xl">Page introuvable</h1>
      <p className="text-muted">La page que vous cherchez n&apos;existe pas ou n&apos;est pas accessible.</p>
      <Link href="/" className="rounded bg-primary px-4 py-2 text-on-primary">
        Retour à l&apos;accueil
      </Link>
    </main>
  );
}
