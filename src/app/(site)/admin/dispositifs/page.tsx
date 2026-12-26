import Link from "next/link";
import { Flash } from "@/components/ui/Flash";
import { Cell, Table } from "@/components/ui/Table";
import { requireArchitect } from "@/lib/auth/session";
import { createServerSupabase } from "@/lib/supabase/server";
import { SectionTitle } from "@/components/ui/SectionTitle";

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
      <SectionTitle as="h1">Dispositifs</SectionTitle>
      <Flash erreur={erreur} ok={ok} />
      <div className="panel p-1">
        <Table headers={["Nom", "Identifiant", "État", ""]}>
        {(data ?? []).map((p) => (
          <tr key={p.id}>
            <Cell>{p.name}</Cell>
            <Cell>{p.slug}</Cell>
            <Cell>{p.is_active ? "Actif" : "Inactif"}</Cell>
            <Cell>
              <Link href={`/admin/dispositifs/${p.id}`} className="font-semibold underline">
                Modifier le thème
              </Link>
            </Cell>
          </tr>
        ))}
        </Table>
      </div>
    </>
  );
}
