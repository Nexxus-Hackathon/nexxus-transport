import assert from "node:assert/strict";
import { test } from "node:test";
import { NotFoundException } from "@nestjs/common";
import { MAX_EXTRA_WAIT_MINUTES, adviceFor, buildOccupancy, crowdLevel, exampleNetwork, simulatedEtaMinutes, simulatedOnboard, simulatedPosition } from "@app/contract";
import type { Arrival, OccupancyStatus } from "@app/contract";
import { networkFromEnv } from "./fleet";
import { MINUTE, batch, rig } from "./testing";

const [bus1, bus2] = exampleNetwork.vehicles;
const STOPS = exampleNetwork.stops.length;

/** Um ônibus a caminho, com tantas pessoas a bordo e a tantos minutos do ponto. */
const arriving = (onboard: number, etaMinutes: number, stale = false): Arrival => ({
  occupancy: buildOccupancy(bus1, onboard, "camera", "2026-12-03T18:00:00.000Z", stale),
  etaMinutes,
});

test("Dois próximos ônibus com lotação", async () => {
  const api = rig();
  await api.counts.add(batch("bus-1", "e1", api.iso(), 40));

  const board = await api.stops.board("terminal");
  assert.equal(board.stop.name, "Terminal");
  assert.equal(board.route.shortName, "L1");
  assert.deepEqual(board.arrivals.map((a) => [a.occupancy.vehicle.id, a.etaMinutes]), [["bus-1", 3], ["bus-2", 8]]);
  assert.equal(board.arrivals[0].occupancy.status, "STANDING_ROOM_ONLY");
  assert.equal(board.arrivals[0].occupancy.source, "camera");
  assert.equal(board.arrivals[1].occupancy.source, "simulator");
  assert.equal(board.weather?.temperatureC, 24.3);
  assert.equal(board.generatedAt, api.iso());

  // depois que o Ônibus 1 passa pelo ponto, o Ônibus 2 vira o primeiro da fila
  api.advance(4 * MINUTE);
  const later = await api.stops.board("terminal");
  assert.deepEqual(later.arrivals.map((a) => [a.occupancy.vehicle.id, a.etaMinutes]), [["bus-2", 4], ["bus-1", 23]]);
});

test("Dois próximos ônibus com lotação: a simulação anda em circuito pelos pontos", () => {
  assert.equal(simulatedPosition("bus-1", STOPS, 0), 5.25);
  assert.equal(simulatedPosition("bus-1", STOPS, 3 * MINUTE), 0);
  assert.equal(simulatedEtaMinutes("bus-1", 0, STOPS, 0), 3);
  assert.equal(simulatedEtaMinutes("bus-1", 2, STOPS, 0), 11);
  assert.equal(simulatedEtaMinutes("bus-2", 0, STOPS, 0), 8);
  // uma volta inteira leva 24 minutos e devolve o mesmo quadro
  assert.equal(simulatedEtaMinutes("bus-1", 0, STOPS, 24 * MINUTE), 3);
  // a bordo: a fração do perfil para o último ponto por onde passou
  assert.equal(simulatedOnboard(bus1, STOPS, 0), 21);
  assert.equal(simulatedOnboard(bus1, STOPS, 3 * MINUTE), 25);
  assert.equal(simulatedOnboard(bus2, STOPS, 0), 14);
  // ônibus fora do roteiro não quebra a simulação
  assert.equal(simulatedEtaMinutes("bus-x", 1, STOPS, 0), 4);
});

test("Sugestão de esperar o próximo", async () => {
  assert.deepEqual(adviceFor([arriving(40, 3), arriving(10, 8)]), { kind: "wait", extraMinutes: 5 });
  assert.deepEqual(adviceFor([arriving(70, 1), arriving(30, 1 + MAX_EXTRA_WAIT_MINUTES)]), { kind: "wait", extraMinutes: 10 });

  // pela API, com o ônibus da demo (4 lugares): quatro embarques e a sugestão vira esperar
  const api = rig({ network: networkFromEnv("bus-1:4:8", exampleNetwork) });
  await api.dev.reset({ freeze: true });
  assert.deepEqual((await api.stops.board("terminal")).advice, { kind: "board" });
  await api.counts.add(batch("bus-1", "e1", api.iso(), 4));
  assert.deepEqual((await api.stops.board("terminal")).advice, { kind: "wait", extraMinutes: 5 });
});

test("Sugestão de embarcar", () => {
  // o primeiro tem lugares
  assert.deepEqual(adviceFor([arriving(10, 3), arriving(5, 8)]), { kind: "board" });
  assert.deepEqual(adviceFor([arriving(30, 3), arriving(5, 8)]), { kind: "board" });
  // o segundo também está cheio
  assert.deepEqual(adviceFor([arriving(60, 3), arriving(40, 8)]), { kind: "board" });
  // o segundo demora demais
  assert.deepEqual(adviceFor([arriving(60, 3), arriving(5, 3 + MAX_EXTRA_WAIT_MINUTES + 1)]), { kind: "board" });
});

test("Sem sugestão quando falta dado", () => {
  assert.deepEqual(adviceFor([]), { kind: "none" });
  assert.deepEqual(adviceFor([arriving(60, 3)]), { kind: "none" });
  assert.deepEqual(adviceFor([arriving(60, 3, true), arriving(5, 8)]), { kind: "none" });
  assert.deepEqual(adviceFor([arriving(60, 3), arriving(5, 8, true)]), { kind: "none" });
});

test("Ponto que não existe responde 404", async () => {
  await assert.rejects(rig().stops.board("nao-existe"), NotFoundException);
});

test("Lotação não depende só de cor: os seis níveis do padrão viram quatro níveis de tela", () => {
  const levels: Record<OccupancyStatus, number> = {
    EMPTY: 0,
    MANY_SEATS_AVAILABLE: 0,
    FEW_SEATS_AVAILABLE: 1,
    STANDING_ROOM_ONLY: 2,
    CRUSHED_STANDING_ROOM_ONLY: 3,
    FULL: 3,
  };
  for (const [status, level] of Object.entries(levels)) assert.equal(crowdLevel(status as OccupancyStatus), level);
});
