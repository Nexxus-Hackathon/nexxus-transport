import type { CountBatchRequest, CountEvent, ResetRequest } from "./types";

/**
 * Validação dos pedidos. Fica no contrato para a API e o exemplo do navegador recusarem as mesmas coisas.
 * Cada função devolve o pedido limpo ou um texto dizendo o que está errado.
 */

export const LIMITS = {
  /** Eventos em um POST /counts. A fila do contador manda em lotes quando a internet volta. */
  eventsPerBatch: 500,
  /** Embarques ou desembarques em um evento. Acima disso é erro de leitura, não gente. */
  peoplePerEvent: 200,
  idLength: 64,
  countsPageDefault: 50,
  countsPageMax: 500,
} as const;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

const isId = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0 && v.trim().length <= LIMITS.idLength;

const isPeople = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= LIMITS.peoplePerEvent;

function parseCountEvent(raw: unknown, index: number): CountEvent | string {
  const where = `events[${index}]`;
  if (!isObject(raw)) return `${where} must be an object.`;
  if (!isId(raw.id)) return `${where}.id is required (text, at most ${LIMITS.idLength} characters).`;
  if (typeof raw.at !== "string" || Number.isNaN(Date.parse(raw.at))) return `${where}.at must be an ISO 8601 date.`;
  if (!isPeople(raw.boarded)) return `${where}.boarded must be a whole number from 0 to ${LIMITS.peoplePerEvent}.`;
  if (!isPeople(raw.alighted)) return `${where}.alighted must be a whole number from 0 to ${LIMITS.peoplePerEvent}.`;
  return { id: raw.id.trim(), at: new Date(raw.at).toISOString(), boarded: raw.boarded, alighted: raw.alighted };
}

export function parseCountBatch(body: unknown): CountBatchRequest | string {
  if (!isObject(body)) return "Body must be a JSON object.";
  if (!isId(body.vehicleId)) return "vehicleId is required.";
  if (!Array.isArray(body.events) || body.events.length === 0) return "events must be a list with at least one event.";
  if (body.events.length > LIMITS.eventsPerBatch) return `events must have at most ${LIMITS.eventsPerBatch} items.`;

  const events: CountEvent[] = [];
  for (const [index, raw] of body.events.entries()) {
    const event = parseCountEvent(raw, index);
    if (typeof event === "string") return event;
    events.push(event);
  }
  return { vehicleId: body.vehicleId.trim(), events };
}

/** O corpo de POST /dev/reset é opcional: sem corpo, o relógio da simulação segue andando. */
export function parseReset(body: unknown): ResetRequest | string {
  if (body === undefined || body === null) return {};
  if (!isObject(body)) return "Body must be a JSON object.";
  if (body.freeze !== undefined && typeof body.freeze !== "boolean") return "freeze must be true or false.";
  return { freeze: body.freeze === true };
}

/** Quantas contagens GET /counts devolve: o pedido, dentro dos limites, ou o padrão. */
export function parseCountsLimit(raw: unknown): number | string {
  if (raw === undefined || raw === "") return LIMITS.countsPageDefault;
  const limit = Number(raw);
  if (!Number.isInteger(limit) || limit < 1 || limit > LIMITS.countsPageMax) {
    return `limit must be a whole number from 1 to ${LIMITS.countsPageMax}.`;
  }
  return limit;
}
