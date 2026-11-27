import type { CreateItemRequest, UpdateItemRequest } from "./types";

/**
 * Validação dos corpos de pedido. Fica no contrato para a API e o exemplo do navegador recusarem as mesmas coisas.
 * Cada função devolve o pedido limpo ou um texto dizendo o que está errado.
 */

export const LIMITS = { title: 120, description: 1000 } as const;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function parseCreateItem(body: unknown): CreateItemRequest | string {
  if (!isObject(body)) return "Body must be a JSON object.";
  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (!title) return "title is required.";
  if (title.length > LIMITS.title) return `title must have at most ${LIMITS.title} characters.`;
  if (body.description !== undefined && typeof body.description !== "string") return "description must be text.";
  const description = (body.description ?? "").trim();
  if (description.length > LIMITS.description) return `description must have at most ${LIMITS.description} characters.`;
  return { title, description };
}

export function parseUpdateItem(body: unknown): UpdateItemRequest | string {
  if (!isObject(body)) return "Body must be a JSON object.";
  if (body.status !== "open" && body.status !== "done") return 'status must be "open" or "done".';
  return { status: body.status };
}
