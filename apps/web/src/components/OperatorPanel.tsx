import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { StoredCount, VehicleOccupancy } from "@app/contract";
import { API_BASE, API_MODE, api } from "../api";
import { useI18n } from "../i18n";
import { formatNumber, formatTime } from "../lib/format";
import { routeLongName, vehicleLabel } from "../lib/labels";
import { hashFor } from "../lib/route";
import { SMS_MAX_LENGTH, smsText } from "../lib/sms";
import { OccupancyBar } from "./OccupancyBar";
import { WeatherLine, weatherText } from "./WeatherLine";

const REFRESH_MS = 5000;
const COUNTS_SHOWN = 20;

function VehicleCard({ occupancy }: { occupancy: VehicleOccupancy }) {
  const { t, lang } = useI18n();
  const { vehicle, onboard, percent, source, updatedAt, stale } = occupancy;
  return (
    <li className="vehicle">
      <div className="vehicle__head">
        <span className="vehicle__label">{vehicleLabel(vehicle, t)}</span>
        <span className={`badge${source === "camera" ? " badge--ok" : ""}`}>{source === "camera" ? t.sourceCamera : t.sourceSimulator}</span>
      </div>
      <p className="vehicle__onboard">{t.onboardOf(onboard, vehicle.capacity)}</p>
      <OccupancyBar occupancy={occupancy} />
      <p className="vehicle__meta">{t.percentAndSeats(percent, vehicle.seats)}</p>
      {source === "simulator" && <p className="vehicle__meta">{t.simulatedNote}</p>}
      {updatedAt && <p className="vehicle__meta">{t.lastCountAt(formatTime(updatedAt, lang, { seconds: true }))}</p>}
      {stale && <p className="vehicle__meta vehicle__meta--bad" role="status">{t.staleWarning}</p>}
    </li>
  );
}

/** Quanto tempo a contagem levou para chegar à API. Mais de um minuto é o contador esvaziando a fila sem internet. */
function arrivalDelay(count: StoredCount): number {
  return Math.round((Date.parse(count.receivedAt) - Date.parse(count.at)) / 60_000);
}

/** Contagem que chegou há pouco: a linha aparece destacada por alguns segundos, para a chegada ser vista. */
const FRESH_MS = 8000;
function isFresh(count: StoredCount, now: number): boolean {
  return now - Date.parse(count.receivedAt) < FRESH_MS;
}

function CountsTable({ counts, labels }: { counts: StoredCount[]; labels: Map<string, string> }) {
  const { t, lang } = useI18n();
  const now = Date.now();
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th scope="col">{t.colTime}</th>
            <th scope="col">{t.colVehicle}</th>
            <th scope="col" className="table__number">{t.colBoarded}</th>
            <th scope="col" className="table__number">{t.colAlighted}</th>
            <th scope="col">{t.colReceived}</th>
            <th scope="col">{t.colWeather}</th>
          </tr>
        </thead>
        <tbody>
          {counts.map((count) => {
            const delay = arrivalDelay(count);
            return (
              <tr key={`${count.vehicleId}/${count.id}`} className={isFresh(count, now) ? "table__row--new" : undefined}>
                <td className="table__short">{formatTime(count.at, lang, { seconds: true })}</td>
                <td className="table__short">{labels.get(count.vehicleId) ?? count.vehicleId}</td>
                <td className="table__number">{count.boarded}</td>
                <td className="table__number">{count.alighted}</td>
                <td>{delay >= 1 ? t.receivedLate(delay) : t.receivedOnTime}</td>
                <td className="table__short" title={count.weather ? weatherText(count.weather, t, lang) : undefined}>
                  {count.weather ? t.temperature(formatNumber(count.weather.temperatureC, lang)) : "·"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** O texto do SMS de um ponto, com o seletor do ponto e a contagem de caracteres. */
function SmsPreview({ stops }: { stops: { id: string; name: string }[] }) {
  const { t, lang } = useI18n();
  const [stopId, setStopId] = useState(stops[0]?.id ?? "");
  const board = useQuery({ queryKey: ["board", stopId], queryFn: () => api.getStopBoard(stopId), refetchInterval: REFRESH_MS, enabled: stopId !== "" });
  const text = board.data ? smsText(board.data, lang) : "";

  return (
    <>
      <label className="form__field">
        <span className="form__label">{t.smsStop}</span>
        <select className="form__input" value={stopId} onChange={(e) => setStopId(e.target.value)}>
          {stops.map((stop) => <option key={stop.id} value={stop.id}>{stop.name}</option>)}
        </select>
      </label>
      {text && (
        <>
          <p className="sms">{text}</p>
          <p className="panel__note">{t.smsLength(text.length, SMS_MAX_LENGTH)}</p>
        </>
      )}
    </>
  );
}

/**
 * Painel da operadora: a lotação de cada ônibus agora, o clima, as contagens que chegaram do contador, o texto do
 * SMS e o endereço do feed aberto. É também a tela de onde a demo parte para as telas dos pontos.
 */
export function OperatorPanel() {
  const { t } = useI18n();
  const network = useQuery({ queryKey: ["network"], queryFn: api.getNetwork });
  const vehicles = useQuery({ queryKey: ["vehicles"], queryFn: api.getVehicles, refetchInterval: REFRESH_MS });
  const counts = useQuery({ queryKey: ["counts"], queryFn: () => api.getCounts(COUNTS_SHOWN), refetchInterval: REFRESH_MS });
  const weather = useQuery({ queryKey: ["weather"], queryFn: api.getWeather, refetchInterval: 5 * 60_000 });

  const stops = network.data?.stops ?? [];
  const labels = new Map(network.data?.vehicles.map((vehicle) => [vehicle.id, vehicleLabel(vehicle, t)]));
  const feedUrl = `${API_BASE}/gtfs-rt/vehicle-positions`;

  return (
    <div className="board-grid">
      <div className="board-grid__main">
        <section className="panel" aria-labelledby="vehicles-title">
          <div className="panel__head">
            <h2 id="vehicles-title" className="panel__title">{t.vehiclesTitle}</h2>
            {network.data && <span className="panel__note">{t.stopLine(network.data.route.shortName, routeLongName(network.data.route, t))}</span>}
          </div>
          {vehicles.isPending && <p className="notice">{t.loading}</p>}
          {vehicles.isError && (
            <p className="notice notice--bad" role="alert">
              {t.vehiclesError}{" "}
              <button className="link" type="button" onClick={() => vehicles.refetch()}>{t.retry}</button>
            </p>
          )}
          <ul className="vehicles">
            {vehicles.data?.map((occupancy) => <VehicleCard key={occupancy.vehicle.id} occupancy={occupancy} />)}
          </ul>
        </section>

        <section className="panel" aria-labelledby="counts-title">
          <div className="panel__head">
            <h2 id="counts-title" className="panel__title">{t.countsTitle}</h2>
          </div>
          {counts.isPending && <p className="notice">{t.loading}</p>}
          {counts.isError && (
            <p className="notice notice--bad" role="alert">
              {t.countsError}{" "}
              <button className="link" type="button" onClick={() => counts.refetch()}>{t.retry}</button>
            </p>
          )}
          {counts.data?.length === 0 && <p className="notice">{t.countsEmpty}</p>}
          {counts.data && counts.data.length > 0 && <CountsTable counts={counts.data} labels={labels} />}
        </section>
      </div>

      <div className="board-grid__side">
        <section className="panel" aria-labelledby="stops-title">
          <div className="panel__head">
            <h2 id="stops-title" className="panel__title">{t.stopsTitle}</h2>
          </div>
          <p className="panel__note">{t.stopsHint}</p>
          <ul className="chips">
            {stops.map((stop) => (
              <li key={stop.id}><a className="chip" href={hashFor({ name: "stop", stopId: stop.id })}>{stop.name}</a></li>
            ))}
          </ul>
        </section>

        <section className="panel" aria-labelledby="weather-title">
          <div className="panel__head">
            <h2 id="weather-title" className="panel__title">{t.weatherTitle}</h2>
            {weather.data?.now && <span className="panel__note">{t.weatherCredit}</span>}
          </div>
          {weather.isPending ? <p className="notice">{t.loading}</p> : <p><WeatherLine weather={weather.data?.now ?? null} /></p>}
        </section>

        <section className="panel" aria-labelledby="sms-title">
          <div className="panel__head">
            <h2 id="sms-title" className="panel__title">{t.smsTitle}</h2>
          </div>
          <p className="panel__note">{t.smsHint}</p>
          {stops.length > 0 && <SmsPreview stops={stops} />}
        </section>

        <section className="panel" aria-labelledby="feed-title">
          <div className="panel__head">
            <h2 id="feed-title" className="panel__title">{t.feedTitle}</h2>
          </div>
          <p className="panel__note">{t.feedHint}</p>
          {API_MODE === "http" ? (
            <ul className="chips">
              <li><a className="chip" href={`${feedUrl}?format=json`} target="_blank" rel="noreferrer">{t.feedJson}</a></li>
              <li><a className="chip" href={feedUrl}>{t.feedProto}</a></li>
            </ul>
          ) : (
            <p className="notice">{t.feedMock}</p>
          )}
        </section>
      </div>
    </div>
  );
}
