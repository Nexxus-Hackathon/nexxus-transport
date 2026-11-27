import type { Item } from "../types";

/**
 * DADOS DE EXEMPLO. São o que o front mostra no modo mock, o que a API em memória carrega ao subir e o que
 * POST /api/dev/seed grava no banco. Troque por dados que contem a história da demo.
 */
export const items: Item[] = [
  {
    id: "00000000-0000-4000-8000-000000000001",
    title: "Fechar o contrato",
    description: "Combinar os formatos em packages/contract antes de escrever tela ou rota.",
    status: "done",
    createdAt: "2026-01-01T12:00:00.000Z",
  },
  {
    id: "00000000-0000-4000-8000-000000000002",
    title: "Trocar o exemplo por dado real",
    description: "A API passa a responder de verdade nas mesmas rotas; o front não muda.",
    status: "open",
    createdAt: "2026-01-01T13:00:00.000Z",
  },
  {
    id: "00000000-0000-4000-8000-000000000003",
    title: "Ensaiar a demo",
    description: "No ambiente público, com o roteiro cronometrado, antes do congelamento.",
    status: "open",
    createdAt: "2026-01-01T14:00:00.000Z",
  },
];
