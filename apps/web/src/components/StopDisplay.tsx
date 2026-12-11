import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { crowdLevel, exampleSimulation } from "@app/contract";
import type { Arrival, StopBoard } from "@app/contract";
import { api } from "../api";
import { useI18n } from "../i18n";
import { formatTime } from "../lib/format";
import { keptBoardRemaining } from "../lib/keptBoard";
import { lineStrip } from "../lib/lineStrip";
import { routeLongName, vehicleLabel } from "../lib/labels";
import { hashFor } from "../lib/route";
import { adviceText, boardSpeech } from "../lib/speech";
import { CrowdPeople } from "./CrowdPeople";
import { LangSwitch } from "./LangSwitch";
import { LineStripView } from "./LineStripView";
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

/** De onde vem a lotação: contagem ao vivo, última contagem quando atrasada, ou simulação. */
function SourceNote({ arrival }: { arrival: Arrival }) {
  const { t, lang } = useI18n();
  const { source, updatedAt, stale } = arrival.occupancy;
  if (source === "simulator") return <span className="source source--sim">{t.sourceSimulator}</span>;
  if (!updatedAt) return <span className="source">{t.sourceCamera}</span>;
  const time = formatTime(updatedAt, lang, { seconds: true });
  return <span className="source">{stale ? t.lastCountAt(time) : t.liveCountAt(time)}</span>;
}

/** O próximo ônibus em destaque: um bloco inteiro na cor da lotação, com o nível escrito e as pessoas desenhadas. */
function NextArrival({ arrival }: { arrival: Arrival }) {
  const { t } = useI18n();
  const { occupancy } = arrival;
  const level = occupancy.stale ? "stale" : `level-${crowdLevel(occupancy.status)}`;
  return (
    <section className={`next next--${level}`} aria-label={t.nextBus}>
      <div className="next__top">
        <p className="next__kicker">{t.nextBus}</p>
        <p className="next__vehicle">{vehicleLabel(occupancy.vehicle, t)}</p>
      </div>
      <div className="next__eta"><Eta minutes={arrival.etaMinutes} /></div>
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
        <p className="later__vehicle">{vehicleLabel(arrival.occupancy.vehicle, t)}</p>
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
  const network = useQuery({ queryKey: ["network"], queryFn: api.getNetwork, staleTime: Infinity });
  const [tick, setTick] = useState(0);
  // quadro mantido: a última atualização falhou, mas há um quadro anterior para mostrar
  const kept = board.isError && board.data !== undefined;

  useEffect(() => {
    if (!kept) return;
    const remaining = keptBoardRemaining(board.dataUpdatedAt, Date.now());
    if (remaining === 0) return;
    // as tentativas que falham não redesenham a tela: sem este relógio, o quadro mantido passaria do prazo sem sair.
    // `tick` está nas dependências para o relógio ser armado de novo se disparar um instante antes da hora
    const timer = setTimeout(() => setTick((n) => n + 1), remaining);
    return () => clearTimeout(timer);
  }, [kept, board.dataUpdatedAt, tick]);

  if (board.isPending) return <p className="notice">{t.loading}</p>;
  const expired = kept && keptBoardRemaining(board.dataUpdatedAt, Date.now()) === 0;
  if (!board.data || expired) {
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
  const updatedTime = formatTime(generatedAt, lang, { seconds: true });
  const strip = network.data ? lineStrip(network.data.stops, stop.id, arrivals, exampleSimulation.minutesBetweenStops) : null;
  return (
    <section className={`stop${later ? "" : " stop--single"}`} aria-labelledby="stop-title">
      {kept && <p className="stop__notice" role="status">{t.boardKeptNotice(updatedTime)}</p>}

      <header className="stop__head">
        <span className="stop__line" aria-hidden="true">{route.shortName}</span>
        <div className="stop__title">
          <h1 id="stop-title" className="stop__name">{stop.name}</h1>
          <p className="stop__route">{t.stopLine(route.shortName, routeLongName(route, t))}</p>
        </div>
        <span className="stop__clock">{formatTime(generatedAt, lang)}</span>
      </header>

      {next ? <NextArrival arrival={next} /> : <section className="next next--empty"><p className="next__none">{t.noArrivals}</p></section>}
      {later && <LaterArrival arrival={later} />}

      <div className={`decision${adviceLine ? ` decision--${advice.kind}` : " decision--none"}`}>
        {/* quem usa leitor de tela ouve a sugestão quando ela muda */}
        <div className="decision__text" aria-live="polite">
          {adviceLine && <p>{adviceLine}</p>}
        </div>
        <ListenButton board={board.data} />
      </div>

      {strip && <LineStripView strip={strip} />}

      <footer className="stop__foot">
        <WeatherLine weather={weather} />
        <span>{t.boardUpdatedAt(updatedTime)}</span>
        <span>{t.prototypeNote}</span>
        {weather && <span>{t.weatherCredit}</span>}
        <span className="stop__tools">
          <a className="link" href={hashFor({ name: "panel" })}>{t.backToPanel}</a>
          <LangSwitch />
        </span>
      </footer>
    </section>
  );
}
