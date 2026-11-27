import { describe, expect, it } from "vitest";
import { hashFor, parseHash } from "./route";

describe("Endereço direto", () => {
  it("a tela do ponto abre em #/ponto/<id> e o painel em #/painel", () => {
    expect(parseHash("#/ponto/terminal")).toEqual({ name: "stop", stopId: "terminal" });
    expect(parseHash("#/painel")).toEqual({ name: "panel" });
    expect(hashFor({ name: "stop", stopId: "terminal" })).toBe("#/ponto/terminal");
    expect(hashFor({ name: "panel" })).toBe("#/painel");
  });

  it("endereço vazio ou desconhecido cai no painel", () => {
    for (const hash of ["", "#", "#/", "#/ponto", "#/ponto/", "#/outra-coisa", "#/ponto/%E0%A4%A"]) {
      expect(parseHash(hash)).toEqual({ name: "panel" });
    }
  });

  it("id de ponto com espaço ou acento vai e volta inteiro", () => {
    const screen = { name: "stop", stopId: "praça central" } as const;
    expect(hashFor(screen)).toBe("#/ponto/pra%C3%A7a%20central");
    expect(parseHash(hashFor(screen))).toEqual(screen);
  });
});
