import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildOccupancy, buildStopBoard, exampleNetwork } from "@app/contract";
import type { StoredCount, VehicleOccupancy, WeatherNow } from "@app/contract";
import { I18nProvider } from "../i18n";
import { OccupancyBar } from "./OccupancyBar";
import { OperatorPanel } from "./OperatorPanel";
import { StopDisplay } from "./StopDisplay";

/**
 * As telas desenhadas com dados prontos, sem navegador: o teste põe as respostas na memória do TanStack Query e
 * confere o HTML que sai.
 */
const [bus1, bus2] = exampleNetwork.vehicles;
const NOW = new Date("2026-12-03T21:00:00.000Z");
const weather: WeatherNow = { at: NOW.toISOString(), temperatureC: 24.3, feelsLikeC: 26.1, precipitationMm: 0.4, precipitationWindowMinutes: 15 };

function render(ui: React.ReactNode, data: Array<[unknown[], unknown]> = []): string {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  for (const [key, value] of data) client.setQueryData(key, value);
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <I18nProvider>{ui}</I18nProvider>
    </QueryClientProvider>,
  );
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

describe("Dois próximos ônibus com lotação", () => {
  const occupancies: VehicleOccupancy[] = [buildOccupancy(bus1, 40, "camera", NOW.toISOString()), buildOccupancy(bus2, 14, "simulator")];
  const board = buildStopBoard(exampleNetwork, "terminal", occupancies, 0, weather, NOW);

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
    expect(html).toContain("3 de 4 · Só em pé");
    expect(html).toContain("40 a bordo, 36 lugares sentados");
    expect(html).toContain("1 de 4 · Com lugares");
    expect(html.split("crowd__person--on").length - 1).toBe(4);
    expect(html).toContain("Contagem ao vivo às");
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
