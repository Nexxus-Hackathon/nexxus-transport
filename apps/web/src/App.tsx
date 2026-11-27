import { useQuery } from "@tanstack/react-query";
import type { Lang } from "@app/contract";
import { API_MODE, api } from "./api";
import { ItemsPanel } from "./components/ItemsPanel";
import { useI18n } from "./i18n";

const LANGS: Lang[] = ["pt", "en"];

/** Diz de onde a tela está tirando os dados: é a primeira coisa a olhar quando algo parece errado na demo. */
function StatusBadge() {
  const { t } = useI18n();
  const health = useQuery({ queryKey: ["health"], queryFn: api.getHealth, refetchInterval: 30_000 });

  if (API_MODE === "mock") return <span className="badge">{t.modeMock}</span>;
  if (health.isError) return <span className="badge badge--bad" role="status">{t.healthDown}</span>;
  if (!health.data) return <span className="badge">{t.modeHttp}</span>;
  return (
    <span className="badge badge--ok" role="status">
      {t.modeHttp} · {health.data.data === "postgres" ? t.storePostgres : t.storeMemory}
    </span>
  );
}

export function App() {
  const { t, lang, setLang } = useI18n();

  return (
    <div className="app">
      <header className="app__header">
        <div>
          <h1 className="app__title">{t.appName}</h1>
          <p className="app__tagline">{t.tagline}</p>
        </div>
        <div className="app__tools">
          <StatusBadge />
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
        </div>
      </header>

      <main className="app__main">
        <ItemsPanel />
      </main>
    </div>
  );
}
