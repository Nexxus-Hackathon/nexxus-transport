import assert from "node:assert/strict";
import { test } from "node:test";
import type { CountEvent, StoredCount, WeatherNow } from "@app/contract";
import { MemoryCountsStore, PgCountsStore, foldStates } from "./counts.store";
import type { CountsStore } from "./counts.store";

const T0 = Date.parse("2026-12-03T18:00:00.000Z");
const at = (seconds: number): string => new Date(T0 + seconds * 1000).toISOString();
const event = (id: string, seconds: number, boarded: number, alighted = 0): CountEvent => ({ id, at: at(seconds), boarded, alighted });
const weather: WeatherNow = { at: at(0), temperatureC: 24.3, feelsLikeC: null, precipitationMm: 1.2, precipitationWindowMinutes: 15 };

/** O mesmo roteiro vale para os dois lugares onde as contagens podem ficar. */
async function roteiro(store: CountsStore): Promise<void> {
  await store.reset();
  assert.deepEqual(await store.list({ limit: 10 }), []);
  assert.equal((await store.states()).size, 0);

  // lote com um id repetido dentro dele mesmo
  assert.deepEqual(await store.add("bus-1", [event("a", 0, 5), event("b", 10, 2, 1), event("a", 0, 5)], weather, new Date(T0 + 20_000)), { accepted: 2, duplicates: 1 });
  // reenvio do lote inteiro
  assert.deepEqual(await store.add("bus-1", [event("a", 0, 5), event("b", 10, 2, 1)], null, new Date(T0 + 30_000)), { accepted: 0, duplicates: 2 });
  // o mesmo id em outro ônibus é outro evento
  assert.deepEqual(await store.add("bus-2", [event("a", 5, 1)], null, new Date(T0 + 40_000)), { accepted: 1, duplicates: 0 });

  const all = await store.list({ limit: 10 });
  assert.deepEqual(all.map((c) => `${c.vehicleId}/${c.id}`), ["bus-1/b", "bus-2/a", "bus-1/a"]);
  assert.deepEqual(all[0], { vehicleId: "bus-1", id: "b", at: at(10), boarded: 2, alighted: 1, receivedAt: at(20), weather });
  assert.equal(all[1].weather, null);
  assert.deepEqual((await store.list({ vehicleId: "bus-1", limit: 1 })).map((c) => c.id), ["b"]);

  const states = await store.states();
  assert.deepEqual(states.get("bus-1"), { onboard: 6, lastAt: at(10), lastReceivedAt: at(20) });
  assert.deepEqual(states.get("bus-2"), { onboard: 1, lastAt: at(5), lastReceivedAt: at(40) });

  await store.reset();
  assert.deepEqual(await store.list({ limit: 10 }), []);
  // a soma guardada não sobrevive ao reset
  assert.equal((await store.states()).size, 0);
}

test("memória: gravar, recusar reenvio, listar, somar e zerar", () => roteiro(new MemoryCountsStore()));

test("memória: não entrega a própria cópia", async () => {
  const store = new MemoryCountsStore();
  await store.add("bus-1", [event("a", 0, 5)], weather, new Date(T0));
  const [first] = await store.list({ limit: 10 });
  first.boarded = 99;
  if (first.weather) first.weather.temperatureC = -1;
  const [again] = await store.list({ limit: 10 });
  assert.equal(again.boarded, 5);
  assert.equal(again.weather?.temperatureC, 24.3);
  assert.equal(weather.temperatureC, 24.3);
});

test("soma na ordem em que aconteceu, mesmo quando os lotes chegam fora de ordem", () => {
  const stored = (id: string, seconds: number, boarded: number, alighted: number, receivedSeconds: number): StoredCount => ({
    ...event(id, seconds, boarded, alighted),
    vehicleId: "bus-1",
    receivedAt: at(receivedSeconds),
    weather: null,
  });
  // aconteceu: desceram 3 (ninguém contado a bordo), subiram 4, desceram 1. O lote mais antigo chegou por último.
  const states = foldStates([stored("c", 30, 0, 1, 100), stored("b", 20, 4, 0, 100), stored("a", 10, 0, 3, 200)]);
  assert.deepEqual(states.get("bus-1"), { onboard: 3, lastAt: at(30), lastReceivedAt: at(200) });
});

// Roda só com um banco à mão: TEST_DATABASE_URL=postgresql://... npm test -w @app/api
test("postgres: gravar, recusar reenvio, listar, somar e zerar", { skip: !process.env.TEST_DATABASE_URL }, async () => {
  const store = new PgCountsStore(process.env.TEST_DATABASE_URL!);
  try {
    await store.init(3, 200);
    await roteiro(store);
  } finally {
    await store.close();
  }
});
