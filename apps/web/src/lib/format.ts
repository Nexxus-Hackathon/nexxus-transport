import type { Lang } from "@app/contract";

const LOCALE: Record<Lang, string> = { pt: "pt-BR", en: "en-US" };

/** Data e hora curtas no idioma da tela. Sempre em UTC, para a mesma tela mostrar o mesmo em qualquer máquina. */
export function formatDateTime(iso: string, lang: Lang): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(LOCALE[lang], { dateStyle: "short", timeStyle: "short", timeZone: "UTC" }).format(date);
}

/**
 * Hora do dia, com segundos se pedido. Sem `timeZone`, vale o fuso do aparelho: é o que quem olha a tela do ponto
 * ou o painel espera ver.
 */
export function formatTime(iso: string, lang: Lang, options: { seconds?: boolean; timeZone?: string } = {}): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(LOCALE[lang], {
    hour: "2-digit",
    minute: "2-digit",
    second: options.seconds ? "2-digit" : undefined,
    hour12: false,
    timeZone: options.timeZone,
  }).format(date);
}

/** Número com no máximo uma casa decimal, no idioma da tela: 24,3 em português, 24.3 em inglês. */
export function formatNumber(value: number, lang: Lang): string {
  return new Intl.NumberFormat(LOCALE[lang], { maximumFractionDigits: 1 }).format(value);
}
