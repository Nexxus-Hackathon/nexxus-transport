/**
 * PONTO ÚNICO DE DADOS DO FRONT.
 * As telas só importam `api` daqui. Para trocar exemplo por dado real, basta VITE_API_MODE=http e VITE_API_URL
 * apontando para a API. Nenhum componente muda.
 */
import type { CreateItemRequest, Health, Item, ItemStatus } from "@app/contract";
import { httpApi } from "./http";
import { mockApi } from "./mock";

export interface AppApi {
  getHealth(): Promise<Health>;
  getItems(): Promise<Item[]>;
  createItem(req: CreateItemRequest): Promise<Item>;
  setItemStatus(id: string, status: ItemStatus): Promise<Item>;
}

export const API_MODE: "mock" | "http" = import.meta.env.VITE_API_MODE === "http" ? "http" : "mock";
export const api: AppApi = API_MODE === "http" ? httpApi : mockApi;
