import { randomUUID } from "node:crypto";
import { Logger } from "@nestjs/common";
import { Pool } from "pg";
import { exampleItems, newestFirst } from "@app/contract";
import type { CreateItemRequest, Item, ItemStatus } from "@app/contract";

/**
 * ONDE OS DADOS FICAM.
 *
 * Os controllers só conhecem esta interface. Sem DATABASE_URL os dados ficam em memória (some tudo quando a API
 * reinicia, e isso basta para começar); com DATABASE_URL, no PostgreSQL. Trocar um pelo outro não muda rota nenhuma.
 */
export interface ItemsStore {
  readonly kind: "memory" | "postgres";
  list(): Promise<Item[]>;
  create(req: CreateItemRequest): Promise<Item>;
  /** Devolve o item atualizado, ou null se o id não existe. */
  setStatus(id: string, status: ItemStatus): Promise<Item | null>;
  /** Grava os itens que ainda não existem (pelo id) e devolve quantos entraram. Pode rodar várias vezes. */
  seed(items: Item[]): Promise<number>;
  /** Apaga tudo e deixa só os itens dados. */
  reset(items: Item[]): Promise<void>;
}

export const ITEMS_STORE = "ITEMS_STORE";

const newItem = (req: CreateItemRequest): Item => ({
  id: randomUUID(),
  title: req.title,
  description: req.description ?? "",
  status: "open",
  createdAt: new Date().toISOString(),
});

export class MemoryItemsStore implements ItemsStore {
  readonly kind = "memory";
  private items = new Map<string, Item>();

  constructor(initial: Item[] = exampleItems) {
    for (const item of initial) this.items.set(item.id, { ...item });
  }

  async list(): Promise<Item[]> {
    // cópias: quem recebe a lista não mexe no que está guardado
    return newestFirst([...this.items.values()].map((item) => ({ ...item })));
  }

  async create(req: CreateItemRequest): Promise<Item> {
    const item = newItem(req);
    this.items.set(item.id, item);
    return { ...item };
  }

  async setStatus(id: string, status: ItemStatus): Promise<Item | null> {
    const item = this.items.get(id);
    if (!item) return null;
    item.status = status;
    return { ...item };
  }

  async seed(items: Item[]): Promise<number> {
    let added = 0;
    for (const item of items) {
      if (this.items.has(item.id)) continue;
      this.items.set(item.id, { ...item });
      added++;
    }
    return added;
  }

  async reset(items: Item[]): Promise<void> {
    this.items = new Map(items.map((item) => [item.id, { ...item }]));
  }
}

interface Row {
  id: string;
  title: string;
  description: string;
  status: ItemStatus;
  created_at: Date;
}

const fromRow = (row: Row): Item => ({
  id: row.id,
  title: row.title,
  description: row.description,
  status: row.status,
  createdAt: row.created_at.toISOString(),
});

const COLUMNS = "id, title, description, status, created_at";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class PgItemsStore implements ItemsStore {
  readonly kind = "postgres";
  private readonly log = new Logger(PgItemsStore.name);
  private readonly pool: Pool;

  constructor(url: string) {
    this.pool = new Pool({ connectionString: url, max: 5 });
    // conexão ociosa que cai não pode derrubar a API
    this.pool.on("error", (e) => this.log.error(`Database connection lost: ${e.message}`));
  }

  /**
   * Cria a tabela se não existir e, se ela estiver vazia, grava os dados de exemplo. O banco demora alguns
   * segundos para aceitar conexão depois que o container sobe: tenta de novo em vez de morrer na primeira.
   */
  async init(attempts = 30, waitMs = 1000): Promise<void> {
    for (let i = 1; ; i++) {
      try {
        await this.pool.query(`
          CREATE TABLE IF NOT EXISTS items (
            id uuid PRIMARY KEY,
            title text NOT NULL,
            description text NOT NULL DEFAULT '',
            status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done')),
            created_at timestamptz NOT NULL DEFAULT now()
          )`);
        break;
      } catch (e) {
        if (i >= attempts) throw e;
        this.log.warn(`Database not ready (attempt ${i} of ${attempts}): ${e instanceof Error ? e.message : e}`);
        await new Promise((r) => setTimeout(r, waitMs));
      }
    }
    const { rows } = await this.pool.query<{ n: string }>("SELECT count(*) AS n FROM items");
    if (rows[0].n === "0") await this.seed(exampleItems);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async list(): Promise<Item[]> {
    const { rows } = await this.pool.query<Row>(`SELECT ${COLUMNS} FROM items ORDER BY created_at DESC`);
    return rows.map(fromRow);
  }

  async create(req: CreateItemRequest): Promise<Item> {
    const item = newItem(req);
    const { rows } = await this.pool.query<Row>(
      `INSERT INTO items (id, title, description, status, created_at) VALUES ($1, $2, $3, $4, $5) RETURNING ${COLUMNS}`,
      [item.id, item.title, item.description, item.status, item.createdAt],
    );
    return fromRow(rows[0]);
  }

  async setStatus(id: string, status: ItemStatus): Promise<Item | null> {
    // id que não é uuid faria o banco responder erro (500); para quem chama, é só um item que não existe
    if (!UUID.test(id)) return null;
    const { rows } = await this.pool.query<Row>(`UPDATE items SET status = $2 WHERE id = $1 RETURNING ${COLUMNS}`, [id, status]);
    return rows[0] ? fromRow(rows[0]) : null;
  }

  async seed(items: Item[]): Promise<number> {
    let added = 0;
    for (const item of items) {
      const res = await this.pool.query(
        "INSERT INTO items (id, title, description, status, created_at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (id) DO NOTHING",
        [item.id, item.title, item.description, item.status, item.createdAt],
      );
      added += res.rowCount ?? 0;
    }
    return added;
  }

  async reset(items: Item[]): Promise<void> {
    await this.pool.query("DELETE FROM items");
    await this.seed(items);
  }
}

/** Escolhe onde guardar pelos dados do ambiente. */
export async function createItemsStore(url = process.env.DATABASE_URL?.trim()): Promise<ItemsStore> {
  if (!url) return new MemoryItemsStore();
  const store = new PgItemsStore(url);
  await store.init();
  return store;
}
