import { crowdLevel } from "@app/contract";
import type { Arrival, Lang, StopBoard } from "@app/contract";
import { en } from "../i18n/en";
import { pt } from "../i18n/pt";
import type { Texts } from "../i18n/pt";
import { vehicleLabel } from "./labels";

const TEXTS: Record<Lang, Texts> = { pt, en };

/**
 * TEXTO DO SMS. O que a pessoa receberia ao consultar um ponto por mensagem, para quem não tem plano de dados.
 * Cabe em uma mensagem comum: no máximo 160 caracteres e só letras sem acento, que qualquer celular mostra.
 * O protótipo não envia SMS: a tela mostra este texto como simulação.
 */
export const SMS_MAX_LENGTH = 160;

const WORDS = {
  pt: {
    levels: ["com lugares", "poucos lugares", "so em pe", "lotado"],
    stale: "sem dado recente",
    arriving: "chegando",
    inMinutes: (minutes: number) => `em ${minutes} min`,
    none: "sem onibus a caminho.",
    wait: (minutes: number) => `Se puder, espere ${minutes} min a mais.`,
  },
  en: {
    levels: ["seats available", "few seats", "standing only", "full"],
    stale: "no recent data",
    arriving: "arriving",
    inMinutes: (minutes: number) => `in ${minutes} min`,
    none: "no bus on the way.",
    wait: (minutes: number) => `If you can, wait ${minutes} more min.`,
  },
} as const;

/** Tira acentos e troca o que sobrar fora do básico por espaço: "Ônibus" vira "Onibus". */
export function plainText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\x20-\x7e]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function arrivalText(arrival: Arrival, lang: Lang): string {
  const words = WORDS[lang];
  const when = arrival.etaMinutes <= 0 ? words.arriving : words.inMinutes(arrival.etaMinutes);
  const level = arrival.occupancy.stale ? words.stale : words.levels[crowdLevel(arrival.occupancy.status)];
  const label = vehicleLabel(arrival.occupancy.vehicle, TEXTS[lang]);
  return `${plainText(label)} ${when}, ${level}.`;
}

export function smsText(board: StopBoard, lang: Lang): string {
  const words = WORDS[lang];
  // nome de ponto comprido é cortado, para sobrar espaço para o que importa
  const place = `${plainText(board.route.shortName).slice(0, 8)} ${plainText(board.stop.name).slice(0, 30)}:`;
  const parts = board.arrivals.length ? board.arrivals.map((arrival) => arrivalText(arrival, lang)) : [words.none];
  if (board.advice.kind === "wait") parts.push(words.wait(board.advice.extraMinutes));

  // se ainda assim passar do limite, sai primeiro a sugestão e depois o segundo ônibus
  let text = [place, ...parts].join(" ");
  while (text.length > SMS_MAX_LENGTH && parts.length > 1) {
    parts.pop();
    text = [place, ...parts].join(" ");
  }
  return text.slice(0, SMS_MAX_LENGTH);
}
