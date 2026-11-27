import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { BadRequestException, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { LIMITS, exampleNetwork, occupancyStatus } from "@app/contract";
import { networkFromEnv } from "./fleet";
import { MINUTE, batch, openMeteoSample, rig } from "./testing";

afterEach(() => {
  delete process.env.DEV_ROUTES;
  delete process.env.COUNTER_TOKEN;
});

test("Contagem recebida atualiza a lotação", async () => {
  const api = rig();
  const answer = await api.counts.add({
    vehicleId: "bus-1",
    events: [
      { id: "e1", at: api.iso(), boarded: 5, alighted: 0 },
      { id: "e2", at: api.iso(1000), boarded: 2, alighted: 3 },
    ],
  });
  assert.deepEqual({ accepted: answer.accepted, duplicates: answer.duplicates }, { accepted: 2, duplicates: 0 });
  assert.equal(answer.occupancy.onboard, 4);

  const [bus1] = await api.vehicles.list();
  assert.equal(bus1.vehicle.id, "bus-1");
  assert.equal(bus1.onboard, 4);
  assert.equal(bus1.source, "camera");
  assert.equal(bus1.updatedAt, api.iso(1000));
  assert.equal(bus1.stale, false);
});

test("Reenvio não conta duas vezes", async () => {
  const api = rig();
  const body = batch("bus-1", "e1", api.iso(), 3, 1);
  await api.counts.add(body);
  const again = await api.counts.add(body);
  assert.deepEqual({ accepted: again.accepted, duplicates: again.duplicates }, { accepted: 0, duplicates: 1 });
  assert.equal(again.occupancy.onboard, 2);

  // o mesmo id em outro ônibus é outro evento
  const other = await api.counts.add(batch("bus-2", "e1", api.iso(), 1));
  assert.equal(other.accepted, 1);
});

test("Lotação nunca fica negativa", async () => {
  const api = rig();
  // quem já estava a bordo antes de o contador ligar desce primeiro
  await api.counts.add(batch("bus-1", "e1", api.iso(), 0, 3));
  assert.equal((await api.vehicles.list())[0].onboard, 0);

  // e os embarques seguintes não pagam essa "dívida"
  const later = await api.counts.add(batch("bus-1", "e2", api.iso(1000), 2));
  assert.equal(later.occupancy.onboard, 2);
});

test("Nível de lotação segue o GTFS-Realtime", () => {
  const level = (onboard: number) => occupancyStatus(onboard, 36, 70);
  assert.equal(level(0), "EMPTY");
  assert.equal(level(18), "MANY_SEATS_AVAILABLE");
  assert.equal(level(35), "FEW_SEATS_AVAILABLE");
  assert.equal(level(36), "STANDING_ROOM_ONLY");
  assert.equal(level(56), "CRUSHED_STANDING_ROOM_ONLY");
  assert.equal(level(70), "FULL");
  assert.equal(level(90), "FULL");

  // nas viradas
  assert.equal(level(3), "EMPTY");
  assert.equal(level(4), "MANY_SEATS_AVAILABLE");
  assert.equal(level(19), "FEW_SEATS_AVAILABLE");
  assert.equal(level(55), "STANDING_ROOM_ONLY");
  assert.equal(level(69), "CRUSHED_STANDING_ROOM_ONLY");

  // ônibus da demo, com 4 lugares e capacidade 8
  assert.equal(occupancyStatus(3, 4, 8), "FEW_SEATS_AVAILABLE");
  assert.equal(occupancyStatus(4, 4, 8), "STANDING_ROOM_ONLY");
  assert.equal(occupancyStatus(7, 4, 8), "CRUSHED_STANDING_ROOM_ONLY");
  assert.equal(occupancyStatus(8, 4, 8), "FULL");
});

test("Sem dado recente, a tela avisa", async () => {
  const api = rig();
  await api.counts.add(batch("bus-1", "e1", api.iso(), 4));
  api.advance(10 * MINUTE);
  assert.equal((await api.vehicles.list())[0].stale, false);
  api.advance(1000);
  const [bus1] = await api.vehicles.list();
  assert.equal(bus1.stale, true);
  assert.equal(bus1.onboard, 4);

  // uma contagem sem ninguém (o sinal de vida do contador) basta para o dado voltar a valer
  await api.counts.add(batch("bus-1", "e2", api.iso(), 0));
  assert.equal((await api.vehicles.list())[0].stale, false);
});

test("Sem dado recente, a tela avisa: vale a hora em que a API recebeu, não o relógio do contador", async () => {
  const api = rig();
  // lote antigo, enviado agora porque a internet voltou: o contador está vivo
  await api.counts.add(batch("bus-1", "e1", api.iso(-45 * MINUTE), 4));
  const [bus1] = await api.vehicles.list();
  assert.equal(bus1.stale, false);
  assert.equal(bus1.updatedAt, api.iso(-45 * MINUTE));
});

test("Ônibus sem contador aparece como simulado", async () => {
  const api = rig();
  await api.counts.add(batch("bus-1", "e1", api.iso(), 4));
  const [, bus2] = await api.vehicles.list();
  assert.equal(bus2.vehicle.id, "bus-2");
  assert.equal(bus2.source, "simulator");
  assert.equal(bus2.updatedAt, null);
  assert.equal(bus2.stale, false);
  // no começo do roteiro o Ônibus 2 passou pelo quinto ponto: 20% de 70 lugares
  assert.equal(bus2.onboard, 14);
});

test("Pedido torto responde 400", async () => {
  const api = rig();
  const at = api.iso();
  const bad: unknown[] = [
    "texto",
    {},
    { events: [{ id: "e", at, boarded: 1, alighted: 0 }] },
    { vehicleId: "bus-1" },
    { vehicleId: "bus-1", events: [] },
    { vehicleId: "bus-1", events: [{ at, boarded: 1, alighted: 0 }] },
    { vehicleId: "bus-1", events: [{ id: "e", at: "ontem", boarded: 1, alighted: 0 }] },
    { vehicleId: "bus-1", events: [{ id: "e", at, boarded: -1, alighted: 0 }] },
    { vehicleId: "bus-1", events: [{ id: "e", at, boarded: 1.5, alighted: 0 }] },
    { vehicleId: "bus-1", events: [{ id: "e", at, boarded: 1, alighted: LIMITS.peoplePerEvent + 1 }] },
    { vehicleId: "bus-1", events: Array.from({ length: LIMITS.eventsPerBatch + 1 }, (_, i) => ({ id: `e${i}`, at, boarded: 1, alighted: 0 })) },
  ];
  for (const body of bad) await assert.rejects(api.counts.add(body), BadRequestException, JSON.stringify(body).slice(0, 80));
  assert.deepEqual(await api.store.list({ limit: 10 }), []);

  assert.throws(() => api.counts.list(undefined, "0"), BadRequestException);
  assert.throws(() => api.counts.list(undefined, "muitos"), BadRequestException);
  await assert.rejects(api.dev.reset({ freeze: "sim" }), BadRequestException);
});

test("Ônibus não cadastrado responde 404", async () => {
  const api = rig();
  await assert.rejects(api.counts.add(batch("bus-99", "e1", api.iso(), 1)), NotFoundException);
  assert.deepEqual(await api.store.list({ limit: 10 }), []);
});

test("Só o contador envia contagens", async () => {
  const api = rig();
  process.env.COUNTER_TOKEN = "segredo-do-contador";
  const body = batch("bus-1", "e1", api.iso(), 2);
  await assert.rejects(api.counts.add(body), UnauthorizedException);
  await assert.rejects(api.counts.add(body, "Bearer outra-coisa-qualquer"), UnauthorizedException);
  await assert.rejects(api.counts.add(body, "segredo-do-contador"), UnauthorizedException);
  assert.deepEqual(await api.store.list({ limit: 10 }), []);

  assert.equal((await api.counts.add(body, "Bearer segredo-do-contador")).accepted, 1);

  // ler continua aberto: é o que as telas e o feed usam
  assert.equal((await api.vehicles.list())[0].onboard, 2);

  // sem a variável (ou com ela vazia), a rota aceita qualquer um
  process.env.COUNTER_TOKEN = "  ";
  assert.equal((await api.counts.add(batch("bus-1", "e2", api.iso(), 1))).accepted, 1);
});

test("Cada contagem guarda o clima do momento", async () => {
  const api = rig();
  await api.counts.add(batch("bus-1", "e1", api.iso(), 2));
  const [stored] = await api.counts.list("bus-1");
  assert.equal(stored.vehicleId, "bus-1");
  assert.equal(stored.receivedAt, api.iso());
  assert.deepEqual(stored.weather, {
    at: new Date(openMeteoSample.current.time * 1000).toISOString(),
    temperatureC: 24.3,
    feelsLikeC: 26.1,
    precipitationMm: 0.4,
    precipitationWindowMinutes: 15,
  });

  // lista da mais nova para a mais antiga, com filtro por ônibus e limite
  await api.counts.add(batch("bus-1", "e2", api.iso(1000), 1));
  await api.counts.add(batch("bus-2", "e3", api.iso(2000), 1));
  assert.deepEqual((await api.counts.list()).map((c) => c.id), ["e3", "e2", "e1"]);
  assert.deepEqual((await api.counts.list("bus-1")).map((c) => c.id), ["e2", "e1"]);
  assert.deepEqual((await api.counts.list(undefined, "1")).map((c) => c.id), ["e3"]);
});

test("Cada contagem guarda o clima do momento: sem clima, a contagem é gravada do mesmo jeito", async () => {
  const api = rig({
    fetchJson: async () => {
      throw new Error("rede fora do ar");
    },
  });
  const answer = await api.counts.add(batch("bus-1", "e1", api.iso(), 2));
  assert.equal(answer.accepted, 1);
  assert.equal((await api.counts.list())[0].weather, null);
});

test("Capacidade configurável para a demo", async () => {
  const warnings: string[] = [];
  const network = networkFromEnv("bus-1:4:8", exampleNetwork, (m) => warnings.push(m));
  assert.deepEqual(network.vehicles[0], { id: "bus-1", label: "Ônibus 1", routeId: "L1", seats: 4, capacity: 8 });
  assert.deepEqual(network.vehicles[1], exampleNetwork.vehicles[1]);
  assert.equal(warnings.length, 0);

  // o que não dá para entender é ignorado com aviso, e o resto vale
  const partial = networkFromEnv("bus-9:4:8, bus-1:8:4, bus-2:x:8, bus-2:10:20", exampleNetwork, (m) => warnings.push(m));
  assert.equal(warnings.length, 3);
  assert.deepEqual(partial.vehicles[0], exampleNetwork.vehicles[0]);
  assert.equal(partial.vehicles[1].capacity, 20);
  assert.deepEqual(networkFromEnv(undefined, exampleNetwork), exampleNetwork);

  // com 4 lugares, quatro embarques já deixam o ônibus só com lugar em pé
  const api = rig({ network });
  const answer = await api.counts.add(batch("bus-1", "e1", api.iso(), 4));
  assert.equal(answer.occupancy.status, "STANDING_ROOM_ONLY");
  assert.equal(answer.occupancy.percent, 50);
});

test("Estado inicial da demo a um comando", async () => {
  const api = rig();
  await api.counts.add(batch("bus-1", "e1", api.iso(), 9));
  api.advance(7 * MINUTE);

  assert.deepEqual(await api.dev.reset(), { counts: 0, clock: "running" });
  assert.deepEqual(await api.store.list({ limit: 10 }), []);
  const [bus1] = await api.vehicles.list();
  assert.equal(bus1.source, "simulator");
  assert.equal((await api.stops.board("terminal")).arrivals[0].etaMinutes, 3);

  // relógio parado: os minutos na tela não mudam enquanto o vídeo é gravado
  assert.deepEqual(await api.dev.reset({ freeze: true }), { counts: 0, clock: "frozen" });
  api.advance(2 * MINUTE);
  assert.equal((await api.stops.board("terminal")).arrivals[0].etaMinutes, 3);

  // e volta a andar no reset seguinte
  await api.dev.reset({});
  api.advance(2 * MINUTE);
  assert.equal((await api.stops.board("terminal")).arrivals[0].etaMinutes, 1);

  process.env.DEV_ROUTES = "0";
  await assert.rejects(api.dev.reset(), NotFoundException);
});

test("Com senha do contador definida, só quem tem a senha zera a demo", async () => {
  const api = rig();
  await api.counts.add(batch("bus-1", "e1", api.iso(), 9));
  process.env.COUNTER_TOKEN = "segredo-do-contador";
  await assert.rejects(api.dev.reset(undefined), UnauthorizedException);
  await assert.rejects(api.dev.reset(undefined, "Bearer outra-coisa-qualquer"), UnauthorizedException);
  assert.equal((await api.store.list({ limit: 10 })).length, 1);
  assert.deepEqual(await api.dev.reset(undefined, "Bearer segredo-do-contador"), { counts: 0, clock: "running" });
});
