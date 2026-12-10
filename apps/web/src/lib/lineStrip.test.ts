import { describe, expect, it } from "vitest";
import { buildOccupancy, exampleNetwork } from "@app/contract";
import type { Arrival } from "@app/contract";
import { lineStrip } from "./lineStrip";

const [bus1, bus2] = exampleNetwork.vehicles;
const arrival = (vehicle: typeof bus1, etaMinutes: number): Arrival => ({ occupancy: buildOccupancy(vehicle, 10, "simulator"), etaMinutes });

describe("A tira da linha mostra os pontos antes deste e onde estão os ônibus", () => {
  it("no Terminal, mostra os quatro pontos anteriores dando a volta na linha, e o Terminal por último", () => {
    const strip = lineStrip(exampleNetwork.stops, "terminal", [], 4);
    expect(strip?.stops.map((stop) => stop.name)).toEqual(["Hospital", "Escola Técnica", "Bairro Novo", "Campus", "Terminal"]);
    expect(strip?.stops.filter((stop) => stop.here).map((stop) => stop.id)).toEqual(["terminal"]);
  });

  it("um ônibus a 3 min, com trechos de 4 min, está a três quartos de trecho do ponto", () => {
    const strip = lineStrip(exampleNetwork.stops, "terminal", [arrival(bus1, 3), arrival(bus2, 8)], 4);
    expect(strip?.buses.map((bus) => bus.at)).toEqual([3.25, 2]);
    expect(strip?.buses.every((bus) => !bus.beyond)).toBe(true);
  });

  it("ônibus mais longe do que a tira aparece no começo dela, marcado como além", () => {
    const strip = lineStrip(exampleNetwork.stops, "terminal", [arrival(bus1, 19)], 4);
    expect(strip?.buses[0]).toMatchObject({ at: 0, beyond: true });
  });

  it("ônibus chegando fica em cima do ponto", () => {
    const strip = lineStrip(exampleNetwork.stops, "praca", [arrival(bus1, 0)], 4);
    expect(strip?.buses[0].at).toBe(4);
    expect(strip?.stops.at(-1)?.name).toBe("Praça Central");
  });

  it("ponto que não existe não tem tira", () => {
    expect(lineStrip(exampleNetwork.stops, "nenhum", [], 4)).toBeNull();
  });
});
