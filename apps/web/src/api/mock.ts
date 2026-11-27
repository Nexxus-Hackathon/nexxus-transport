import { exampleItems, newestFirst, parseCreateItem } from "@app/contract";
import type { Item } from "@app/contract";
import type { AppApi } from "./index";

/**
 * EXEMPLO DENTRO DO NAVEGADOR. Responde no formato do contrato sem API nenhuma: dá para fazer a tela inteira
 * antes de a API existir, e a tela continua abrindo se a API cair. O que for criado aqui some ao recarregar a página.
 */
let items: Item[] = exampleItems.map((item) => ({ ...item }));

/** Uma espera curta, para a tela mostrar o estado de carregando como mostrará com a API de verdade. */
const later = <T>(value: T): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(value), 150));

function valid<T>(parsed: T | string): T {
  if (typeof parsed === "string") throw new Error(parsed);
  return parsed;
}

export const mockApi: AppApi = {
  getHealth: () => later({ ok: true, data: "memory" }),
  getItems: () => later(newestFirst(items)),

  createItem: async (req) => {
    const { title, description } = valid(parseCreateItem(req));
    const item: Item = { id: crypto.randomUUID(), title, description: description ?? "", status: "open", createdAt: new Date().toISOString() };
    items = [...items, item];
    return later(item);
  },

  setItemStatus: async (id, status) => {
    const found = items.find((item) => item.id === id);
    if (!found) throw new Error(`Item ${id} not found.`);
    const updated = { ...found, status };
    items = items.map((item) => (item.id === id ? updated : item));
    return later(updated);
  },
};
