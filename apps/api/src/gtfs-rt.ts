import type { OccupancyStatus, VehicleOccupancy } from "@app/contract";

/**
 * FEED GTFS-REALTIME. Publica a lotação de cada ônibus no padrão aberto que aplicativos de transporte leem
 * (https://gtfs.org/documentation/realtime/reference/): um FeedMessage com uma entidade VehiclePosition por ônibus.
 *
 * O binário (Protocol Buffers) é montado aqui, só com os campos que usamos. O número ao lado de cada campo é o do
 * arquivo gtfs-realtime.proto; o teste decodifica o resultado com a biblioteca oficial.
 */

/** Valores do enum OccupancyStatus do GTFS-Realtime. */
const OCCUPANCY_NUMBER: Record<OccupancyStatus, number> = {
  EMPTY: 0,
  MANY_SEATS_AVAILABLE: 1,
  FEW_SEATS_AVAILABLE: 2,
  STANDING_ROOM_ONLY: 3,
  CRUSHED_STANDING_ROOM_ONLY: 4,
  FULL: 5,
};

/** O mesmo conteúdo do feed, em JSON, com os nomes de campo do mapeamento JSON do Protocol Buffers. */
export interface FeedJson {
  header: { gtfsRealtimeVersion: "2.0"; incrementality: "FULL_DATASET"; timestamp: number };
  entity: Array<{
    id: string;
    vehicle: {
      trip: { routeId: string };
      vehicle: { id: string; label: string };
      /** Segundos desde 1970 (UTC). */
      timestamp: number;
      /** Ausentes quando o ônibus não tem contador ou o contador parou de enviar: o feed só leva lotação medida e recente. */
      occupancyStatus?: OccupancyStatus;
      occupancyPercentage?: number;
    };
  }>;
}

const seconds = (ms: number): number => Math.floor(ms / 1000);

/** A lotação entra no feed só quando veio de um contador e é recente: a simulada serve às telas, que a marcam como tal. */
const measured = (occupancy: VehicleOccupancy): boolean => occupancy.source === "camera" && !occupancy.stale;

export function buildFeed(occupancies: VehicleOccupancy[], nowMs: number): FeedJson {
  return {
    header: { gtfsRealtimeVersion: "2.0", incrementality: "FULL_DATASET", timestamp: seconds(nowMs) },
    entity: occupancies.map((occupancy) => ({
      id: occupancy.vehicle.id,
      vehicle: {
        trip: { routeId: occupancy.vehicle.routeId },
        vehicle: { id: occupancy.vehicle.id, label: occupancy.vehicle.label },
        timestamp: occupancy.updatedAt ? seconds(Date.parse(occupancy.updatedAt)) : seconds(nowMs),
        ...(measured(occupancy) ? { occupancyStatus: occupancy.status, occupancyPercentage: occupancy.percent } : {}),
      },
    })),
  };
}

/** Escritor mínimo de Protocol Buffers: inteiros em varint e campos com tamanho (texto e mensagem). */
class ProtoWriter {
  private readonly bytes: number[] = [];

  private varint(value: number): void {
    // por divisão, e não por bits: horário em segundos não cabe nos 32 bits das operações de bit do JavaScript
    let rest = Math.max(0, Math.floor(value));
    while (rest >= 128) {
      this.bytes.push((rest % 128) | 128);
      rest = Math.floor(rest / 128);
    }
    this.bytes.push(rest);
  }

  /** Campo inteiro ou enum (tipo de fio 0). */
  uint(field: number, value: number): this {
    this.varint(field * 8);
    this.varint(value);
    return this;
  }

  private delimited(field: number, content: Uint8Array): this {
    this.varint(field * 8 + 2);
    this.varint(content.length);
    for (const byte of content) this.bytes.push(byte);
    return this;
  }

  text(field: number, value: string): this {
    return this.delimited(field, new TextEncoder().encode(value));
  }

  message(field: number, value: ProtoWriter): this {
    return this.delimited(field, value.finish());
  }

  finish(): Uint8Array {
    return Uint8Array.from(this.bytes);
  }
}

/** O feed em Protocol Buffers, pronto para responder como application/x-protobuf. */
export function encodeFeed(feed: FeedJson): Uint8Array {
  // FeedHeader: gtfs_realtime_version = 1, incrementality = 2 (FULL_DATASET = 0), timestamp = 3
  const message = new ProtoWriter().message(1, new ProtoWriter().text(1, feed.header.gtfsRealtimeVersion).uint(2, 0).uint(3, feed.header.timestamp));

  for (const entity of feed.entity) {
    const { trip, vehicle, timestamp, occupancyStatus, occupancyPercentage } = entity.vehicle;
    // VehiclePosition: trip = 1, timestamp = 5, vehicle = 8, occupancy_status = 9, occupancy_percentage = 10
    const position = new ProtoWriter()
      .message(1, new ProtoWriter().text(5, trip.routeId)) // TripDescriptor.route_id = 5
      .uint(5, timestamp)
      .message(8, new ProtoWriter().text(1, vehicle.id).text(2, vehicle.label)); // VehicleDescriptor: id = 1, label = 2
    if (occupancyStatus !== undefined) position.uint(9, OCCUPANCY_NUMBER[occupancyStatus]);
    if (occupancyPercentage !== undefined) position.uint(10, occupancyPercentage);

    // FeedEntity: id = 1, vehicle = 4. FeedMessage: entity = 2
    message.message(2, new ProtoWriter().text(1, entity.id).message(4, position));
  }
  return message.finish();
}
