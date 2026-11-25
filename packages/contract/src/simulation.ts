import { simulation } from "./fixtures/network";
import type { SimulatedBehavior } from "./fixtures/network";
import { adviceFor, buildOccupancy } from "./occupancy";
import type { Arrival, Network, StopBoard, Vehicle, VehicleOccupancy, WeatherNow } from "./types";

/**
 * SIMULAÇÃO DA DEMO. Os ônibus andam em circuito pelos pontos, um trecho a cada `minutesBetweenStops`. Tudo é
 * função do tempo decorrido desde o começo do roteiro: o mesmo instante dá sempre a mesma tela, na API e no
 * exemplo do navegador.
 *
 * O protótipo não tem GPS, então os minutos até o ponto vêm sempre daqui. A lotação só vem daqui para ônibus
 * sem contador.
 */

const MINUTE_MS = 60_000;
const DEFAULT_BEHAVIOR: SimulatedBehavior = { startPosition: 0, loadProfile: [0.3] };

const behaviorOf = (vehicleId: string): SimulatedBehavior => simulation.vehicles[vehicleId] ?? DEFAULT_BEHAVIOR;

/** Posição no circuito, em pontos percorridos desde o primeiro: 2.5 é a meio caminho entre o terceiro e o quarto. */
export function simulatedPosition(vehicleId: string, stopCount: number, elapsedMs: number): number {
  if (stopCount <= 0) return 0;
  const moved = Math.max(0, elapsedMs) / (simulation.minutesBetweenStops * MINUTE_MS);
  return (behaviorOf(vehicleId).startPosition + moved) % stopCount;
}

/** Minutos até o ônibus chegar ao ponto de índice `stopIndex`, arredondados. */
export function simulatedEtaMinutes(vehicleId: string, stopIndex: number, stopCount: number, elapsedMs: number): number {
  if (stopCount <= 0) return 0;
  const position = simulatedPosition(vehicleId, stopCount, elapsedMs);
  const stopsAhead = (((stopIndex - position) % stopCount) + stopCount) % stopCount;
  return Math.round(stopsAhead * simulation.minutesBetweenStops);
}

/** Pessoas a bordo de um ônibus sem contador: a fração do perfil para o último ponto por onde ele passou. */
export function simulatedOnboard(vehicle: Vehicle, stopCount: number, elapsedMs: number): number {
  const { loadProfile } = behaviorOf(vehicle.id);
  const lastStop = Math.floor(simulatedPosition(vehicle.id, stopCount, elapsedMs));
  const fraction = loadProfile[lastStop % loadProfile.length] ?? 0;
  return Math.round(fraction * vehicle.capacity);
}

/** Lotação simulada de um ônibus. */
export function simulatedOccupancy(vehicle: Vehicle, stopCount: number, elapsedMs: number): VehicleOccupancy {
  return buildOccupancy(vehicle, simulatedOnboard(vehicle, stopCount, elapsedMs), "simulator");
}

/**
 * O quadro de um ponto: os dois próximos ônibus em ordem de chegada, com a sugestão. `occupancies` traz a lotação
 * de cada ônibus (do contador ou da simulação); os minutos vêm da simulação. Devolve null se o ponto não existe.
 */
export function buildStopBoard(
  network: Network,
  stopId: string,
  occupancies: VehicleOccupancy[],
  elapsedMs: number,
  weather: WeatherNow | null,
  now: Date,
): StopBoard | null {
  const stopIndex = network.stops.findIndex((stop) => stop.id === stopId);
  if (stopIndex < 0) return null;

  const arrivals: Arrival[] = occupancies
    .map((occupancy) => ({
      occupancy,
      etaMinutes: simulatedEtaMinutes(occupancy.vehicle.id, stopIndex, network.stops.length, elapsedMs),
    }))
    .sort((a, b) => a.etaMinutes - b.etaMinutes || a.occupancy.vehicle.id.localeCompare(b.occupancy.vehicle.id))
    .slice(0, 2);

  return {
    stop: network.stops[stopIndex],
    route: network.route,
    arrivals,
    advice: adviceFor(arrivals),
    weather,
    generatedAt: now.toISOString(),
  };
}
