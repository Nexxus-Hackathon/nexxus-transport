import type { Route, Vehicle } from "@app/contract";
import type { Texts } from "../i18n/pt";

/** Extrai o número no fim do identificador do veículo (ex.: "bus-1" vira 1) e formata no idioma da tela. */
export function vehicleLabel(vehicle: Pick<Vehicle, "id" | "label">, t: Texts): string {
  const match = /(\d+)$/.exec(vehicle.id);
  if (!match) return vehicle.label;
  return t.busName(Number(match[1]));
}

/** Nome longo da linha no idioma da tela, usando o do contrato como reserva quando não há entrada. */
export function routeLongName(route: Pick<Route, "id" | "longName">, t: Texts): string {
  return Object.hasOwn(t.routeNames, route.id) ? t.routeNames[route.id] : route.longName;
}
