import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createUser, db, expectDenied } from "./harness";

// Module 9 (migration 20270101002700_tutorial_views) : parcours du didacticiel vus, une ligne
// par compte et par parcours, chacun·e ne lit et n'écrit que les siennes.

let alice: string;
let bruno: string;

beforeAll(async () => {
  alice = await createUser();
  bruno = await createUser();
  await db.query("insert into tutorial_views (user_id, tour) values ($1, 'decouverte')", [bruno]);
});

const insert = "insert into tutorial_views (user_id, tour) values ($1, $2)";

describe("tutorial_views", () => {
  it("une personne enregistre et relit ses parcours, sans voir ceux des autres", async () => {
    const rows = await asUser(alice, async (q) => {
      await q(insert, [alice, "premier_tournoi"]);
      return q("select user_id, tour, seen_at is not null dated from tutorial_views");
    });
    expect(rows).toEqual([{ user_id: alice, tour: "premier_tournoi", dated: true }]);
  });

  it("personne n'écrit pour un autre compte", async () => {
    await expectDenied(asUser(alice, (q) => q(insert, [bruno, "administration"])));
  });

  it("ni modification ni suppression, même sur ses propres lignes", async () => {
    await expectDenied(asUser(bruno, (q) => q("update tutorial_views set seen_at = now()")));
    await expectDenied(asUser(bruno, (q) => q("delete from tutorial_views")));
  });

  it("visiteur anonyme : ni lecture ni écriture", async () => {
    await expectDenied(asUser(null, (q) => q("select tour from tutorial_views")));
    await expectDenied(asUser(null, (q) => q(insert, [bruno, "administration"])));
  });

  it("parcours inconnu refusé", async () => {
    await expect(asUser(alice, (q) => q(insert, [alice, "autre"]))).rejects.toMatchObject({ code: "23514" });
  });

  it("déjà vu : « on conflict do nothing » ne change rien", async () => {
    const rows = await asUser(bruno, async (q) => {
      const before = await q("select tour, seen_at from tutorial_views");
      await q(`${insert} on conflict do nothing`, [bruno, "decouverte"]);
      return { before, after: await q("select tour, seen_at from tutorial_views") };
    });
    expect(rows.after).toEqual(rows.before);
    expect(rows.after).toHaveLength(1);
  });

  it("les lignes disparaissent avec le compte", async () => {
    const carla = await createUser();
    await db.query(insert, [carla, "decouverte"]);
    await db.query("delete from auth.users where id = $1", [carla]);
    expect(await db.query("select 1 from tutorial_views where user_id = $1", [carla])).toEqual([]);
  });
});
