import { crowdLevel } from "@app/contract";
import type { VehicleOccupancy } from "@app/contract";
import { useI18n } from "../i18n";
import type { Texts } from "../i18n/pt";

const SEGMENTS = [0, 1, 2, 3];

/** O nível de lotação em palavras, ou o aviso de que o contador parou de enviar. */
export function occupancyLabel(occupancy: VehicleOccupancy, t: Texts): string {
  return occupancy.stale ? t.levelStale : t.levels[crowdLevel(occupancy.status)];
}

/**
 * Lotação em uma barra de quatro segmentos com o nível escrito ao lado. Quem não distingue as cores lê o texto ou
 * conta os segmentos preenchidos; quem usa leitor de tela ouve o nível.
 */
export function OccupancyBar({ occupancy, large = false }: { occupancy: VehicleOccupancy; large?: boolean }) {
  const { t } = useI18n();
  const level = occupancy.stale ? null : crowdLevel(occupancy.status);
  const label = occupancyLabel(occupancy, t);
  const spoken = level === null ? label : `${label}, ${t.levelOf(level + 1)}`;

  return (
    <div className={`occupancy occupancy--${level === null ? "stale" : `level-${level}`}${large ? " occupancy--large" : ""}`} role="img" aria-label={spoken}>
      <span className="occupancy__bar" aria-hidden="true">
        {SEGMENTS.map((segment) => (
          <span key={segment} className={`occupancy__segment${level !== null && segment <= level ? " occupancy__segment--on" : ""}`} />
        ))}
      </span>
      <span className="occupancy__label">{label}</span>
    </div>
  );
}
