import { exampleNetwork } from "@app/contract";
import type { Network } from "@app/contract";
import { CountsController, DevController, GtfsRealtimeController, StopsController, VehiclesController, WeatherController } from "./controllers";
import { MemoryCountsStore } from "./counts.store";
import { DemoClock, Fleet } from "./fleet";
import { WeatherService } from "./weather";
import type { FetchJson } from "./weather";

/** Apoio dos testes: a API inteira montada em memória, com um relógio que o teste adianta. Não entra na aplicação. */

/** Uma resposta do Open-Meteo no formato documentado, para os testes não dependerem da rede. */
export const openMeteoSample = {
  latitude: -22.875,
  longitude: -47.25,
  current_units: { time: "unixtime", interval: "seconds", temperature_2m: "°C", apparent_temperature: "°C", precipitation: "mm" },
  current: { time: 1795570200, interval: 900, temperature_2m: 24.3, apparent_temperature: 26.1, precipitation: 0.4 },
};

export const START_MS = Date.parse("2026-12-03T18:00:00.000Z");
export const MINUTE = 60_000;

export function rig(options: { network?: Network; fetchJson?: FetchJson; weatherEnabled?: boolean } = {}) {
  let nowMs = START_MS;
  const now = () => nowMs;
  const store = new MemoryCountsStore();
  const fleet = new Fleet(store, new DemoClock(now), options.network ?? exampleNetwork, now);
  const weather = new WeatherService({
    enabled: options.weatherEnabled ?? true,
    latitude: -22.86,
    longitude: -47.22,
    fetchJson: options.fetchJson ?? (async () => openMeteoSample),
    timeoutMs: 20,
    now,
  });
  return {
    store,
    fleet,
    weather,
    counts: new CountsController(store, fleet, weather),
    vehicles: new VehiclesController(fleet),
    stops: new StopsController(fleet, weather),
    weatherRoute: new WeatherController(weather),
    gtfs: new GtfsRealtimeController(fleet),
    dev: new DevController(store, fleet),
    /** Adianta o relógio da API. */
    advance(ms: number): void {
      nowMs += ms;
    },
    /** Hora atual da API em ISO, para carimbar eventos. */
    iso(offsetMs = 0): string {
      return new Date(nowMs + offsetMs).toISOString();
    },
  };
}

/** Um corpo de POST /counts com um evento só. */
export const batch = (vehicleId: string, id: string, at: string, boarded: number, alighted = 0) => ({ vehicleId, events: [{ id, at, boarded, alighted }] });
