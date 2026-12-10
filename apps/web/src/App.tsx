import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { API_MODE, api } from "./api";
import { OperatorPanel } from "./components/OperatorPanel";
import { StopDisplay } from "./components/StopDisplay";
import { LangSwitch } from "./components/LangSwitch";
import { useI18n } from "./i18n";
import { parseHash } from "./lib/route";
import type { Screen } from "./lib/route";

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

/** A tela aberta, lida do endereço da página. Trocar o endereço troca a tela, sem recarregar. */
function useScreen(): Screen {
  const [screen, setScreen] = useState<Screen>(() => parseHash(window.location.hash));
  useEffect(() => {
    const onChange = () => setScreen(parseHash(window.location.hash));
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return screen;
}

export function App() {
  const { t } = useI18n();
  const screen = useScreen();

  // A tela do ponto é uma placa pública: ocupa a tela inteira, sem o cabeçalho de quem opera a demo.
  if (screen.name === "stop") {
    return (
      <main className="app app--stop">
        <StopDisplay key={screen.stopId} stopId={screen.stopId} />
      </main>
    );
  }

  return (
    <div className="app">
      <header className="app__header">
        <div>
          <h1 className="app__title">{t.appName}</h1>
          <p className="app__tagline">{t.tagline}</p>
        </div>
        <div className="app__tools">
          <StatusBadge />
          <LangSwitch />
        </div>
      </header>

      <main className="app__main">
        <OperatorPanel />
      </main>
    </div>
  );
}
