import type { WeatherNow } from "@app/contract";
import { useI18n } from "../i18n";
import { formatNumber } from "../lib/format";
import type { Texts } from "../i18n/pt";
import type { Lang } from "@app/contract";

/** O clima em uma frase: temperatura, sensação e chuva na janela da medição. */
export function weatherText(weather: WeatherNow, t: Texts, lang: Lang): string {
  const parts = [t.temperature(formatNumber(weather.temperatureC, lang))];
  if (weather.feelsLikeC !== null) parts.push(t.feelsLike(formatNumber(weather.feelsLikeC, lang)));
  parts.push(
    weather.precipitationMm > 0
      ? t.rain(formatNumber(weather.precipitationMm, lang), weather.precipitationWindowMinutes)
      : t.noRain(weather.precipitationWindowMinutes),
  );
  return parts.join(", ");
}

export function WeatherLine({ weather }: { weather: WeatherNow | null }) {
  const { t, lang } = useI18n();
  return <span className="weather">{weather ? weatherText(weather, t, lang) : t.weatherNone}</span>;
}
