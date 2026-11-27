import type { Health, Item } from "@app/contract";
import type { AppApi } from "./index";

const BASE = (import.meta.env.VITE_API_URL ?? "/api").replace(/\/$/, "");

/** Erro de uma chamada à API, com o status e a mensagem que ela mandou. */
export class ApiRequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(BASE + path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    // a API manda { statusCode, message }; se vier outra coisa (um 502 do proxy, por exemplo), fica o status
    const message = await res.json().then((e: { message?: unknown }) => e.message, () => undefined);
    throw new ApiRequestError(res.status, typeof message === "string" ? message : `API answered ${res.status} on ${path}`);
  }
  return (await res.json()) as T;
}

/** Chamadas reais. Uma função por rota do contrato. */
export const httpApi: AppApi = {
  getHealth: () => request<Health>("/health"),
  getItems: () => request<Item[]>("/items"),
  createItem: (req) => request<Item>("/items", "POST", req),
  setItemStatus: (id, status) => request<Item>(`/items/${encodeURIComponent(id)}`, "PATCH", { status }),
};
