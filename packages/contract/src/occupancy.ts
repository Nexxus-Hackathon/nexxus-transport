import type { Advice, Arrival, DataSource, OccupancyStatus, Vehicle, VehicleOccupancy } from "./types";

/**
 * LOTAÇÃO. As regras que transformam "quantas pessoas a bordo" no que as telas e o feed mostram. Ficam no contrato
 * para a API e o exemplo do navegador responderem igual.
 */

/** Sem contagem há mais tempo que isso, o contador é dado como parado e o número deixa de valer como atual. */
export const STALE_AFTER_MINUTES = 10;

/** Espera a mais que a tela do ponto ainda sugere, quando o próximo ônibus vem com lugares. */
export const MAX_EXTRA_WAIT_MINUTES = 10;

/**
 * Nível de lotação. O GTFS-Realtime define os nomes dos níveis, não os números; os limites aqui são os do projeto:
 * até 10% dos lugares sentados é vazio, até metade tem muitos lugares, abaixo do total de lugares tem poucos,
 * a partir daí só em pé, e de 80% da capacidade total em diante está apertado.
 */
export function occupancyStatus(onboard: number, seats: number, capacity: number): OccupancyStatus {
  if (onboard >= capacity) return "FULL";
  if (onboard >= seats && onboard >= capacity * 0.8) return "CRUSHED_STANDING_ROOM_ONLY";
  if (onboard >= seats) return "STANDING_ROOM_ONLY";
  if (onboard > seats / 2) return "FEW_SEATS_AVAILABLE";
  if (onboard > seats * 0.1) return "MANY_SEATS_AVAILABLE";
  return "EMPTY";
}

/** Porcentagem da capacidade total (sentados mais em pé), como o campo occupancy_percentage do GTFS-Realtime. */
export function occupancyPercent(onboard: number, capacity: number): number {
  if (capacity <= 0) return 0;
  return Math.round((Math.max(0, onboard) / capacity) * 100);
}

/**
 * Os quatro níveis que as telas mostram: 0 com lugares, 1 poucos lugares, 2 só em pé, 3 lotado. É o mesmo
 * agrupamento que o Google Maps faz dos valores do GTFS-Realtime.
 */
export type CrowdLevel = 0 | 1 | 2 | 3;

export function crowdLevel(status: OccupancyStatus): CrowdLevel {
  switch (status) {
    case "EMPTY":
    case "MANY_SEATS_AVAILABLE":
      return 0;
    case "FEW_SEATS_AVAILABLE":
      return 1;
    case "STANDING_ROOM_ONLY":
      return 2;
    case "CRUSHED_STANDING_ROOM_ONLY":
    case "FULL":
      return 3;
  }
}

/** Monta a lotação de um ônibus a partir das pessoas a bordo. Nunca devolve número negativo. */
export function buildOccupancy(
  vehicle: Vehicle,
  onboard: number,
  source: DataSource,
  updatedAt: string | null = null,
  stale = false,
): VehicleOccupancy {
  const people = Math.max(0, Math.round(onboard));
  return {
    vehicle,
    onboard: people,
    percent: occupancyPercent(people, vehicle.capacity),
    status: occupancyStatus(people, vehicle.seats, vehicle.capacity),
    source,
    updatedAt,
    stale,
  };
}

/**
 * Sugestão para quem espera no ponto. Esperar só vale quando o primeiro ônibus não tem lugar sentado, o segundo
 * tem, e a espera a mais é curta. Sem dado recente de um dos dois, não há sugestão.
 */
export function adviceFor(arrivals: Arrival[]): Advice {
  const [first, second] = arrivals;
  if (!first || !second) return { kind: "none" };
  if (first.occupancy.stale || second.occupancy.stale) return { kind: "none" };

  const extraMinutes = second.etaMinutes - first.etaMinutes;
  const firstIsStanding = crowdLevel(first.occupancy.status) >= 2;
  const secondHasSeats = crowdLevel(second.occupancy.status) <= 1;
  if (firstIsStanding && secondHasSeats && extraMinutes <= MAX_EXTRA_WAIT_MINUTES) return { kind: "wait", extraMinutes };
  return { kind: "board" };
}
