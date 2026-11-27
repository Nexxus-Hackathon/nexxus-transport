import type { Lang } from "@app/contract";

/** Idioma da primeira tela: a escolha guardada, se houver; senão o do navegador (português ou, para o resto, inglês). */
export function initialLang(stored: string | null, browser: string | undefined): Lang {
  if (stored === "pt" || stored === "en") return stored;
  return browser?.toLowerCase().startsWith("pt") ? "pt" : "en";
}
