import { timingSafeEqual } from "node:crypto";
import { BadRequestException, Body, Controller, Get, Headers, HttpCode, Inject, NotFoundException, Param, Post, Query, StreamableFile, UnauthorizedException } from "@nestjs/common";
import { parseCountBatch, parseCountsLimit, parseReset } from "@app/contract";
import type { CountBatchResponse, Health, Network, ResetResponse, StopBoard, StoredCount, VehicleOccupancy, WeatherReport } from "@app/contract";
import { COUNTS_STORE } from "./counts.store";
import type { CountsStore } from "./counts.store";
import { FLEET } from "./fleet";
import type { Fleet } from "./fleet";
import { buildFeed, encodeFeed } from "./gtfs-rt";
import type { FeedJson } from "./gtfs-rt";
import { WEATHER } from "./weather";
import type { WeatherService } from "./weather";

/**
 * ROTAS. Cada uma devolve o formato de packages/contract/src/types.ts.
 * Rota nova: primeiro o formato no contrato, depois aqui e em apps/web/src/api (mock.ts e http.ts).
 */

/** Devolve o pedido validado ou responde 400 com o motivo. */
function valid<T>(parsed: T | string): T {
  if (typeof parsed === "string") throw new BadRequestException(parsed);
  return parsed;
}

/**
 * Com COUNTER_TOKEN definido, só entra contagem de quem manda `Authorization: Bearer <o mesmo valor>`. Sem a
 * variável, a rota fica aberta: serve para desenvolver, não para a máquina pública da demo.
 */
function requireCounter(authorization: string | undefined): void {
  const token = process.env.COUNTER_TOKEN?.trim();
  if (!token) return;
  const sent = Buffer.from(authorization?.startsWith("Bearer ") ? authorization.slice(7).trim() : "");
  const expected = Buffer.from(token);
  // comparação em tempo constante, para a demora da resposta não entregar a senha aos poucos
  if (sent.length !== expected.length || !timingSafeEqual(sent, expected)) throw new UnauthorizedException("Counter token missing or wrong.");
}

@Controller("health")
export class HealthController {
  constructor(@Inject(COUNTS_STORE) private readonly store: CountsStore) {}

  /** O deploy e o CI batem aqui para saber se subiu, e com o banco ou em memória. */
  @Get()
  health(): Health {
    return { ok: true, data: this.store.kind };
  }
}

@Controller("network")
export class NetworkController {
  constructor(@Inject(FLEET) private readonly fleet: Fleet) {}

  /** A linha, os pontos na ordem do trajeto e os ônibus. */
  @Get()
  network(): Network {
    return this.fleet.network;
  }
}

@Controller("vehicles")
export class VehiclesController {
  constructor(@Inject(FLEET) private readonly fleet: Fleet) {}

  /** A lotação de cada ônibus agora. */
  @Get()
  list(): Promise<VehicleOccupancy[]> {
    return this.fleet.occupancies();
  }
}

@Controller("counts")
export class CountsController {
  constructor(
    @Inject(COUNTS_STORE) private readonly store: CountsStore,
    @Inject(FLEET) private readonly fleet: Fleet,
    @Inject(WEATHER) private readonly weather: WeatherService,
  ) {}

  /**
   * O contador a bordo envia aqui. Pode mandar o mesmo evento mais de uma vez (a fila dele reenvia o que ficou
   * sem resposta): só a primeira conta.
   */
  @Post()
  @HttpCode(200)
  async add(@Body() body: unknown, @Headers("authorization") authorization?: string): Promise<CountBatchResponse> {
    requireCounter(authorization);
    const batch = valid(parseCountBatch(body));
    // 404, e não 400: o contador separa "este evento está torto" (400, não adianta reenviar) de "este ônibus não
    // está cadastrado" (404, erro de configuração: ele guarda as contagens e tenta de novo).
    if (!this.fleet.hasVehicle(batch.vehicleId)) throw new NotFoundException(`Unknown vehicle ${batch.vehicleId}.`);

    const result = await this.store.add(batch.vehicleId, batch.events, await this.weather.current(), new Date(this.fleet.now()));
    const occupancy = await this.fleet.occupancyOf(batch.vehicleId);
    if (!occupancy) throw new NotFoundException(`Vehicle ${batch.vehicleId} not found.`);
    return { ...result, occupancy };
  }

  /** As contagens guardadas, da mais nova para a mais antiga, com o clima de quando chegaram. */
  @Get()
  list(@Query("vehicleId") vehicleId?: string, @Query("limit") limit?: string): Promise<StoredCount[]> {
    return this.store.list({ vehicleId: vehicleId?.trim() || undefined, limit: valid(parseCountsLimit(limit)) });
  }
}

@Controller("stops")
export class StopsController {
  constructor(
    @Inject(FLEET) private readonly fleet: Fleet,
    @Inject(WEATHER) private readonly weather: WeatherService,
  ) {}

  /** O que a tela do ponto mostra: os dois próximos ônibus, a sugestão e o clima. */
  @Get(":id/board")
  async board(@Param("id") id: string): Promise<StopBoard> {
    const board = await this.fleet.board(id, await this.weather.current());
    if (!board) throw new NotFoundException(`Stop ${id} not found.`);
    return board;
  }
}

@Controller("weather")
export class WeatherController {
  constructor(@Inject(WEATHER) private readonly weather: WeatherService) {}

  @Get()
  async now(): Promise<WeatherReport> {
    return { now: await this.weather.current() };
  }
}

@Controller("gtfs-rt")
export class GtfsRealtimeController {
  constructor(@Inject(FLEET) private readonly fleet: Fleet) {}

  private async feed(): Promise<FeedJson> {
    return buildFeed(await this.fleet.occupancies(), this.fleet.now());
  }

  /**
   * A lotação dos ônibus no padrão GTFS-Realtime (VehiclePositions), em Protocol Buffers. Com ?format=json, o mesmo
   * conteúdo em JSON, para conferir no navegador.
   */
  @Get("vehicle-positions")
  async vehiclePositions(@Query("format") format?: string): Promise<StreamableFile | FeedJson> {
    const feed = await this.feed();
    if (format === "json") return feed;
    return new StreamableFile(encodeFeed(feed), { type: "application/x-protobuf", disposition: "inline" });
  }
}

/**
 * ROTAS DE DEMO. Deixam o ambiente no estado em que o roteiro da apresentação começa, com um pedido só.
 * DEV_ROUTES=0 desliga (respondem 404). Com COUNTER_TOKEN definido, pedem a mesma senha do contador, para quem
 * visita a demo pública não conseguir apagar as contagens.
 */
@Controller("dev")
export class DevController {
  constructor(
    @Inject(COUNTS_STORE) private readonly store: CountsStore,
    @Inject(FLEET) private readonly fleet: Fleet,
  ) {}

  private guard(): void {
    if (process.env.DEV_ROUTES === "0") throw new NotFoundException();
  }

  /**
   * Apaga as contagens e volta os ônibus ao começo do roteiro: rode antes de cada ensaio e antes da demo.
   * Com {"freeze": true} o relógio da simulação fica parado, para gravar o vídeo com os mesmos minutos na tela.
   */
  @Post("reset")
  @HttpCode(200)
  async reset(@Body() body?: unknown, @Headers("authorization") authorization?: string): Promise<ResetResponse> {
    this.guard();
    requireCounter(authorization);
    const { freeze } = valid(parseReset(body));
    await this.store.reset();
    this.fleet.clock.reset(freeze === true);
    return { counts: 0, clock: this.fleet.clock.mode };
  }
}
