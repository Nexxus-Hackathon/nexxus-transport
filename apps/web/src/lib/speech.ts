import { crowdLevel } from "@app/contract";
import type { Advice, StopBoard } from "@app/contract";
import type { Texts } from "../i18n/pt";
import { vehicleLabel } from "./labels";

/** A sugestão em palavras, ou nada quando falta dado para sugerir. */
export function adviceText(advice: Advice, t: Texts): string | null {
  if (advice.kind === "wait") return t.adviceWait(advice.extraMinutes);
  if (advice.kind === "board") return t.adviceBoard;
  return null;
}

/**
 * O quadro do ponto como uma fala curta, para quem não enxerga a tela: o ponto, cada ônibus com quando chega e
 * quão cheio vem, e a sugestão. Usa os mesmos textos da tela, no idioma escolhido.
 */
export function boardSpeech(board: StopBoard, t: Texts): string {
  const parts = [`${board.stop.name}.`];
  if (board.arrivals.length === 0) parts.push(t.noArrivals);
  for (const { occupancy, etaMinutes } of board.arrivals) {
    const when = etaMinutes <= 0 ? t.arriving : t.inMinutes(etaMinutes);
    const level = occupancy.stale ? t.levelStale : t.levels[crowdLevel(occupancy.status)];
    parts.push(t.speechArrival(vehicleLabel(occupancy.vehicle, t), when, level));
  }
  const advice = adviceText(board.advice, t);
  if (advice) parts.push(advice);
  return parts.join(" ");
}
