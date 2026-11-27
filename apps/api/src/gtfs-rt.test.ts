import assert from "node:assert/strict";
import { test } from "node:test";
import { StreamableFile } from "@nestjs/common";
import GtfsRealtimeBindings from "gtfs-realtime-bindings";
import type { FeedJson } from "./gtfs-rt";
import { MINUTE, START_MS, batch, rig } from "./testing";

const { FeedMessage, FeedHeader, VehiclePosition } = GtfsRealtimeBindings.transit_realtime;

/** O binário que a rota devolve, como a biblioteca oficial do GTFS-Realtime o lê. */
async function decoded(api: ReturnType<typeof rig>) {
  const file = await api.gtfs.vehiclePositions();
  assert.ok(file instanceof StreamableFile);
  assert.equal(file.getHeaders().type, "application/x-protobuf");
  const chunks: Buffer[] = [];
  for await (const chunk of file.getStream()) chunks.push(Buffer.from(chunk as Uint8Array));
  return FeedMessage.decode(Buffer.concat(chunks));
}

test("Feed decodificável com a lotação", async () => {
  const api = rig();
  await api.counts.add(batch("bus-1", "e1", api.iso(-MINUTE), 40));

  const feed = await decoded(api);
  assert.equal(feed.header.gtfsRealtimeVersion, "2.0");
  assert.equal(feed.header.incrementality, FeedHeader.Incrementality.FULL_DATASET);
  assert.equal(Number(feed.header.timestamp), START_MS / 1000);
  assert.deepEqual(feed.entity.map((e) => e.id), ["bus-1", "bus-2"]);

  const [bus1, bus2] = feed.entity.map((e) => e.vehicle);
  assert.equal(bus1?.vehicle?.id, "bus-1");
  assert.equal(bus1?.vehicle?.label, "Ônibus 1");
  assert.equal(bus1?.trip?.routeId, "L1");
  assert.equal(bus1?.occupancyStatus, VehiclePosition.OccupancyStatus.STANDING_ROOM_ONLY);
  assert.equal(bus1?.occupancyPercentage, 57);
  // a hora é a da última contagem do contador, em segundos
  assert.equal(Number(bus1?.timestamp), (START_MS - MINUTE) / 1000);

  assert.equal(bus2?.occupancyStatus, VehiclePosition.OccupancyStatus.MANY_SEATS_AVAILABLE);
  assert.equal(bus2?.occupancyPercentage, 20);
  assert.equal(Number(bus2?.timestamp), START_MS / 1000);
  // sem GPS no protótipo, o feed não inventa posição
  assert.equal(bus1?.position, null);
});

test("Feed decodificável com a lotação: ônibus vazio sai como EMPTY, não como campo ausente", async () => {
  const api = rig();
  await api.counts.add(batch("bus-1", "e1", api.iso(), 0));
  const [bus1] = (await decoded(api)).entity.map((e) => e.vehicle);
  assert.equal(Object.hasOwn(bus1 ?? {}, "occupancyStatus"), true);
  assert.equal(bus1?.occupancyStatus, VehiclePosition.OccupancyStatus.EMPTY);
  assert.equal(bus1?.occupancyPercentage, 0);
});

test("Mesmo conteúdo em JSON para conferir", async () => {
  const api = rig();
  await api.counts.add(batch("bus-1", "e1", api.iso(), 40));
  const json = (await api.gtfs.vehiclePositions("json")) as FeedJson;
  assert.deepEqual(json, {
    header: { gtfsRealtimeVersion: "2.0", incrementality: "FULL_DATASET", timestamp: START_MS / 1000 },
    entity: [
      {
        id: "bus-1",
        vehicle: { trip: { routeId: "L1" }, vehicle: { id: "bus-1", label: "Ônibus 1" }, timestamp: START_MS / 1000, occupancyStatus: "STANDING_ROOM_ONLY", occupancyPercentage: 57 },
      },
      {
        id: "bus-2",
        vehicle: { trip: { routeId: "L1" }, vehicle: { id: "bus-2", label: "Ônibus 2" }, timestamp: START_MS / 1000, occupancyStatus: "MANY_SEATS_AVAILABLE", occupancyPercentage: 20 },
      },
    ],
  });

  // o binário diz o mesmo que o JSON
  const feed = await decoded(api);
  assert.deepEqual(feed.entity.map((e) => [e.id, e.vehicle?.occupancyPercentage]), json.entity.map((e) => [e.id, e.vehicle.occupancyPercentage]));
});

test("Ônibus sem dado recente sai sem lotação", async () => {
  const api = rig();
  await api.counts.add(batch("bus-1", "e1", api.iso(), 40));
  api.advance(11 * MINUTE);

  const json = (await api.gtfs.vehiclePositions("json")) as FeedJson;
  assert.equal("occupancyStatus" in json.entity[0].vehicle, false);
  assert.equal("occupancyPercentage" in json.entity[0].vehicle, false);

  const [bus1, bus2] = (await decoded(api)).entity.map((e) => e.vehicle);
  assert.equal(Object.hasOwn(bus1 ?? {}, "occupancyStatus"), false);
  assert.equal(Object.hasOwn(bus1 ?? {}, "occupancyPercentage"), false);
  assert.equal(bus1?.vehicle?.id, "bus-1");
  // o ônibus simulado segue com lotação
  assert.equal(Object.hasOwn(bus2 ?? {}, "occupancyStatus"), true);
});
