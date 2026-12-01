import Link from "next/link";
import { Flash } from "@/components/ui/Flash";
import { Cell, Table } from "@/components/ui/Table";
import { requireArchitect } from "@/lib/auth/session";
import { createServerSupabase } from "@/lib/supabase/server";

export default async function DispositifsPage({
  searchParams,
}: {
  searchParams: Promise<{ erreur?: string; ok?: string }>;
}) {
  await requireArchitect();
  const { erreur, ok } = await searchParams;
  const supabase = await createServerSupabase();
  const { data } = await supabase.from("programs").select("id, slug, name, is_active").order("name");
  return (
    <>
      <h1 className="font-heading text-3xl">Dispositifs</h1>
      <Flash erreur={erreur} ok={ok} />
      <Table headers={["Nom", "Identifiant", "État", ""]}>
        {(data ?? []).map((p) => (
          <tr key={p.id}>
            <Cell>{p.name}</Cell>
            <Cell>{p.slug}</Cell>
            <Cell>{p.is_active ? "Actif" : "Inactif"}</Cell>
            <Cell>
              <Link href={`/admin/dispositifs/${p.id}`} className="text-primary underline">
                Modifier le thème
              </Link>
            </Cell>
          </tr>
        ))}
      </Table>
    </>
  );
}
