import assert from "node:assert/strict";
import { test } from "node:test";
import { exampleItems } from "@app/contract";
import { MemoryItemsStore, PgItemsStore } from "./items.store";
import type { ItemsStore } from "./items.store";

/** O mesmo roteiro vale para os dois lugares onde os dados podem ficar. */
async function roteiro(store: ItemsStore): Promise<void> {
  await store.reset(exampleItems);
  assert.equal((await store.list()).length, exampleItems.length);
  assert.equal(await store.seed(exampleItems), 0);

  const item = await store.create({ title: "Novo", description: "d" });
  assert.equal(item.status, "open");
  assert.equal((await store.list())[0].id, item.id);

  assert.equal((await store.setStatus(item.id, "done"))?.status, "done");
  assert.equal(await store.setStatus("nao-existe", "done"), null);
  assert.equal(await store.setStatus("00000000-0000-4000-8000-00000000ffff", "done"), null);

  await store.reset([]);
  assert.deepEqual(await store.list(), []);
}

test("memória: começa com os dados de exemplo e não entrega a própria cópia", async () => {
  const store = new MemoryItemsStore();
  const [first] = await store.list();
  first.title = "alterado por fora";
  assert.notEqual((await store.list())[0].title, "alterado por fora");
  assert.notEqual(exampleItems[0].title, "alterado por fora");
});

test("memória: criar, listar, marcar, semear e zerar", () => roteiro(new MemoryItemsStore()));

// Roda só com um banco à mão: TEST_DATABASE_URL=postgresql://... npm test -w @app/api
test("postgres: criar, listar, marcar, semear e zerar", { skip: !process.env.TEST_DATABASE_URL }, async () => {
  const store = new PgItemsStore(process.env.TEST_DATABASE_URL!);
  try {
    await store.init(3, 200);
    await roteiro(store);
  } finally {
    await store.close();
  }
});
