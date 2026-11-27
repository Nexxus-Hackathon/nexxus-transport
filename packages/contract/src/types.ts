/**
 * CONTRATO: o formato de tudo que passa entre o contador do ônibus, a API e o front.
 *
 * Com ele fechado, quem faz o front trabalha em cima do exemplo (apps/web/src/api/mock.ts), quem faz a API
 * responde no mesmo formato e o contador sabe o que enviar, sem um esperar o outro.
 */

export type Lang = "pt" | "en";

/**
 * Nível de lotação, com os mesmos nomes do campo OccupancyStatus do GTFS-Realtime, para o dado sair no padrão
 * que aplicativos de transporte já leem.
 */
export type OccupancyStatus =
  | "EMPTY"
  | "MANY_SEATS_AVAILABLE"
  | "FEW_SEATS_AVAILABLE"
  | "STANDING_ROOM_ONLY"
  | "CRUSHED_STANDING_ROOM_ONLY"
  | "FULL";

/** De onde vem a lotação de um ônibus: do contador a bordo ou da simulação da demo. */
export type DataSource = "camera" | "simulator";

export interface Route {
  id: string;
  shortName: string;
  longName: string;
}

export interface Stop {
  id: string;
  name: string;
}

export interface Vehicle {
  id: string;
  label: string;
  routeId: string;
  /** Lugares sentados. */
  seats: number;
  /** Capacidade total: sentados mais em pé. */
  capacity: number;
}

/** Resposta de GET /network: a linha, os pontos na ordem do trajeto e os ônibus. */
export interface Network {
  route: Route;
  stops: Stop[];
  vehicles: Vehicle[];
}

/** Uma contagem do contador a bordo: quantas pessoas entraram e saíram desde a contagem anterior. */
export interface CountEvent {
  /** Identificador gerado no contador. O mesmo id enviado de novo não conta duas vezes. */
  id: string;
  /** Quando a contagem foi feita, em ISO 8601 (UTC). */
  at: string;
  boarded: number;
  alighted: number;
}

/** Corpo de POST /counts. */
export interface CountBatchRequest {
  vehicleId: string;
  events: CountEvent[];
}

/** Resposta de POST /counts. */
export interface CountBatchResponse {
  accepted: number;
  /** Eventos que já tinham chegado antes (reenvio da fila do contador). */
  duplicates: number;
  occupancy: VehicleOccupancy;
}

/** Clima no momento, guardado junto de cada contagem. */
export interface WeatherNow {
  /** Hora da medição, em ISO 8601 (UTC). */
  at: string;
  temperatureC: number;
  feelsLikeC: number | null;
  /** Chuva somada na janela da medição, em milímetros. */
  precipitationMm: number;
  /** Tamanho dessa janela, em minutos (15 na fonte usada hoje). */
  precipitationWindowMinutes: number;
}

/** Resposta de GET /weather. `now` é null quando o serviço de clima está desligado ou não respondeu. */
export interface WeatherReport {
  now: WeatherNow | null;
}

/** Uma contagem como a API guardou. */
export interface StoredCount extends CountEvent {
  vehicleId: string;
  /** Quando chegou à API. Bem depois de `at` quando o contador ficou sem internet. */
  receivedAt: string;
  weather: WeatherNow | null;
}

/** Lotação de um ônibus agora. */
export interface VehicleOccupancy {
  vehicle: Vehicle;
  /** Pessoas a bordo. */
  onboard: number;
  /** Porcentagem da capacidade total (sentados mais em pé). Passa de 100 se o ônibus estiver acima dela. */
  percent: number;
  status: OccupancyStatus;
  source: DataSource;
  /** Hora da última contagem, ou null se a lotação vem da simulação. */
  updatedAt: string | null;
  /** O contador parou de enviar: o número pode estar velho e não deve ser mostrado como atual. */
  stale: boolean;
}

/** Um ônibus a caminho de um ponto. */
export interface Arrival {
  occupancy: VehicleOccupancy;
  /** Minutos até chegar ao ponto. No protótipo vêm da simulação. */
  etaMinutes: number;
}

/** Sugestão para quem espera no ponto. `none` = falta dado para sugerir. */
export type Advice = { kind: "board" } | { kind: "wait"; extraMinutes: number } | { kind: "none" };

/** Resposta de GET /stops/:id/board: o que a tela do ponto mostra. */
export interface StopBoard {
  stop: Stop;
  route: Route;
  /** Os próximos ônibus, em ordem de chegada. No máximo dois. */
  arrivals: Arrival[];
  advice: Advice;
  weather: WeatherNow | null;
  /** Em ISO 8601 (UTC). */
  generatedAt: string;
}

/** Corpo opcional de POST /dev/reset. */
export interface ResetRequest {
  /** Para o relógio da simulação no começo do roteiro, para gravar o vídeo com os mesmos minutos. */
  freeze?: boolean;
}

/** Resposta de POST /dev/reset. */
export interface ResetResponse {
  counts: 0;
  clock: "running" | "frozen";
}

/** Resposta de GET /health. Diz de onde vêm os dados, para a tela e o deploy saberem o que está no ar. */
export interface Health {
  ok: true;
  /** Onde a API guarda os dados. */
  data: "memory" | "postgres";
}

/** Formato de erro de todas as rotas (é o que o NestJS devolve nas exceções HTTP). */
export interface ApiError {
  statusCode: number;
  message: string;
}
