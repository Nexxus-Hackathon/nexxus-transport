/**
 * PONTO ÚNICO DE DADOS DO FRONT.
 * As telas só importam `api` daqui. Para trocar exemplo por dado real, basta VITE_API_MODE=http e VITE_API_URL
 * apontando para a API. Nenhum componente muda.
 */
import type { Health, Network, StopBoard, StoredCount, VehicleOccupancy, WeatherReport } from "@app/contract";
import { httpApi } from "./http";
import { mockApi } from "./mock";

export interface AppApi {
  getHealth(): Promise<Health>;
  getNetwork(): Promise<Network>;
  getVehicles(): Promise<VehicleOccupancy[]>;
  /** As contagens mais recentes, da mais nova para a mais antiga. */
  getCounts(limit: number): Promise<StoredCount[]>;
  getStopBoard(stopId: string): Promise<StopBoard>;
  getWeather(): Promise<WeatherReport>;
}

export const API_MODE: "mock" | "http" = import.meta.env.VITE_API_MODE === "http" ? "http" : "mock";
export const api: AppApi = API_MODE === "http" ? httpApi : mockApi;

/** Endereço da API vista pelo navegador, sem barra no fim. */
export const API_BASE = (import.meta.env.VITE_API_URL ?? "/api").replace(/\/$/, "");
