/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** `http` = busca na API · qualquer outro valor = exemplo dentro do navegador. */
  readonly VITE_API_MODE?: string;
  /** Endereço da API vista pelo navegador. Padrão: /api. */
  readonly VITE_API_URL?: string;
}
