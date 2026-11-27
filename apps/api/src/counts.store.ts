import { Logger } from "@nestjs/common";
import { Pool } from "pg";
import type { CountEvent, StoredCount, WeatherNow } from "@app/contract";

/**
 * ONDE AS CONTAGENS FICAM.
 *
 * Os controllers só conhecem esta interface. Sem DATABASE_URL as contagens ficam em memória (some tudo quando a API
 * reinicia); com DATABASE_URL, no PostgreSQL. Trocar um pelo outro não muda rota nenhuma.
 */
export interface CountsStore {
  readonly kind: "memory" | "postgres";
  /** Grava os eventos que ainda não existem (pelo id, por ônibus) e diz quantos entraram e quantos eram reenvio. */
  add(vehicleId: string, events: CountEvent[], weather: WeatherNow | null, receivedAt: Date): Promise<{ accepted: number; duplicates: number }>;
  /** Contagens do mais novo para o mais antigo. */
  list(filter: { vehicleId?: string; limit: number }): Promise<StoredCount[]>;
  /** Pessoas a bordo e hora da última contagem de cada ônibus que já enviou alguma. */
  states(): Promise<Map<string, VehicleState>>;
  /** Apaga todas as contagens. */
  reset(): Promise<void>;
}

export const COUNTS_STORE = "COUNTS_STORE";

/** O que as contagens dizem de um ônibus. */
export interface VehicleState {
  onboard: number;
  /** Hora da contagem mais recente, pelo relógio do contador. */
  lastAt: string;
  /** Quando a API recebeu algo desse ônibus pela última vez. É o que diz se o contador está vivo. */
  lastReceivedAt: string;
}

/**
 * Soma embarques e tira desembarques na ordem em que aconteceram, sem deixar o total ficar negativo no caminho:
 * quem já estava a bordo antes de o contador ligar não vira dívida para os próximos embarques.
 */
export function foldStates(counts: StoredCount[]): Map<string, VehicleState> {
  const ordered = [...counts].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  const states = new Map<string, VehicleState>();
  for (const count of ordered) {
    const state = states.get(count.vehicleId) ?? { onboard: 0, lastAt: count.at, lastReceivedAt: count.receivedAt };
    state.onboard = Math.max(0, state.onboard + count.boarded - count.alighted);
    state.lastAt = count.at;
    if (count.receivedAt > state.lastReceivedAt) state.lastReceivedAt = count.receivedAt;
    states.set(count.vehicleId, state);
  }
  return states;
}

const newestFirst = (a: StoredCount, b: StoredCount): number => b.at.localeCompare(a.at) || b.id.localeCompare(a.id);

export class MemoryCountsStore implements CountsStore {
  readonly kind = "memory";
  /** Chave: ônibus e id do evento. */
  private counts = new Map<string, StoredCount>();

  async add(vehicleId: string, events: CountEvent[], weather: WeatherNow | null, receivedAt: Date) {
    let accepted = 0;
    for (const event of events) {
      const key = `${vehicleId}\n${event.id}`;
      if (this.counts.has(key)) continue;
      this.counts.set(key, { ...event, vehicleId, receivedAt: receivedAt.toISOString(), weather: weather ? { ...weather } : null });
      accepted++;
    }
    return { accepted, duplicates: events.length - accepted };
  }

  async list(filter: { vehicleId?: string; limit: number }): Promise<StoredCount[]> {
    // cópias: quem recebe a lista não mexe no que está guardado
    return [...this.counts.values()]
      .filter((count) => !filter.vehicleId || count.vehicleId === filter.vehicleId)
      .sort(newestFirst)
      .slice(0, filter.limit)
      .map((count) => ({ ...count, weather: count.weather ? { ...count.weather } : null }));
  }

  async states(): Promise<Map<string, VehicleState>> {
    return foldStates([...this.counts.values()]);
  }

  async reset(): Promise<void> {
    this.counts.clear();
  }
}

interface Row {
  vehicle_id: string;
  id: string;
  at: Date;
  boarded: number;
  alighted: number;
  received_at: Date;
  weather: WeatherNow | null;
}

const fromRow = (row: Row): StoredCount => ({
  vehicleId: row.vehicle_id,
  id: row.id,
  at: row.at.toISOString(),
  boarded: row.boarded,
  alighted: row.alighted,
  receivedAt: row.received_at.toISOString(),
  weather: row.weather,
});

const COLUMNS = "vehicle_id, id, at, boarded, alighted, received_at, weather";

export class PgCountsStore implements CountsStore {
  readonly kind = "postgres";
  private readonly log = new Logger(PgCountsStore.name);
  private readonly pool: Pool;

  constructor(url: string) {
    this.pool = new Pool({ connectionString: url, max: 5 });
    // conexão ociosa que cai não pode derrubar a API
    this.pool.on("error", (e) => this.log.error(`Database connection lost: ${e.message}`));
  }

  /**
   * Cria a tabela se não existir. O banco demora alguns segundos para aceitar conexão depois que o container
   * sobe: tenta de novo em vez de morrer na primeira.
   */
  async init(attempts = 30, waitMs = 1000): Promise<void> {
    for (let i = 1; ; i++) {
      try {
        await this.pool.query(`
          CREATE TABLE IF NOT EXISTS counts (
            vehicle_id text NOT NULL,
            id text NOT NULL,
            at timestamptz NOT NULL,
            boarded integer NOT NULL CHECK (boarded >= 0),
            alighted integer NOT NULL CHECK (alighted >= 0),
            received_at timestamptz NOT NULL DEFAULT now(),
            weather jsonb,
            PRIMARY KEY (vehicle_id, id)
          )`);
        return;
      } catch (e) {
        if (i >= attempts) throw e;
        this.log.warn(`Database not ready (attempt ${i} of ${attempts}): ${e instanceof Error ? e.message : e}`);
        await new Promise((r) => setTimeout(r, waitMs));
      }
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  /** Lotação já somada; vale até a próxima contagem nova ou o próximo reset. Uma API só por banco, como na demo. */
  private cachedStates: Promise<Map<string, VehicleState>> | null = null;

  async add(vehicleId: string, events: CountEvent[], weather: WeatherNow | null, receivedAt: Date) {
    if (events.length === 0) return { accepted: 0, duplicates: 0 };
    // um pedido só para o lote inteiro: entra tudo ou nada, e o que já existia é ignorado
    const res = await this.pool.query(
      `INSERT INTO counts (${COLUMNS})
       SELECT $1, e.id, e.at, e.boarded, e.alighted, $2, $3::jsonb
       FROM unnest($4::text[], $5::timestamptz[], $6::integer[], $7::integer[]) AS e(id, at, boarded, alighted)
       ON CONFLICT (vehicle_id, id) DO NOTHING`,
      [
        vehicleId,
        receivedAt.toISOString(),
        weather ? JSON.stringify(weather) : null,
        events.map((event) => event.id),
        events.map((event) => event.at),
        events.map((event) => event.boarded),
        events.map((event) => event.alighted),
      ],
    );
    const accepted = res.rowCount ?? 0;
    if (accepted > 0) this.cachedStates = null;
    return { accepted, duplicates: events.length - accepted };
  }

  async list(filter: { vehicleId?: string; limit: number }): Promise<StoredCount[]> {
    const { rows } = filter.vehicleId
      ? await this.pool.query<Row>(`SELECT ${COLUMNS} FROM counts WHERE vehicle_id = $1 ORDER BY at DESC, id DESC LIMIT $2`, [filter.vehicleId, filter.limit])
      : await this.pool.query<Row>(`SELECT ${COLUMNS} FROM counts ORDER BY at DESC, id DESC LIMIT $1`, [filter.limit]);
    return rows.map(fromRow);
  }

  async states(): Promise<Map<string, VehicleState>> {
    // A soma sem negativo depende da ordem, então é feita aqui e não no banco. A tabela inteira só é lida de novo
    // quando entra contagem nova: as telas e o feed, que leem a toda hora, usam a soma guardada.
    this.cachedStates ??= this.pool
      .query<Row>(`SELECT ${COLUMNS} FROM counts`)
      .then(({ rows }) => foldStates(rows.map(fromRow)))
      .catch((e: unknown) => {
        this.cachedStates = null;
        throw e;
      });
    return this.cachedStates;
  }

  async reset(): Promise<void> {
    this.cachedStates = null;
    await this.pool.query("DELETE FROM counts");
    this.cachedStates = null;
  }
}

/** Escolhe onde guardar pelos dados do ambiente. */
export async function createCountsStore(url = process.env.DATABASE_URL?.trim()): Promise<CountsStore> {
  if (!url) return new MemoryCountsStore();
  const store = new PgCountsStore(url);
  await store.init();
  return store;
}
