import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  resolve: {
    // O front lê o contrato direto do fonte: mudou um tipo, a tela já enxerga, sem build no meio.
    alias: { "@app/contract": fileURLToPath(new URL("../../packages/contract/src/index.ts", import.meta.url)) },
  },
  server: {
    port: 5173,
    host: true,
    proxy: { "/api": process.env.API_PROXY ?? "http://localhost:3000" },
    // Dentro do Docker em Windows e macOS o aviso de arquivo alterado não chega; VITE_POLL=1 liga a checagem periódica.
    watch: process.env.VITE_POLL ? { usePolling: true, interval: 300 } : undefined,
  },
});
