import { Logger } from "@nestjs/common";
import { STALE_AFTER_MINUTES, buildOccupancy, buildStopBoard, exampleNetwork, simulatedOccupancy } from "@app/contract";
import type { Network, StopBoard, VehicleOccupancy, WeatherNow } from "@app/contract";
import type { CountsStore } from "./counts.store";

/**
 * A FROTA. Junta o que o contador enviou com a simulação da demo e responde "como está cada ônibus agora".
 * Ônibus que já enviou contagem mostra o número do contador; os outros, o da simulação.
 */

export const FLEET = "FLEET";

/** Relógio da simulação: conta o tempo desde o começo do roteiro e pode ficar parado para gravar o vídeo. */
export class DemoClock {
  private epochMs: number;
  private frozen = false;

  constructor(private readonly now: () => number = Date.now) {
    this.epochMs = now();
  }

  get mode(): "running" | "frozen" {
    return this.frozen ? "frozen" : "running";
  }

  /** Milissegundos desde o começo do roteiro. Com o relógio parado, sempre zero. */
  elapsedMs(): number {
    return this.frozen ? 0 : this.now() - this.epochMs;
  }

  /** Volta ao começo do roteiro. */
  reset(freeze: boolean): void {
    this.epochMs = this.now();
    this.frozen = freeze;
  }
}

/**
 * Lê VEHICLE_CAPACITY, no formato `id:lugares:capacidade` separado por vírgula (`bus-1:4:8,bus-2:36:70`), e devolve
 * a rede com esses números. Serve para a demo com poucas pessoas: um "ônibus" de 4 lugares lota com o time passando
 * por uma porta. Trecho que não dá para entender é ignorado, com aviso.
 */
export function networkFromEnv(raw = process.env.VEHICLE_CAPACITY, base: Network = exampleNetwork, warn: (message: string) => void = (m) => new Logger("Fleet").warn(m)): Network {
  const overrides = new Map<string, { seats: number; capacity: number }>();
  for (const part of (raw ?? "").split(",").map((p) => p.trim()).filter(Boolean)) {
    const [id, seatsText, capacityText] = part.split(":");
    const seats = Number(seatsText);
    const capacity = Number(capacityText);
    const known = base.vehicles.some((vehicle) => vehicle.id === id);
    if (!known || !Number.isInteger(seats) || !Number.isInteger(capacity) || seats < 1 || capacity < seats) {
      warn(`VEHICLE_CAPACITY: ignoring "${part}" (expected id:seats:capacity with a known vehicle and capacity >= seats >= 1).`);
      continue;
    }
    overrides.set(id, { seats, capacity });
  }
  return {
    route: { ...base.route },
    stops: base.stops.map((stop) => ({ ...stop })),
    vehicles: base.vehicles.map((vehicle) => ({ ...vehicle, ...overrides.get(vehicle.id) })),
  };
}

export class Fleet {
  constructor(
    private readonly store: CountsStore,
    readonly clock: DemoClock = new DemoClock(),
    readonly network: Network = exampleNetwork,
    /** Relógio da API. Trocado nos testes, para o tempo andar sem esperar. */
    readonly now: () => number = Date.now,
  ) {}

  hasVehicle(vehicleId: string): boolean {
    return this.network.vehicles.some((vehicle) => vehicle.id === vehicleId);
  }

  /** A lotação de cada ônibus, na ordem do cadastro. */
  async occupancies(): Promise<VehicleOccupancy[]> {
    const states = await this.store.states();
    const elapsedMs = this.clock.elapsedMs();
    const staleBefore = this.now() - STALE_AFTER_MINUTES * 60_000;
    return this.network.vehicles.map((vehicle) => {
      const state = states.get(vehicle.id);
      if (!state) return simulatedOccupancy(vehicle, this.network.stops.length, elapsedMs);
      const stale = Date.parse(state.lastReceivedAt) < staleBefore;
      return buildOccupancy(vehicle, state.onboard, "camera", state.lastAt, stale);
    });
  }

  async occupancyOf(vehicleId: string): Promise<VehicleOccupancy | undefined> {
    return (await this.occupancies()).find((occupancy) => occupancy.vehicle.id === vehicleId);
  }

  /** O quadro de um ponto, ou null se o ponto não existe. */
  async board(stopId: string, weather: WeatherNow | null): Promise<StopBoard | null> {
    return buildStopBoard(this.network, stopId, await this.occupancies(), this.clock.elapsedMs(), weather, new Date(this.now()));
  }
}
