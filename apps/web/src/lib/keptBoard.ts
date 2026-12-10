/**
 * QUADRO MANTIDO. Quando a atualização da tela do ponto falha, o último quadro continua na tela por um tempo
 * limitado: os minutos de chegada ficam congelados e, passado o limite, já não valem.
 */

/** Por quanto tempo o último quadro continua na tela depois de uma atualização que falhou. */
export const KEEP_BOARD_MS = 2 * 60_000;

/**
 * Quanto falta, em milissegundos, para o quadro mantido sair da tela; zero quando o prazo acabou.
 * O prazo conta da última atualização que funcionou, não da hora em que o quadro foi gerado nem da última falha.
 * Relógio que voltou para antes dessa atualização não estica o prazo: sem saber a idade do quadro, ele sai.
 */
export function keptBoardRemaining(lastSuccessMs: number, nowMs: number): number {
  const age = nowMs - lastSuccessMs;
  if (age < 0) return 0;
  return Math.max(0, KEEP_BOARD_MS - age);
}
