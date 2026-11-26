import { crowdLevel } from "@app/contract";
import type { VehicleOccupancy } from "@app/contract";
import { useI18n } from "../i18n";
import { occupancyLabel } from "./OccupancyBar";

const PEOPLE = [0, 1, 2, 3];

/** Uma pessoa desenhada: cabeça e corpo. */
function Person({ on }: { on: boolean }) {
  return (
    <svg className={`crowd__person${on ? " crowd__person--on" : ""}`} viewBox="0 0 20 40" aria-hidden="true">
      <circle cx="10" cy="6" r="5" />
      <path d="M3 15a7 7 0 0 1 14 0v11h-3v14H6V26H3z" />
    </svg>
  );
}

/**
 * Lotação como quatro pessoas, com "x de 4" e o nível escritos ao lado e, se pedido, quantos estão a bordo.
 * Quem não distingue cores conta as pessoas ou lê o texto; quem usa leitor de tela ouve o nível.
 */
export function CrowdPeople({ occupancy, large = false, detail = false }: { occupancy: VehicleOccupancy; large?: boolean; detail?: boolean }) {
  const { t } = useI18n();
  const level = occupancy.stale ? null : crowdLevel(occupancy.status);
  const label = occupancyLabel(occupancy, t);
  const heading = level === null ? label : `${t.crowdOf(level + 1)} · ${label}`;

  return (
    <div className={`crowd crowd--${level === null ? "stale" : `level-${level}`}${large ? " crowd--large" : ""}`}>
      <span className="crowd__people" aria-hidden="true">
        {PEOPLE.map((person) => <Person key={person} on={level !== null && person <= level} />)}
      </span>
      <span className="crowd__text">
        <span className="crowd__label">{heading}</span>
        {detail && !occupancy.stale && <span className="crowd__detail">{t.onboardSeats(occupancy.onboard, occupancy.vehicle.seats)}</span>}
      </span>
    </div>
  );
}
