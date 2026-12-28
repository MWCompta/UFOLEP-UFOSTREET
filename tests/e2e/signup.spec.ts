import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { serviceClient } from "./helpers";

// Adresse jamais confirmée : seul le dernier mot de passe demandé vaut après confirmation, et un
// lien de connexion n'en laisse aucun. Les e-mails partent après la réponse : on attend la base.
// Une adresse par test : la limite d'envoi compte par adresse.
let email: string;
test.beforeEach(({}, info) => {
  email = `inscription-${info.testId}-${Date.now()}@test.local`;
});

async function signUp(page: Page, password: string) {
  await page.goto("/demande-acces");
  await page.getByLabel("Prénom").fill("Léa");
  await page.getByLabel("Nom", { exact: true }).fill("Essai");
  await page.getByLabel("Adresse e-mail").fill(email);
  await page.getByLabel(/Mot de passe/).fill(password);
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  await expect(page.getByText("Vérifiez votre boîte mail")).toBeVisible();
}

async function accountId(): Promise<string | null> {
  const { data, error } = await serviceClient().from("profiles").select("id").eq("email", email).maybeSingle();
  if (error) throw error;
  return data?.id ?? null;
}

async function canSignIn(password: string): Promise<boolean> {
  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await client.auth.signInWithPassword({ email, password });
  return !error;
}

test.afterEach(async () => {
  const id = await accountId();
  if (id) await serviceClient().auth.admin.deleteUser(id);
});

test("création de compte répétée avant confirmation : le dernier mot de passe l'emporte", async ({ page }) => {
  await signUp(page, "premier-mot-de-passe");
  await expect.poll(accountId).not.toBeNull();
  const first = await accountId();

  await signUp(page, "second-mot-de-passe");
  await expect.poll(async () => (await accountId()) ?? first).not.toBe(first);

  const { error } = await serviceClient().auth.admin.updateUserById((await accountId())!, { email_confirm: true });
  expect(error).toBeNull();
  expect(await canSignIn("premier-mot-de-passe")).toBe(false);
  expect(await canSignIn("second-mot-de-passe")).toBe(true);
});

test("lien de connexion avant confirmation : le mot de passe d'origine ne vaut plus", async ({ page }) => {
  await signUp(page, "premier-mot-de-passe");
  await expect.poll(accountId).not.toBeNull();
  const id = (await accountId())!;
  const before = await serviceClient().auth.admin.getUserById(id);

  await page.goto("/connexion");
  const form = page.locator("form").filter({ hasText: "Sans mot de passe" });
  await form.getByLabel("Adresse e-mail").fill(email);
  await form.getByRole("button").click();
  await expect(page.getByText("Lien envoyé")).toBeVisible();
  // Le lien est généré après la réponse : le jeton de connexion marque la fin du traitement.
  await expect
    .poll(async () => (await serviceClient().auth.admin.getUserById(id)).data.user?.updated_at)
    .not.toBe(before.data.user?.updated_at);

  const { error } = await serviceClient().auth.admin.updateUserById(id, { email_confirm: true });
  expect(error).toBeNull();
  await expect.poll(() => canSignIn("premier-mot-de-passe")).toBe(false);
});
