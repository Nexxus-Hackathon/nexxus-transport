import { BadRequestException, Body, Controller, Get, HttpCode, Inject, NotFoundException, Param, Patch, Post } from "@nestjs/common";
import { exampleItems, parseCreateItem, parseUpdateItem } from "@app/contract";
import type { Health, Item } from "@app/contract";
import { ITEMS_STORE } from "./items.store";
import type { ItemsStore } from "./items.store";

/**
 * ROTAS. Cada uma devolve o formato de packages/contract/src/types.ts.
 * Rota nova: primeiro o formato no contrato, depois aqui e em apps/web/src/api (mock.ts e http.ts).
 */

/** Devolve o pedido validado ou responde 400 com o motivo. */
function valid<T>(parsed: T | string): T {
  if (typeof parsed === "string") throw new BadRequestException(parsed);
  return parsed;
}

@Controller("health")
export class HealthController {
  constructor(@Inject(ITEMS_STORE) private readonly store: ItemsStore) {}

  /** O deploy e o CI batem aqui para saber se subiu, e com o banco ou em memória. */
  @Get()
  health(): Health {
    return { ok: true, data: this.store.kind };
  }
}

@Controller("items")
export class ItemsController {
  constructor(@Inject(ITEMS_STORE) private readonly store: ItemsStore) {}

  @Get()
  list(): Promise<Item[]> {
    return this.store.list();
  }

  @Post()
  create(@Body() body: unknown): Promise<Item> {
    return this.store.create(valid(parseCreateItem(body)));
  }

  @Patch(":id")
  async update(@Param("id") id: string, @Body() body: unknown): Promise<Item> {
    const item = await this.store.setStatus(id, valid(parseUpdateItem(body)).status);
    if (!item) throw new NotFoundException(`Item ${id} not found.`);
    return item;
  }
}

/**
 * ROTAS DE DEMO. Deixam o ambiente no estado em que o roteiro da apresentação começa, com um pedido só.
 * DEV_ROUTES=0 desliga (respondem 404).
 */
@Controller("dev")
export class DevController {
  constructor(@Inject(ITEMS_STORE) private readonly store: ItemsStore) {}

  private guard(): void {
    if (process.env.DEV_ROUTES === "0") throw new NotFoundException();
  }

  /** Grava os dados de exemplo que faltam. Pode rodar várias vezes. */
  @Post("seed")
  @HttpCode(200)
  async seed(): Promise<{ added: number }> {
    this.guard();
    return { added: await this.store.seed(exampleItems) };
  }

  /** Apaga tudo e volta aos dados de exemplo: rode antes de cada ensaio e antes da demo. */
  @Post("reset")
  @HttpCode(200)
  async reset(): Promise<{ items: number }> {
    this.guard();
    await this.store.reset(exampleItems);
    return { items: exampleItems.length };
  }
}
