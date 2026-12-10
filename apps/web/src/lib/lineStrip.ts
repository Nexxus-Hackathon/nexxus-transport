import type { Arrival, Stop } from "@app/contract";

/** Um ponto na tira da linha. `here` marca o ponto onde a tela está. */
export interface StripStop {
  id: string;
  name: string;
  here: boolean;
}

/** Um ônibus na tira: `at` vai de 0 (o primeiro ponto da tira) até o número de trechos (o ponto da tela). */
export interface StripBus {
  arrival: Arrival;
  at: number;
  /** O ônibus está mais longe do que a tira mostra e aparece encostado no começo dela. */
  beyond: boolean;
}

export interface LineStrip {
  stops: StripStop[];
  buses: StripBus[];
}

/**
 * Os pontos que vêm antes deste, até ele, e onde cada ônibus está nesse trecho. A distância sai dos minutos até o
 * ponto divididos pelos minutos de cada trecho: no protótipo os dois vêm da mesma simulação, então a tira e os
 * minutos da tela sempre concordam. Com uma posição de verdade no contrato, só esta conta muda.
 *
 * `span` é quantos trechos aparecem antes do ponto. A linha é circular, então os pontos dão a volta.
 */
export function lineStrip(stops: Stop[], stopId: string, arrivals: Arrival[], minutesBetweenStops: number, span = 4): LineStrip | null {
  const hereIndex = stops.findIndex((stop) => stop.id === stopId);
  if (hereIndex < 0 || stops.length < 2 || minutesBetweenStops <= 0) return null;

  const segments = Math.min(span, stops.length - 1);
  const shown: StripStop[] = [];
  for (let k = segments; k >= 0; k -= 1) {
    const stop = stops[(hereIndex - k + stops.length) % stops.length];
    shown.push({ id: stop.id, name: stop.name, here: k === 0 });
  }

  const buses = arrivals.map((arrival) => {
    const stopsAway = Math.max(0, arrival.etaMinutes) / minutesBetweenStops;
    const beyond = stopsAway > segments;
    return { arrival, at: beyond ? 0 : segments - stopsAway, beyond };
  });

  return { stops: shown, buses };
}
