import { crowdLevel } from "@app/contract";
import type { LineStrip } from "../lib/lineStrip";
import { useI18n } from "../i18n";
import { vehicleLabel } from "../lib/labels";

/**
 * A tira da linha, como o diagrama pintado dentro do ônibus: os pontos antes deste, até ele, e cada ônibus no
 * caminho, pintado pela lotação. Quem usa leitor de tela já ouve os minutos e a lotação no quadro, então a tira
 * diz só a ordem dos pontos.
 */
export function LineStripView({ strip }: { strip: LineStrip }) {
  const { t } = useI18n();
  const segments = strip.stops.length - 1;
  const left = (at: number) => `${(at / segments) * 100}%`;

  return (
    <section className="strip" aria-label={t.stripTitle}>
      <p className="strip__title">{t.stripTitle}</p>
      <div className="strip__track">
        <div className="strip__rail" aria-hidden="true" />
        {strip.buses.map(({ arrival, at, beyond }, index) => {
          const { occupancy } = arrival;
          const level = occupancy.stale ? "stale" : `level-${crowdLevel(occupancy.status)}`;
          return (
            <span
              key={occupancy.vehicle.id}
              className={`strip__bus strip__bus--${level} strip__bus--row-${index}${beyond ? " strip__bus--beyond" : ""}`}
              style={{ left: left(at) }}
              aria-hidden="true"
            >
              {vehicleLabel(occupancy.vehicle, t)}
              {beyond && ` · ${t.stripBeyond}`}
            </span>
          );
        })}
        <ol className="strip__stops">
          {strip.stops.map((stop, index) => (
            <li key={stop.id} className={`strip__stop${stop.here ? " strip__stop--here" : ""}`} style={{ left: left(index) }}>
              <span className="strip__dot" aria-hidden="true" />
              <span className="strip__name">{stop.name}</span>
              {stop.here && <span className="strip__here">{t.stripHere}</span>}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
