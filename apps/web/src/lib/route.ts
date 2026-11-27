/**
 * ENDEREÇO DA TELA. O que está aberto fica no endereço da página (depois do #), para a demo, o vídeo e a página do
 * projeto apontarem direto para a tela certa: `#/painel` é o painel da operadora e `#/ponto/<id>` é a tela de um ponto.
 */
export type Screen = { name: "panel" } | { name: "stop"; stopId: string };

/** Lê o trecho depois do #. O que não for reconhecido cai no painel. */
export function parseHash(hash: string): Screen {
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  if (parts[0] === "ponto" && parts[1]) {
    try {
      return { name: "stop", stopId: decodeURIComponent(parts[1]) };
    } catch {
      // endereço com % solto: não é um ponto válido
      return { name: "panel" };
    }
  }
  return { name: "panel" };
}

export function hashFor(screen: Screen): string {
  return screen.name === "stop" ? `#/ponto/${encodeURIComponent(screen.stopId)}` : "#/painel";
}
