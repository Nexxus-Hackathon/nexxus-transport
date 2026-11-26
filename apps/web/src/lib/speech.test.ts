import { describe, expect, it } from "vitest";
import { buildOccupancy, buildStopBoard, exampleNetwork } from "@app/contract";
import type { StopBoard } from "@app/contract";
import { en } from "../i18n/en";
import { pt } from "../i18n/pt";
import { adviceText, boardSpeech } from "./speech";

const [bus1, bus2] = exampleNetwork.vehicles;
const NOW = new Date("2026-12-03T21:00:00.000Z");
const built = buildStopBoard(exampleNetwork, "terminal", [buildOccupancy(bus1, 40, "camera", NOW.toISOString()), buildOccupancy(bus2, 14, "simulator")], 0, null, NOW);
if (!built) throw new Error("o ponto terminal existe na linha de exemplo");
const board: StopBoard = built;

describe("Ouvir a tela do ponto", () => {
  it("a fala diz o ponto, os ônibus em ordem com a lotação e a sugestão", () => {
    expect(boardSpeech(board, pt)).toBe(
      "Terminal. Ônibus 1, 3 min, Só em pé. Ônibus 2, 8 min, Com lugares. Se puder, espere o próximo: chega 5 min depois e tem lugares.",
    );
  });

  it("em inglês, a mesma fala", () => {
    expect(boardSpeech(board, en)).toContain("Ônibus 1, 3 min, Standing room only.");
  });

  it("sem ônibus a caminho, a fala diz isso", () => {
    expect(boardSpeech({ ...board, arrivals: [], advice: { kind: "none" } }, pt)).toBe("Terminal. Nenhum ônibus a caminho.");
  });

  it("sem dado para sugerir, não há sugestão", () => {
    expect(adviceText({ kind: "none" }, pt)).toBeNull();
    expect(adviceText({ kind: "board" }, pt)).toBe("Pode embarcar no primeiro ônibus.");
  });
});
