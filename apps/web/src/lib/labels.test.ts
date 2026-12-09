import { describe, expect, it } from "vitest";
import { en } from "../i18n/en";
import { pt } from "../i18n/pt";
import { routeLongName, vehicleLabel } from "./labels";

describe("vehicleLabel", () => {
  it("monta o nome do ônibus no idioma da tela a partir do número no fim do id", () => {
    expect(vehicleLabel({ id: "bus-1", label: "Ônibus 1" }, pt)).toBe("Ônibus 1");
    expect(vehicleLabel({ id: "bus-1", label: "Ônibus 1" }, en)).toBe("Bus 1");
    expect(vehicleLabel({ id: "bus-2", label: "Ônibus 2" }, en)).toBe("Bus 2");
  });

  it("mantém o rótulo do contrato quando o id não termina em número", () => {
    expect(vehicleLabel({ id: "express", label: "Expresso" }, en)).toBe("Expresso");
    expect(vehicleLabel({ id: "bus-1a", label: "Reserva" }, pt)).toBe("Reserva");
  });
});

describe("routeLongName", () => {
  it("traduz a linha conhecida e usa o nome do contrato como reserva", () => {
    expect(routeLongName({ id: "L1", longName: "Terminal / Campus (circular)" }, pt)).toBe("Terminal / Campus (circular)");
    expect(routeLongName({ id: "L1", longName: "Terminal / Campus (circular)" }, en)).toBe("Terminal / Campus (loop)");
    expect(routeLongName({ id: "L9", longName: "Centro / Porto" }, en)).toBe("Centro / Porto");
  });
});
