import { describe, expect, it } from "vitest";
import { formatDateTime, formatNumber, formatTime } from "./format";
import { initialLang } from "./lang";

describe("formatDateTime", () => {
  it("escreve a data no idioma da tela, em UTC", () => {
    expect(formatDateTime("2026-03-05T14:30:00.000Z", "pt")).toMatch(/^05\/03\/2026.*14:30$/);
    expect(formatDateTime("2026-03-05T14:30:00.000Z", "en")).toMatch(/^3\/5\/26.*2:30/);
  });

  it("data inválida vira texto vazio em vez de Invalid Date", () => {
    expect(formatDateTime("ontem", "pt")).toBe("");
  });
});

describe("formatTime", () => {
  it("escreve a hora do dia no fuso pedido, com segundos quando pedido", () => {
    expect(formatTime("2026-12-03T21:05:09.000Z", "pt", { timeZone: "America/Sao_Paulo" })).toBe("18:05");
    expect(formatTime("2026-12-03T21:05:09.000Z", "pt", { timeZone: "America/Sao_Paulo", seconds: true })).toBe("18:05:09");
    expect(formatTime("2026-12-03T21:05:09.000Z", "en", { timeZone: "UTC" })).toBe("21:05");
  });

  it("hora inválida vira texto vazio", () => {
    expect(formatTime("agora", "pt")).toBe("");
  });
});

describe("formatNumber", () => {
  it("usa vírgula em português e ponto em inglês, com no máximo uma casa", () => {
    expect(formatNumber(24.3, "pt")).toBe("24,3");
    expect(formatNumber(24.3, "en")).toBe("24.3");
    expect(formatNumber(24, "pt")).toBe("24");
    expect(formatNumber(0.449, "en")).toBe("0.4");
  });
});

describe("initialLang", () => {
  it("a escolha guardada vence o idioma do navegador", () => {
    expect(initialLang("en", "pt-BR")).toBe("en");
  });

  it("sem escolha, português só para navegador em português", () => {
    expect(initialLang(null, "pt-PT")).toBe("pt");
    expect(initialLang(null, "es-AR")).toBe("en");
    expect(initialLang("xx", undefined)).toBe("en");
  });
});
