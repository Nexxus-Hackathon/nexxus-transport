import { buildStopBoard, exampleNetwork, simulatedOccupancy } from "@app/contract";
import type { VehicleOccupancy, WeatherNow } from "@app/contract";
import type { AppApi } from "./index";

/**
 * EXEMPLO DENTRO DO NAVEGADOR. Responde no formato do contrato sem API nenhuma: dá para fazer a tela inteira
 * antes de a API existir. Vale só quando o front é gerado com VITE_API_MODE=mock: com a API, se ela cair, a tela
 * não volta para este exemplo. Os dois ônibus andam pela simulação do
 * contrato, contada desde que a página abriu; não há contador, então nenhuma contagem aparece.
 */
const openedAt = Date.now();
const elapsedMs = (): number => Date.now() - openedAt;

/** Uma espera curta, para a tela mostrar o estado de carregando como mostrará com a API de verdade. */
const later = <T>(value: T): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(value), 150));

const occupancies = (): VehicleOccupancy[] =>
  exampleNetwork.vehicles.map((vehicle) => simulatedOccupancy(vehicle, exampleNetwork.stops.length, elapsedMs()));

/** Clima de exemplo: um fim de tarde com chuva fraca. */
const weather = (): WeatherNow => ({
  at: new Date().toISOString(),
  temperatureC: 24.3,
  feelsLikeC: 26.1,
  precipitationMm: 0.4,
  precipitationWindowMinutes: 15,
});

export const mockApi: AppApi = {
  getHealth: () => later({ ok: true, data: "memory" }),
  getNetwork: () => later(exampleNetwork),
  getVehicles: () => later(occupancies()),
  getCounts: () => later([]),
  getWeather: () => later({ now: weather() }),

  getStopBoard: async (stopId) => {
    const board = buildStopBoard(exampleNetwork, stopId, occupancies(), elapsedMs(), weather(), new Date());
    if (!board) throw new Error(`Stop ${stopId} not found.`);
    return later(board);
  },
};
