import type { Item, Lang } from "@app/contract";

const LOCALE: Record<Lang, string> = { pt: "pt-BR", en: "en-US" };

/** Data e hora curtas no idioma da tela. Sempre em UTC, para a mesma tela mostrar o mesmo em qualquer máquina. */
export function formatDateTime(iso: string, lang: Lang): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(LOCALE[lang], { dateStyle: "short", timeStyle: "short", timeZone: "UTC" }).format(date);
}

/** Quantos itens estão em aberto e quantos existem. */
export function countOpen(items: Item[]): { open: number; total: number } {
  return { open: items.filter((item) => item.status === "open").length, total: items.length };
}
