import { Logger } from "@nestjs/common";
import type { WeatherNow } from "@app/contract";

/**
 * CLIMA. Busca a condição atual no Open-Meteo (https://open-meteo.com, dados sob CC BY 4.0, sem chave) para
 * guardar junto de cada contagem.
 *
 * É uma dependência de fora, então tem tempo máximo e resposta reserva: se não responder, vale a última leitura
 * boa por até uma hora; depois disso, o clima fica vazio e o resto da API segue normal.
 */

export const WEATHER = "WEATHER";

/** Busca um endereço e devolve o JSON. Trocada por uma função de mentira nos testes. */
export type FetchJson = (url: string, signal: AbortSignal) => Promise<unknown>;

const fetchJson: FetchJson = async (url, signal) => {
  const res = await fetch(url, { signal, headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`Weather service answered ${res.status}`);
  return res.json();
};

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Lê a resposta do Open-Meteo. Qualquer coisa fora do formato esperado vira null, nunca um número inventado. */
export function parseOpenMeteo(raw: unknown): WeatherNow | null {
  if (!isObject(raw) || !isObject(raw.current)) return null;
  const { time, interval, temperature_2m, apparent_temperature, precipitation } = raw.current;
  if (!isNumber(time) || !isNumber(temperature_2m) || !isNumber(precipitation)) return null;
  return {
    at: new Date(time * 1000).toISOString(),
    temperatureC: temperature_2m,
    feelsLikeC: isNumber(apparent_temperature) ? apparent_temperature : null,
    precipitationMm: precipitation,
    // a condição atual do Open-Meteo vem em janelas de 15 minutos; `interval` diz a janela em segundos
    precipitationWindowMinutes: isNumber(interval) && interval > 0 ? Math.round(interval / 60) : 15,
  };
}

export interface WeatherOptions {
  enabled: boolean;
  latitude: number;
  longitude: number;
  fetchJson?: FetchJson;
  timeoutMs?: number;
  /** Por quanto tempo uma leitura é reaproveitada sem buscar de novo. */
  cacheMs?: number;
  /** Até que idade a última leitura boa ainda serve de reserva quando a busca falha. */
  fallbackMs?: number;
  /** Depois de uma falha, quanto esperar antes de tentar de novo. Até lá, responde na hora com a reserva. */
  retryMs?: number;
  now?: () => number;
}

export class WeatherService {
  private readonly log = new Logger(WeatherService.name);
  private readonly fetchJson: FetchJson;
  private readonly timeoutMs: number;
  private readonly cacheMs: number;
  private readonly fallbackMs: number;
  private readonly retryMs: number;
  private readonly now: () => number;
  private last: { weather: WeatherNow; fetchedAt: number } | null = null;
  private failedAt: number | null = null;
  private pending: Promise<WeatherNow | null> | null = null;

  constructor(private readonly options: WeatherOptions) {
    this.fetchJson = options.fetchJson ?? fetchJson;
    this.timeoutMs = options.timeoutMs ?? 3000;
    this.cacheMs = options.cacheMs ?? 10 * 60_000;
    this.fallbackMs = options.fallbackMs ?? 60 * 60_000;
    this.retryMs = options.retryMs ?? 60_000;
    this.now = options.now ?? Date.now;
  }

  get url(): string {
    const { latitude, longitude } = this.options;
    return `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,apparent_temperature,precipitation&timeformat=unixtime`;
  }

  /** O clima agora, ou null se está desligado ou não há leitura que sirva. Nunca lança erro. */
  async current(): Promise<WeatherNow | null> {
    if (!this.options.enabled) return null;
    if (this.last && this.now() - this.last.fetchedAt < this.cacheMs) return this.last.weather;
    // com o serviço fora do ar, só um pedido por minuto paga a espera; os outros recebem a reserva na hora
    if (this.failedAt !== null && this.now() - this.failedAt < this.retryMs) return this.fallback();
    // pedidos que chegam juntos esperam a mesma busca, em vez de cada um abrir a sua
    this.pending ??= this.refresh().finally(() => {
      this.pending = null;
    });
    return this.pending;
  }

  private async refresh(): Promise<WeatherNow | null> {
    const controller = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    // a corrida garante o tempo máximo mesmo se quem busca ignorar o sinal de cancelamento
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error(`no answer in ${this.timeoutMs} ms`));
      }, this.timeoutMs);
    });
    try {
      const weather = parseOpenMeteo(await Promise.race([this.fetchJson(this.url, controller.signal), timeout]));
      if (!weather) throw new Error("Weather answer is not in the expected format");
      this.last = { weather, fetchedAt: this.now() };
      this.failedAt = null;
      return weather;
    } catch (e) {
      this.log.warn(`Weather unavailable: ${e instanceof Error ? e.message : e}`);
      this.failedAt = this.now();
      return this.fallback();
    } finally {
      clearTimeout(timer);
    }
  }

  /** A última leitura boa, enquanto não for velha demais. */
  private fallback(): WeatherNow | null {
    return this.last && this.now() - this.last.fetchedAt < this.fallbackMs ? this.last.weather : null;
  }
}

/** Monta o serviço pelo ambiente. WEATHER=off desliga; WEATHER_LATITUDE e WEATHER_LONGITUDE dizem o lugar. */
export function weatherFromEnv(env: NodeJS.ProcessEnv = process.env): WeatherService {
  // padrão: centro de Hortolândia, SP. Variável vazia (como o Docker Compose passa) vale como não definida.
  const latitude = Number(env.WEATHER_LATITUDE?.trim() || -22.8583);
  const longitude = Number(env.WEATHER_LONGITUDE?.trim() || -47.22);
  const valid = Number.isFinite(latitude) && Number.isFinite(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;
  return new WeatherService({ enabled: env.WEATHER !== "off" && valid, latitude, longitude });
}
