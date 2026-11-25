import { describe, expect, it } from "vitest";
import { buildOccupancy, buildStopBoard, exampleNetwork } from "@app/contract";
import type { StopBoard, VehicleOccupancy } from "@app/contract";
import { SMS_MAX_LENGTH, plainText, smsText } from "./sms";

const [bus1, bus2] = exampleNetwork.vehicles;
const NOW = new Date("2026-12-03T21:00:00.000Z");

/** O quadro do Terminal no começo do roteiro, com tantas pessoas em cada ônibus. */
function board(onboard1: number, onboard2: number, stale1 = false): StopBoard {
  const occupancies: VehicleOccupancy[] = [
    buildOccupancy(bus1, onboard1, "camera", NOW.toISOString(), stale1),
    buildOccupancy(bus2, onboard2, "simulator"),
  ];
  const built = buildStopBoard(exampleNetwork, "terminal", occupancies, 0, null, NOW);
  if (!built) throw new Error("ponto de exemplo não encontrado");
  return built;
}

describe("SMS simulado cabe em uma mensagem", () => {
  it("diz os dois próximos ônibus e a sugestão, sem acento", () => {
    expect(smsText(board(40, 10), "pt")).toBe("L1 Terminal: Onibus 1 em 3 min, so em pe. Onibus 2 em 8 min, com lugares. Se puder, espere 5 min a mais.");
    expect(smsText(board(40, 10), "en")).toBe("L1 Terminal: Onibus 1 in 3 min, standing only. Onibus 2 in 8 min, seats available. If you can, wait 5 more min.");
    expect(smsText(board(10, 10), "pt")).toBe("L1 Terminal: Onibus 1 em 3 min, com lugares. Onibus 2 em 8 min, com lugares.");
    expect(smsText(board(40, 10, true), "pt")).toBe("L1 Terminal: Onibus 1 em 3 min, sem dado recente. Onibus 2 em 8 min, com lugares.");
  });

  it("qualquer quadro cabe em 160 caracteres só com letras sem acento", () => {
    const longNames: StopBoard = {
      ...board(70, 10),
      stop: { id: "x", name: "Estação Rodoviária Intermunicipal Doutor Fulano de Tal da Silva Sauro, plataforma número três" },
      route: { id: "x", shortName: "Circular-Universitária-Noturna", longName: "x" },
    };
    const longLabels: StopBoard = {
      ...longNames,
      arrivals: longNames.arrivals.map((arrival) => ({
        ...arrival,
        occupancy: { ...arrival.occupancy, vehicle: { ...arrival.occupancy.vehicle, label: "Ônibus articulado de número quatrocentos e cinquenta e sete — reserva" } },
      })),
    };
    const empty: StopBoard = { ...board(1, 1), arrivals: [], advice: { kind: "none" } };

    for (const example of [board(0, 0), board(40, 10), board(70, 70), longNames, longLabels, empty]) {
      for (const lang of ["pt", "en"] as const) {
        const text = smsText(example, lang);
        expect(text.length).toBeLessThanOrEqual(SMS_MAX_LENGTH);
        expect(text).toMatch(/^[\x20-\x7e]+$/);
      }
    }
    expect(smsText(empty, "pt")).toBe("L1 Terminal: sem onibus a caminho.");
  });

  it("tira acentos sem perder as letras", () => {
    expect(plainText("Ônibus · Praça Central — estação")).toBe("Onibus Praca Central estacao");
  });
});
