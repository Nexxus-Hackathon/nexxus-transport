import type { Item } from "./types";

/** Itens do mais novo para o mais antigo: a ordem em que a API e o exemplo devolvem a lista. */
export function newestFirst(items: Item[]): Item[] {
  return [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
