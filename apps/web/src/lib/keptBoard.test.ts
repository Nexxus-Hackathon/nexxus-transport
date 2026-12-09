import { describe, expect, it } from "vitest";
import { KEEP_BOARD_MS, keptBoardRemaining } from "./keptBoard";

const SUCCESS = Date.parse("2026-12-03T21:00:00.000Z");

describe("Quadro velho demais sai da tela", () => {
  it("o prazo é de 2 minutos e conta da última atualização que funcionou", () => {
    expect(KEEP_BOARD_MS).toBe(120_000);
    expect(keptBoardRemaining(SUCCESS, SUCCESS)).toBe(120_000);
    expect(keptBoardRemaining(SUCCESS, SUCCESS + 30_000)).toBe(90_000);
    expect(keptBoardRemaining(SUCCESS, SUCCESS + 119_999)).toBe(1);
  });

  it("no limite e depois dele, o prazo acabou", () => {
    expect(keptBoardRemaining(SUCCESS, SUCCESS + 120_000)).toBe(0);
    expect(keptBoardRemaining(SUCCESS, SUCCESS + 10 * 60_000)).toBe(0);
  });

  it("relógio que voltou para antes da última atualização não estica o prazo", () => {
    expect(keptBoardRemaining(SUCCESS, SUCCESS - 1)).toBe(0);
    expect(keptBoardRemaining(SUCCESS, SUCCESS - 60 * 60_000)).toBe(0);
  });
});
