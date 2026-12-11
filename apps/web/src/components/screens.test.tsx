import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildOccupancy, buildStopBoard, exampleNetwork } from "@app/contract";
import type { StoredCount, VehicleOccupancy, WeatherNow } from "@app/contract";
import { en } from "../i18n/en";
import { I18nProvider } from "../i18n";
import { smsText, SMS_MAX_LENGTH } from "../lib/sms";
import { boardSpeech } from "../lib/speech";
import { OccupancyBar } from "./OccupancyBar";
import { OperatorPanel } from "./OperatorPanel";
import { KEEP_BOARD_MS } from "../lib/keptBoard";
import { StopDisplay } from "./StopDisplay";

/**
 * As telas desenhadas com dados prontos, sem navegador: o teste põe as respostas na memória do TanStack Query e
 * confere o HTML que sai.
 */
const [bus1, bus2] = exampleNetwork.vehicles;
const NOW = new Date("2026-12-03T21:00:00.000Z");
const weather: WeatherNow = { at: NOW.toISOString(), temperatureC: 24.3, feelsLikeC: 26.1, precipitationMm: 0.4, precipitationWindowMinutes: 15 };

function renderWithClient(ui: React.ReactNode, client: QueryClient): string {
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <I18nProvider>{ui}</I18nProvider>
    </QueryClientProvider>,
  );
}

function render(ui: React.ReactNode, data: Array<[unknown[], unknown]> = []): string {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  for (const [key, value] of data) client.setQueryData(key, value);
  return renderWithClient(ui, client);
}

const filled = (html: string): number => html.split("occupancy__segment--on").length - 1;

beforeEach(() => {
  vi.stubGlobal("navigator", { language: "pt-BR" });
});

describe("Lotação não depende só de cor", () => {
  it("cada nível aparece com texto e com segmentos preenchidos, além da cor", () => {
    const cases: Array<[number, string, number]> = [
      [0, "Com lugares", 1],
      [18, "Com lugares", 1],
      [30, "Poucos lugares", 2],
      [40, "Só em pé", 3],
      [70, "Lotado", 4],
    ];
    for (const [onboard, label, segments] of cases) {
      const html = render(<OccupancyBar occupancy={buildOccupancy(bus1, onboard, "camera")} />);
      expect(html).toContain(`<span class="occupancy__label">${label}</span>`);
      expect(html).toContain(`aria-label="${label}, nível ${segments} de 4"`);
      expect(filled(html)).toBe(segments);
    }
  });

  it("sem dado recente não mostra nível nenhum", () => {
    const html = render(<OccupancyBar occupancy={buildOccupancy(bus1, 40, "camera", NOW.toISOString(), true)} />);
    expect(html).toContain("Sem dado recente");
    expect(html).toContain("occupancy--stale");
    expect(filled(html)).toBe(0);
  });

  it("em inglês, os mesmos níveis", () => {
    vi.stubGlobal("navigator", { language: "en-GB" });
    const html = render(<OccupancyBar occupancy={buildOccupancy(bus1, 40, "camera")} />);
    expect(html).toContain('aria-label="Standing room only, level 3 of 4"');
  });
});

const occupancies: VehicleOccupancy[] = [buildOccupancy(bus1, 40, "camera", NOW.toISOString()), buildOccupancy(bus2, 14, "simulator")];
const board = buildStopBoard(exampleNetwork, "terminal", occupancies, 0, weather, NOW);

describe("Dois próximos ônibus com lotação", () => {
  it("a tela do ponto mostra os dois ônibus em ordem, a sugestão e o clima", () => {
    const html = render(<StopDisplay stopId="terminal" />, [[["board", "terminal"], board]]);
    expect(html).toContain("Terminal");
    expect(html).toContain("Linha L1");
    expect(html.indexOf("Ônibus 1")).toBeLessThan(html.indexOf("Ônibus 2"));
    expect(html).toContain("3 min");
    expect(html).toContain("8 min");
    expect(html).toContain("Só em pé");
    expect(html).toContain("Com lugares");
    expect(html).toContain("Se puder, espere o próximo: chega 5 min depois e tem lugares.");
    expect(html).toContain("24,3 °C, sensação de 26,1 °C, chuva de 0,4 mm nos últimos 15 min");
    // o que é simulado aparece como simulado
    expect(html).toContain("Simulado");
    expect(html).toContain("Protótipo: os minutos de chegada são simulados.");
  });

  it("o próximo ônibus aparece em destaque, com a lotação em pessoas, em palavras e quantos estão a bordo", () => {
    const html = render(<StopDisplay stopId="terminal" />, [[["board", "terminal"], board]]);
    expect(html).toContain("Próximo ônibus");
    expect(html).toContain("next--level-2");
    expect(html.indexOf("Próximo ônibus")).toBeLessThan(html.indexOf("Ônibus 1"));
    expect(html.indexOf("Depois")).toBeLessThan(html.indexOf("Ônibus 2"));
    // o nível em palavras, as pessoas cheias e, para leitor de tela, o nível em número
    expect(html).toContain("Só em pé<span class=\"sr-only\">, nível 3 de 4</span>");
    expect(html).toContain("Com lugares<span class=\"sr-only\">, nível 1 de 4</span>");
    expect(html).not.toContain("3 de 4 ·");
    expect(html).toContain("40 a bordo, 36 lugares sentados");
    expect(html.split("crowd__person--on").length - 1).toBe(4);
    expect(html).toContain("Contagem ao vivo às");
  });

  it("a sugestão fica numa faixa própria, com cor diferente para esperar e para embarcar", () => {
    const html = render(<StopDisplay stopId="terminal" />, [[["board", "terminal"], board]]);
    expect(html).toContain("decision decision--wait");
    const boardNow = buildStopBoard(exampleNetwork, "terminal", [buildOccupancy(bus1, 5, "camera", NOW.toISOString()), occupancies[1]], 0, weather, NOW);
    const boardHtml = render(<StopDisplay stopId="terminal" />, [[["board", "terminal"], boardNow]]);
    expect(boardHtml).toContain("decision decision--board");
    expect(boardHtml).toContain("Pode embarcar no primeiro ônibus.");
  });

  it("com a linha carregada, a tira mostra os pontos antes deste e os dois ônibus no caminho", () => {
    const html = render(<StopDisplay stopId="terminal" />, [
      [["board", "terminal"], board],
      [["network"], exampleNetwork],
    ]);
    expect(html).toContain("Onde estão os ônibus");
    expect(html.indexOf('strip__name">Hospital')).toBeLessThan(html.indexOf('strip__name">Campus'));
    expect(html.indexOf('strip__name">Hospital')).toBeGreaterThan(-1);
    expect(html).toContain("Você está aqui");
    // Ônibus 1 a 3 min: três quartos de trecho antes do Terminal, na tira de quatro trechos
    expect(html).toContain("strip__bus strip__bus--level-2 strip__bus--row-0\" style=\"left:81.25%");
    expect(html).toContain("strip__bus--level-0 strip__bus--row-1\" style=\"left:50%");
  });

  it("a tela do ponto não tem o cabeçalho de quem opera a demo, só o link discreto no rodapé", () => {
    const html = render(<StopDisplay stopId="terminal" />, [[["board", "terminal"], board]]);
    expect(html).toContain('<h1 id="stop-title" class="stop__name">Terminal</h1>');
    expect(html).not.toContain("Lotação dos ônibus");
    expect(html).toContain('href="#/painel"');
  });

  it("sem dado recente, o destaque não mostra nível nem quantos estão a bordo", () => {
    const stale = buildStopBoard(exampleNetwork, "terminal", [buildOccupancy(bus1, 40, "camera", NOW.toISOString(), true), occupancies[1]], 0, null, NOW);
    const html = render(<StopDisplay stopId="terminal" />, [[["board", "terminal"], stale]]);
    expect(html).toContain("next--stale");
    expect(html).toContain("Sem dado recente");
    expect(html).not.toContain("40 a bordo");
  });

  it("sem resposta ainda, a tela do ponto diz que está carregando", () => {
    expect(render(<StopDisplay stopId="terminal" />)).toContain("Carregando");
  });

  it("o painel da operadora mostra os ônibus, os pontos, as contagens e o texto do SMS", () => {
    const counts: StoredCount[] = [
      { vehicleId: "bus-1", id: "e2", at: "2026-12-03T20:59:30.000Z", boarded: 3, alighted: 1, receivedAt: "2026-12-03T20:59:31.000Z", weather },
      { vehicleId: "bus-1", id: "e1", at: "2026-12-03T20:40:00.000Z", boarded: 37, alighted: 0, receivedAt: "2026-12-03T20:52:00.000Z", weather: null },
    ];
    const html = render(<OperatorPanel />, [
      [["network"], exampleNetwork],
      [["vehicles"], occupancies],
      [["counts"], counts],
      [["weather"], { now: weather }],
      [["board", "terminal"], board],
    ]);
    expect(html).toContain("40 de 70 pessoas");
    expect(html).toContain("57% da capacidade · 36 lugares sentados");
    expect(html).toContain("Contador a bordo");
    expect(html).toContain("Sem contador: a lotação vem da simulação da demo.");
    expect(html).toContain('href="#/ponto/hospital"');
    // a contagem que ficou na fila sem internet aparece com o atraso
    expect(html).toContain("12 min depois (sem internet)");
    expect(html).toContain("na hora");
    expect(html).toContain("L1 Terminal: Onibus 1 em 3 min, so em pe.");
    expect(html).toMatch(/\d+ de 160 caracteres/);
  });

  it("o painel avisa quando o contador parou de enviar e quando não há contagens", () => {
    const stale = [buildOccupancy(bus1, 40, "camera", NOW.toISOString(), true), occupancies[1]];
    const html = render(<OperatorPanel />, [
      [["network"], exampleNetwork],
      [["vehicles"], stale],
      [["counts"], []],
      [["weather"], { now: null }],
    ]);
    expect(html).toContain("O contador parou de enviar. O número pode estar desatualizado.");
    expect(html).toContain("Nenhuma contagem ainda.");
    expect(html).toContain("Clima indisponível no momento.");
  });
});

describe("Sem dado recente, a tela diz quando foi a última contagem", () => {
  it("o destaque e o ônibus seguinte dizem a hora da última contagem, em português e em inglês", () => {
    const lastCountIso = new Date(2026, 11, 3, 20, 59, 30).toISOString();
    const freshIso = new Date(2026, 11, 3, 21, 0, 0).toISOString();
    const staleBoth = buildStopBoard(
      exampleNetwork,
      "terminal",
      [buildOccupancy(bus1, 40, "camera", lastCountIso, true), buildOccupancy(bus2, 14, "camera", lastCountIso, true)],
      0,
      null,
      NOW,
    );
    const ptHtml = render(<StopDisplay stopId="terminal" />, [[["board", "terminal"], staleBoth]]);
    expect(ptHtml.split("Sem dado recente").length - 1).toBe(2);
    expect(ptHtml.split("Última contagem às 20:59:30").length - 1).toBe(2);
    expect(ptHtml).not.toContain("Contagem ao vivo às");

    const mixed = buildStopBoard(
      exampleNetwork,
      "terminal",
      [buildOccupancy(bus1, 40, "camera", freshIso, false), buildOccupancy(bus2, 14, "camera", null, true)],
      0,
      null,
      NOW,
    );
    const mixedHtml = render(<StopDisplay stopId="terminal" />, [[["board", "terminal"], mixed]]);
    expect(mixedHtml).toContain("Contagem ao vivo às 21:00:00");
    expect(mixedHtml).toContain("Contador a bordo");

    vi.stubGlobal("navigator", { language: "en-GB" });
    const enHtml = render(<StopDisplay stopId="terminal" />, [[["board", "terminal"], staleBoth]]);
    expect(enHtml.split("No recent data").length - 1).toBe(2);
    expect(enHtml.split("Last count at 20:59:30").length - 1).toBe(2);
    expect(enHtml).not.toContain("Live count at");
  });
});

describe("Falha ao atualizar mantém o último quadro", () => {
  it("o quadro continua inteiro, com o aviso e a hora dele, e o aviso some quando a atualização volta", async () => {
    const boardAt = new Date(2026, 11, 3, 20, 59, 30);
    const boardWithTime = buildStopBoard(exampleNetwork, "terminal", occupancies, 0, weather, boardAt);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    let shouldFail = false;
    const queryFn = async () => {
      if (shouldFail) throw new Error("sem conexão");
      return boardWithTime;
    };

    await client.fetchQuery({ queryKey: ["board", "terminal"], queryFn });
    shouldFail = true;
    await client.refetchQueries({ queryKey: ["board", "terminal"] });

    const keptHtml = renderWithClient(<StopDisplay stopId="terminal" />, client);
    expect(keptHtml).toContain("Ônibus 1");
    expect(keptHtml).toContain("Ônibus 2");
    expect(keptHtml).toContain("Se puder, espere o próximo: chega 5 min depois e tem lugares.");
    expect(keptHtml).toContain("24,3 °C");
    expect(keptHtml).toContain('role="status"');
    expect(keptHtml).toContain("Sem conexão. Quadro das 20:59:30. Tentando de novo.");
    expect(keptHtml).not.toContain("Não foi possível carregar este ponto.");
    expect(keptHtml).not.toContain('role="alert"');

    vi.stubGlobal("navigator", { language: "en-GB" });
    const keptEnHtml = renderWithClient(<StopDisplay stopId="terminal" />, client);
    expect(keptEnHtml).toContain("No connection. Board from 20:59:30. Trying again.");

    vi.stubGlobal("navigator", { language: "pt-BR" });
    shouldFail = false;
    await client.refetchQueries({ queryKey: ["board", "terminal"] });
    const recoveredHtml = renderWithClient(<StopDisplay stopId="terminal" />, client);
    expect(recoveredHtml).not.toContain("Sem conexão.");
    expect(recoveredHtml).not.toContain('role="status"');
  });
});

describe("Sem nenhum quadro, o erro continua", () => {
  it("o primeiro pedido falha e a tela mostra o erro, com Tentar de novo e o link do painel", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false, staleTime: Infinity } } });
    await client.prefetchQuery({
      queryKey: ["board", "terminal"],
      queryFn: async () => {
        throw new Error("sem conexão");
      },
    });
    const html = renderWithClient(<StopDisplay stopId="terminal" />, client);
    expect(html).toContain('role="alert"');
    expect(html).toContain("Não foi possível carregar este ponto.");
    expect(html).toContain("Tentar de novo");
    expect(html).toContain('href="#/painel"');
  });
});

describe("Quadro velho demais sai da tela", () => {
  it("passados 2 minutos da última atualização que funcionou, o erro volta no lugar do quadro", async () => {
    vi.useFakeTimers();
    try {
      // o quadro foi gerado 10 minutos antes de chegar: o prazo conta da chegada, não da hora do quadro
      const generated = new Date(2026, 11, 3, 20, 49, 30);
      const start = new Date(2026, 11, 3, 20, 59, 30);
      vi.setSystemTime(start);
      const boardWithTime = buildStopBoard(exampleNetwork, "terminal", occupancies, 0, weather, generated);
      const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
      let shouldFail = false;
      const queryFn = async () => {
        if (shouldFail) throw new Error("sem conexão");
        return boardWithTime;
      };

      await client.fetchQuery({ queryKey: ["board", "terminal"], queryFn });
      vi.advanceTimersByTime(30_000);
      shouldFail = true;
      await client.refetchQueries({ queryKey: ["board", "terminal"] });

      expect(renderWithClient(<StopDisplay stopId="terminal" />, client)).toContain("Sem conexão. Quadro das 20:49:30. Tentando de novo.");

      // um instante antes do prazo, o quadro continua
      vi.setSystemTime(start.getTime() + KEEP_BOARD_MS - 1);
      const lastMomentHtml = renderWithClient(<StopDisplay stopId="terminal" />, client);
      expect(lastMomentHtml).toContain("Ônibus 1");
      expect(lastMomentHtml).toContain("Sem conexão. Quadro das 20:49:30. Tentando de novo.");

      vi.setSystemTime(start.getTime() + KEEP_BOARD_MS);
      const expiredHtml = renderWithClient(<StopDisplay stopId="terminal" />, client);
      expect(expiredHtml).toContain("Não foi possível carregar este ponto.");
      expect(expiredHtml).toContain("Tentar de novo");
      expect(expiredHtml).not.toContain("Ônibus 1");
      expect(expiredHtml).not.toContain("Sem conexão.");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Inglês mostra os nomes em inglês", () => {
  it("ônibus e linha em inglês na tela do ponto, no painel e na voz; pontos com o nome próprio; português igual", () => {
    const pracaBoard = buildStopBoard(exampleNetwork, "praca", occupancies, 0, weather, NOW);
    const ptStopHtml = render(<StopDisplay stopId="praca" />, [[["board", "praca"], pracaBoard]]);
    expect(ptStopHtml).toContain("Ônibus 1");
    expect(ptStopHtml).toContain("Linha L1 · Terminal / Campus (circular)");

    vi.stubGlobal("navigator", { language: "en-GB" });
    const enStopHtml = render(<StopDisplay stopId="praca" />, [[["board", "praca"], pracaBoard]]);
    expect(enStopHtml).toContain("Bus 1");
    expect(enStopHtml).toContain("Bus 2");
    expect(enStopHtml).toContain("Route L1 · Terminal / Campus (loop)");
    expect(enStopHtml).toContain("Praça Central");

    const counts: StoredCount[] = [
      { vehicleId: "bus-1", id: "e1", at: NOW.toISOString(), boarded: 3, alighted: 1, receivedAt: NOW.toISOString(), weather: null },
    ];
    const enPanelHtml = render(<OperatorPanel />, [
      [["network"], exampleNetwork],
      [["vehicles"], occupancies],
      [["counts"], counts],
      [["weather"], { now: weather }],
      [["board", "terminal"], board],
    ]);
    expect(enPanelHtml).toContain("Bus 1");
    expect(enPanelHtml).toContain("Bus 2");
    expect(enPanelHtml).toContain("Route L1 · Terminal / Campus (loop)");
    expect(enPanelHtml).toContain("Praça Central");
    expect(enPanelHtml).toContain("Escola Técnica");
    expect(enPanelHtml).not.toContain("Ônibus 1");

    expect(boardSpeech(pracaBoard!, en)).toContain("Praça Central. Bus 1,");
    expect(boardSpeech(pracaBoard!, en)).toContain("Bus 2,");
  });
});

describe("SMS e voz em inglês usam o mesmo rótulo", () => {
  it("o SMS diz Bus 1 e Bus 2, cabe em 160 caracteres e não tem acento; a voz usa o mesmo nome", () => {
    const sms = smsText(board!, "en");
    expect(sms).toBe("L1 Terminal: Bus 1 in 3 min, standing only. Bus 2 in 8 min, seats available. If you can, wait 5 more min.");
    expect(sms.length).toBeLessThanOrEqual(SMS_MAX_LENGTH);
    expect(sms).toMatch(/^[\x20-\x7e]+$/);

    const speech = boardSpeech(board!, en);
    expect(speech).toContain("Bus 1, 3 min, Standing room only.");
    expect(speech).toContain("Bus 2, 8 min, Seats available.");
  });
});
