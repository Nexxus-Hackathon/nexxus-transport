import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { BadRequestException, NotFoundException } from "@nestjs/common";
import { exampleItems } from "@app/contract";
import { DevController, HealthController, ItemsController } from "./controllers";
import { MemoryItemsStore } from "./items.store";

afterEach(() => {
  delete process.env.DEV_ROUTES;
});

test("health diz onde os dados ficam", () => {
  assert.deepEqual(new HealthController(new MemoryItemsStore()).health(), { ok: true, data: "memory" });
});

test("cria item, lista do mais novo para o mais antigo e marca como feito", async () => {
  const items = new ItemsController(new MemoryItemsStore());
  const created = await items.create({ title: "  Novo  ", description: "x" });
  assert.equal(created.title, "Novo");
  assert.equal(created.status, "open");
  assert.equal((await items.list())[0].id, created.id);
  assert.equal((await items.update(created.id, { status: "done" })).status, "done");
});

test("pedido torto responde 400, e id que não existe responde 404", async () => {
  const items = new ItemsController(new MemoryItemsStore());
  assert.throws(() => items.create({}), BadRequestException);
  assert.throws(() => items.create("texto"), BadRequestException);
  assert.throws(() => items.create({ title: "x".repeat(121) }), BadRequestException);
  await assert.rejects(items.update(exampleItems[0].id, { status: "talvez" }), BadRequestException);
  await assert.rejects(items.update("nao-existe", { status: "done" }), NotFoundException);
});

test("rotas de demo: seed não duplica, reset volta ao exemplo, DEV_ROUTES=0 desliga", async () => {
  const store = new MemoryItemsStore([]);
  const dev = new DevController(store);
  assert.deepEqual(await dev.seed(), { added: exampleItems.length });
  assert.deepEqual(await dev.seed(), { added: 0 });
  await store.create({ title: "extra" });
  await dev.reset();
  assert.equal((await store.list()).length, exampleItems.length);

  process.env.DEV_ROUTES = "0";
  await assert.rejects(dev.seed(), NotFoundException);
  await assert.rejects(dev.reset(), NotFoundException);
});
