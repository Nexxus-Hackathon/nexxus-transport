import type { Lang } from "@app/contract";
import { useI18n } from "../i18n";

const LANGS: Lang[] = ["pt", "en"];

/** Troca entre português e inglês. Fica no cabeçalho do painel e no rodapé da tela do ponto. */
export function LangSwitch() {
  const { lang, setLang } = useI18n();
  return (
    <div className="lang" role="group" aria-label="Idioma / Language">
      {LANGS.map((code) => (
        <button
          key={code}
          type="button"
          className={`lang__option${code === lang ? " lang__option--active" : ""}`}
          aria-pressed={code === lang}
          onClick={() => setLang(code)}
        >
          {code.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
