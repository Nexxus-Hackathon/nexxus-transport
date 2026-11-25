import type { Network } from "../types";

/**
 * DADOS DE EXEMPLO. Uma linha fictícia, com seis pontos em circuito e dois ônibus. É o que o front mostra no modo
 * mock e o que a API usa enquanto não há cadastro de linhas de verdade.
 *
 * Os lugares e a capacidade são números de exemplo para um ônibus urbano comum. A variável VEHICLE_CAPACITY da
 * API troca esses números sem mexer aqui.
 */
export const network: Network = {
  route: { id: "L1", shortName: "L1", longName: "Terminal / Campus (circular)" },
  stops: [
    { id: "terminal", name: "Terminal" },
    { id: "praca", name: "Praça Central" },
    { id: "hospital", name: "Hospital" },
    { id: "escola", name: "Escola Técnica" },
    { id: "bairro", name: "Bairro Novo" },
    { id: "campus", name: "Campus" },
  ],
  vehicles: [
    { id: "bus-1", label: "Ônibus 1", routeId: "L1", seats: 36, capacity: 70 },
    { id: "bus-2", label: "Ônibus 2", routeId: "L1", seats: 36, capacity: 70 },
  ],
};

/** Como cada ônibus se comporta na simulação da demo. */
export interface SimulatedBehavior {
  /**
   * Onde o ônibus está no começo do roteiro, em pontos percorridos desde o primeiro: 5.25 é um quarto do caminho
   * depois do sexto ponto, voltando para o primeiro.
   */
  startPosition: number;
  /** Fração da capacidade ocupada depois de passar por cada ponto, na ordem do trajeto. */
  loadProfile: number[];
}

/**
 * No começo do roteiro o Ônibus 1 está a 3 minutos do Terminal e o Ônibus 2 a 8. O Ônibus 1 anda mais cheio, para
 * a tela do ponto ter o que sugerir mesmo sem contador ligado.
 */
export const simulation: { minutesBetweenStops: number; vehicles: Record<string, SimulatedBehavior> } = {
  minutesBetweenStops: 4,
  vehicles: {
    "bus-1": { startPosition: 5.25, loadProfile: [0.35, 0.6, 0.85, 0.9, 0.55, 0.3] },
    "bus-2": { startPosition: 4, loadProfile: [0.15, 0.25, 0.35, 0.3, 0.2, 0.1] },
  },
};
