import { describe, expect, it } from "vitest";
import { exampleItems } from "@app/contract";
import { countOpen, formatDateTime } from "./format";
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

describe("countOpen", () => {
  it("conta os itens em aberto", () => {
    expect(countOpen(exampleItems)).toEqual({ open: 2, total: 3 });
    expect(countOpen([])).toEqual({ open: 0, total: 0 });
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
