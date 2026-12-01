import Link from "next/link";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col items-center justify-center gap-6 p-8 text-center">
      <h1 className="text-3xl font-bold">Plateforme de tournois UFOLEP</h1>
      <nav className="flex flex-col gap-3 sm:flex-row">
        <Link href="/connexion" className="rounded bg-black px-4 py-2 text-white">
          Se connecter
        </Link>
        <Link href="/demande-acces" className="rounded border border-black px-4 py-2">
          Demander un accès organisateur
        </Link>
      </nav>
    </main>
  );
}
