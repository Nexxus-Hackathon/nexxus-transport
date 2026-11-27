import assert from "node:assert/strict";
import { test } from "node:test";
import { MINUTE, openMeteoSample, rig } from "./testing";
import { WeatherService, parseOpenMeteo, weatherFromEnv } from "./weather";

test("Clima fora do ar não derruba nada", async () => {
  for (const fetchJson of [
    async () => {
      throw new Error("rede fora do ar");
    },
    async () => ({ error: true, reason: "Invalid" }),
    async () => "texto",
    // nunca responde e ignora o cancelamento: o tempo máximo ainda vale
    () => new Promise<unknown>(() => undefined),
  ]) {
    const api = rig({ fetchJson });
    assert.deepEqual(await api.weatherRoute.now(), { now: null });
    assert.equal((await api.stops.board("terminal")).weather, null);
    assert.equal((await api.vehicles.list()).length, 2);
  }
});

test("Clima fora do ar não derruba nada: vale a última leitura boa por até uma hora", async () => {
  let fail = false;
  let calls = 0;
  let nowMs = 0;
  const weather = new WeatherService({
    enabled: true,
    latitude: -22.86,
    longitude: -47.22,
    now: () => nowMs,
    fetchJson: async () => {
      calls++;
      if (fail) throw new Error("rede fora do ar");
      return openMeteoSample;
    },
  });

  assert.equal((await weather.current())?.temperatureC, 24.3);
  // dentro de dez minutos reaproveita a leitura, sem buscar de novo
  nowMs += 9 * MINUTE;
  await weather.current();
  assert.equal(calls, 1);

  // a busca seguinte falha: fica a leitura anterior
  fail = true;
  nowMs += 2 * MINUTE;
  assert.equal((await weather.current())?.temperatureC, 24.3);
  assert.equal(calls, 2);

  // logo depois de uma falha não tenta de novo: responde na hora com a reserva
  nowMs += 30_000;
  assert.equal((await weather.current())?.temperatureC, 24.3);
  assert.equal(calls, 2);

  // velha demais para servir de reserva
  nowMs += 60 * MINUTE;
  assert.equal(await weather.current(), null);
  assert.equal(calls, 3);

  // voltou: a leitura nova vale e as falhas ficam para trás
  fail = false;
  nowMs += 2 * MINUTE;
  assert.equal((await weather.current())?.temperatureC, 24.3);
  assert.equal(calls, 4);
});

test("Clima fora do ar não derruba nada: pedidos simultâneos fazem uma busca só", async () => {
  let calls = 0;
  const weather = new WeatherService({
    enabled: true,
    latitude: 0,
    longitude: 0,
    fetchJson: async () => {
      calls++;
      return openMeteoSample;
    },
  });
  const answers = await Promise.all([weather.current(), weather.current(), weather.current()]);
  assert.equal(calls, 1);
  assert.equal(answers.every((answer) => answer?.precipitationMm === 0.4), true);
});

test("clima: lê o formato do Open-Meteo e recusa o que não reconhece", () => {
  assert.deepEqual(parseOpenMeteo(openMeteoSample), {
    at: new Date(openMeteoSample.current.time * 1000).toISOString(),
    temperatureC: 24.3,
    feelsLikeC: 26.1,
    precipitationMm: 0.4,
    precipitationWindowMinutes: 15,
  });
  // sensação térmica é opcional; a janela da chuva vem de `interval`
  const short = parseOpenMeteo({ current: { time: 1795570200, interval: 3600, temperature_2m: 20, precipitation: 0 } });
  assert.equal(short?.feelsLikeC, null);
  assert.equal(short?.precipitationWindowMinutes, 60);

  for (const raw of [null, [], {}, { current: null }, { current: { time: "2026-12-03T18:00", temperature_2m: 20, precipitation: 0 } }, { current: { time: 1, temperature_2m: "20", precipitation: 0 } }, { current: { time: 1, temperature_2m: 20 } }]) {
    assert.equal(parseOpenMeteo(raw), null, JSON.stringify(raw));
  }
});

test("clima: desligado não busca nada, e o endereço leva o lugar configurado", async () => {
  const off = new WeatherService({
    enabled: false,
    latitude: 0,
    longitude: 0,
    fetchJson: async () => {
      throw new Error("não deveria buscar");
    },
  });
  assert.equal(await off.current(), null);

  const url = new URL(weatherFromEnv({ WEATHER_LATITUDE: "-23.5", WEATHER_LONGITUDE: "-46.6" }).url);
  assert.equal(url.hostname, "api.open-meteo.com");
  assert.equal(url.searchParams.get("latitude"), "-23.5");
  assert.equal(url.searchParams.get("longitude"), "-46.6");
  assert.equal(url.searchParams.get("current"), "temperature_2m,apparent_temperature,precipitation");
  assert.equal(url.searchParams.get("timeformat"), "unixtime");

  // variável vazia vale como não definida: fica o lugar padrão, não a coordenada 0,0
  const fallbackUrl = new URL(weatherFromEnv({ WEATHER_LATITUDE: "", WEATHER_LONGITUDE: " " }).url);
  assert.equal(fallbackUrl.searchParams.get("latitude"), "-22.8583");
  assert.equal(fallbackUrl.searchParams.get("longitude"), "-47.22");

  // WEATHER=off ou coordenada inválida desligam, em vez de buscar um lugar errado
  assert.equal(await weatherFromEnv({ WEATHER: "off" }).current(), null);
  assert.equal(await weatherFromEnv({ WEATHER_LATITUDE: "norte" }).current(), null);
});
