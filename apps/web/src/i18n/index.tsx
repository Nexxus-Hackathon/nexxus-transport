import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import type { Lang } from "@app/contract";
import { initialLang } from "../lib/lang";
import { en } from "./en";
import { pt } from "./pt";
import type { Texts } from "./pt";

const TEXTS: Record<Lang, Texts> = { pt, en };
const STORAGE_KEY = "lang";

interface I18n {
  lang: Lang;
  t: Texts;
  setLang(lang: Lang): void;
}

const I18nContext = createContext<I18n | null>(null);

/** Lê a escolha guardada; navegador que bloqueia o armazenamento (modo privado, moldura isolada) só não lembra. */
function stored(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => initialLang(stored(), navigator.language));

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // sem armazenamento: vale só para esta visita
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang === "pt" ? "pt-BR" : "en";
  }, [lang]);

  const value = useMemo(() => ({ lang, t: TEXTS[lang], setLang }), [lang, setLang]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/** Textos (`t`), idioma atual e como trocá-lo. */
export function useI18n(): I18n {
  const value = useContext(I18nContext);
  if (!value) throw new Error("useI18n needs an I18nProvider above it");
  return value;
}
