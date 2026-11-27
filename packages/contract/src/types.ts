/**
 * CONTRATO: o formato de tudo que passa entre o front e a API.
 *
 * É a primeira coisa a combinar no hackathon. Com ele fechado, quem faz o front trabalha em cima do exemplo
 * (mock.ts) e quem faz a API responde no mesmo formato, sem um esperar o outro.
 *
 * `Item` é só um exemplo para o template rodar de ponta a ponta: troque pelo que o desafio pedir.
 */

export type Lang = "pt" | "en";

export type ItemStatus = "open" | "done";

export interface Item {
  id: string;
  title: string;
  description: string;
  status: ItemStatus;
  /** Data e hora em ISO 8601 (UTC). */
  createdAt: string;
}

/** Corpo de POST /items. */
export interface CreateItemRequest {
  title: string;
  description?: string;
}

/** Corpo de PATCH /items/:id. */
export interface UpdateItemRequest {
  status: ItemStatus;
}

/** Resposta de GET /health. Diz de onde vêm os dados, para a tela e o deploy saberem o que está no ar. */
export interface Health {
  ok: true;
  /** Onde a API guarda os dados. */
  data: "memory" | "postgres";
}

/** Formato de erro de todas as rotas (é o que o NestJS devolve nas exceções HTTP). */
export interface ApiError {
  statusCode: number;
  message: string;
}
