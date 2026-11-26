import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { crowdLevel } from "@app/contract";
import type { Arrival, StopBoard } from "@app/contract";
import { api } from "../api";
import { useI18n } from "../i18n";
import { formatTime } from "../lib/format";
import { hashFor } from "../lib/route";
import { adviceText, boardSpeech } from "../lib/speech";
import { CrowdPeople } from "./CrowdPeople";
import { WeatherLine } from "./WeatherLine";

/** De quanto em quanto tempo a tela busca o quadro de novo. */
const REFRESH_MS = 5000;

/** Minutos até chegar, com o número grande e a unidade menor. */
function Eta({ minutes }: { minutes: number }) {
  const { t } = useI18n();
  if (minutes <= 0) return <span className="eta eta--now">{t.arriving}</span>;
  return (
    <span className="eta" aria-label={t.inMinutes(minutes)}>
      <span aria-hidden="true">{minutes}</span>
      <small aria-hidden="true">min</small>
    </span>
  );
}

/** De onde vem a lotação: contagem ao vivo, com a hora, ou simulação. */
function SourceNote({ arrival }: { arrival: Arrival }) {
  const { t, lang } = useI18n();
  const { source, updatedAt } = arrival.occupancy;
  if (source === "simulator") return <span className="source source--sim">{t.sourceSimulator}</span>;
  return <span className="source">{updatedAt ? t.liveCountAt(formatTime(updatedAt, lang, { seconds: true })) : t.sourceCamera}</span>;
}

/** O próximo ônibus em destaque: ocupa metade da tela, com o fundo tingido pela lotação. */
function NextArrival({ arrival, route }: { arrival: Arrival; route: StopBoard["route"] }) {
  const { t } = useI18n();
  const { occupancy } = arrival;
  const level = occupancy.stale ? "stale" : `level-${crowdLevel(occupancy.status)}`;
  return (
    <section className={`next next--${level}`} aria-label={t.nextBus}>
      <p className="next__kicker">{t.nextBus}</p>
      <div className="next__eta"><Eta minutes={arrival.etaMinutes} /></div>
      <p className="next__vehicle">
        {occupancy.vehicle.label} <span>{route.shortName} · {route.longName}</span>
      </p>
      <CrowdPeople occupancy={occupancy} large detail />
      <p className="next__source"><SourceNote arrival={arrival} /></p>
    </section>
  );
}

/** O ônibus seguinte, menor, ao lado do destaque. */
function LaterArrival({ arrival }: { arrival: Arrival }) {
  const { t } = useI18n();
  return (
    <section className="later" aria-label={t.thenBus}>
      <p className="later__kicker">{t.thenBus}</p>
      <div className="later__row">
        <p className="later__vehicle">{arrival.occupancy.vehicle.label}</p>
        <Eta minutes={arrival.etaMinutes} />
      </div>
      <CrowdPeople occupancy={arrival.occupancy} detail />
      <p className="later__source"><SourceNote arrival={arrival} /></p>
    </section>
  );
}

/**
 * Lê o quadro em voz alta com a voz do próprio navegador, sem serviço de fora. Some onde o navegador não fala.
 * Uma fala nova interrompe a anterior.
 */
function ListenButton({ board }: { board: StopBoard }) {
  const { t, lang } = useI18n();
  const [speaking, setSpeaking] = useState(false);
  const [canSpeak, setCanSpeak] = useState(false);
  useEffect(() => {
    setCanSpeak(typeof window !== "undefined" && "speechSynthesis" in window);
    return () => { if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel(); };
  }, []);
  if (!canSpeak) return null;

  const toggle = () => {
    const synth = window.speechSynthesis;
    synth.cancel();
    if (speaking) { setSpeaking(false); return; }
    const utterance = new SpeechSynthesisUtterance(boardSpeech(board, t));
    utterance.lang = lang === "pt" ? "pt-BR" : "en-US";
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    setSpeaking(true);
    synth.speak(utterance);
  };

  return (
    <button type="button" className="listen" aria-pressed={speaking} onClick={toggle}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9v6h4l5 4V5L7 9zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z" /></svg>
      {speaking ? t.listenStop : t.listen}
    </button>
  );
}

/**
 * Tela do ponto: o próximo ônibus em destaque, o seguinte ao lado e a sugestão de embarcar ou esperar.
 * Feita para ficar aberta em uma tela ou celular no ponto: letra grande, pouco texto, atualização sozinha,
 * lotação em pessoas e em palavras, e um botão que lê tudo em voz alta.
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
  const [next, later] = arrivals;
  const adviceLine = adviceText(advice, t);
  return (
    <section className="stop" aria-labelledby="stop-title">
      <div className="stop__grid">
        {next ? <NextArrival arrival={next} route={route} /> : <section className="next next--empty"><p className="notice">{t.noArrivals}</p></section>}

        <div className="stop__side">
          <header className="stop__head">
            <h2 id="stop-title" className="stop__name">{stop.name}</h2>
            <span className="stop__clock">{formatTime(generatedAt, lang)}</span>
            <p className="stop__route">{t.stopLine(route.shortName, route.longName)}</p>
          </header>

          {later && <LaterArrival arrival={later} />}

          {/* quem usa leitor de tela ouve a sugestão quando ela muda */}
          <div aria-live="polite">
            {adviceLine && <p className={`advice advice--${advice.kind}`}>{adviceLine}</p>}
          </div>
        </div>
      </div>

      <footer className="stop__foot">
        <ListenButton board={board.data} />
        <WeatherLine weather={weather} />
        <span>{t.boardUpdatedAt(formatTime(generatedAt, lang, { seconds: true }))}</span>
        <span>{t.prototypeNote}</span>
        {weather && <span>{t.weatherCredit}</span>}
      </footer>
    </section>
  );
}
