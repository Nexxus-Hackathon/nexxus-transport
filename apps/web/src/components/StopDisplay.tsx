import { useQuery } from "@tanstack/react-query";
import type { Advice, Arrival } from "@app/contract";
import { api } from "../api";
import { useI18n } from "../i18n";
import { formatTime } from "../lib/format";
import { hashFor } from "../lib/route";
import { OccupancyBar } from "./OccupancyBar";
import { WeatherLine } from "./WeatherLine";

/** De quanto em quanto tempo a tela busca o quadro de novo. */
const REFRESH_MS = 5000;

function ArrivalCard({ arrival }: { arrival: Arrival }) {
  const { t } = useI18n();
  const { occupancy, etaMinutes } = arrival;
  return (
    <li className="arrival">
      <div className="arrival__when">{etaMinutes <= 0 ? t.arriving : t.inMinutes(etaMinutes)}</div>
      <div className="arrival__what">
        <span className="arrival__vehicle">
          {occupancy.vehicle.label}
          {occupancy.source === "simulator" && <span className="arrival__source"> · {t.sourceSimulator}</span>}
        </span>
        <OccupancyBar occupancy={occupancy} large />
      </div>
    </li>
  );
}

function AdviceBanner({ advice }: { advice: Advice }) {
  const { t } = useI18n();
  if (advice.kind === "none") return null;
  return (
    <p className={`advice advice--${advice.kind}`}>
      {advice.kind === "wait" ? t.adviceWait(advice.extraMinutes) : t.adviceBoard}
    </p>
  );
}

/**
 * Tela do ponto: os dois próximos ônibus, com os minutos que faltam e a lotação, e a sugestão de embarcar ou esperar.
 * Feita para ficar aberta em uma tela ou celular no ponto: letra grande, pouco texto, atualização sozinha.
 */
export function StopDisplay({ stopId }: { stopId: string }) {
  const { t, lang } = useI18n();
  const board = useQuery({ queryKey: ["board", stopId], queryFn: () => api.getStopBoard(stopId), refetchInterval: REFRESH_MS });

  if (board.isPending) return <p className="notice">{t.loading}</p>;
  if (board.isError) {
    return (
      <section className="panel">
        <p className="notice notice--bad" role="alert">
          {t.boardError}{" "}
          <button className="link" type="button" onClick={() => board.refetch()}>{t.retry}</button>
        </p>
        <p className="notice"><a className="link" href={hashFor({ name: "panel" })}>{t.backToPanel}</a></p>
      </section>
    );
  }

  const { stop, route, arrivals, advice, weather, generatedAt } = board.data;
  return (
    <section className="stop" aria-labelledby="stop-title">
      <header className="stop__head">
        <h2 id="stop-title" className="stop__name">{stop.name}</h2>
        <p className="stop__route">{t.stopLine(route.shortName, route.longName)}</p>
      </header>

      {arrivals.length === 0 ? (
        <p className="notice">{t.noArrivals}</p>
      ) : (
        <ol className="stop__arrivals">
          {arrivals.map((arrival) => <ArrivalCard key={arrival.occupancy.vehicle.id} arrival={arrival} />)}
        </ol>
      )}

      {/* quem usa leitor de tela ouve a sugestão quando ela muda */}
      <div aria-live="polite"><AdviceBanner advice={advice} /></div>

      <footer className="stop__foot">
        <WeatherLine weather={weather} />
        <span>{t.boardUpdatedAt(formatTime(generatedAt, lang, { seconds: true }))}</span>
        <span>{t.prototypeNote}</span>
        {weather && <span>{t.weatherCredit}</span>}
      </footer>
    </section>
  );
}
