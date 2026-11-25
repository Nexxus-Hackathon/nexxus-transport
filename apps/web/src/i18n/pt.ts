/** Textos da interface em português. É a forma de referência: en.ts precisa ter as mesmas chaves. */
export const pt = {
  appName: "Lotação dos ônibus",
  tagline: "Quantas pessoas cada ônibus leva, do contador a bordo até o ponto e a operadora.",
  modeMock: "Dados de exemplo",
  modeHttp: "API",
  healthDown: "API fora do ar",
  storeMemory: "dados em memória",
  storePostgres: "PostgreSQL",
  loading: "Carregando",
  retry: "Tentar de novo",

  // Os quatro níveis de lotação que as telas mostram, do mais vazio ao mais cheio.
  levels: ["Com lugares", "Poucos lugares", "Só em pé", "Lotado"],
  levelStale: "Sem dado recente",
  levelOf: (level: number) => `nível ${level} de 4`,
  sourceCamera: "Contador a bordo",
  sourceSimulator: "Simulado",

  vehiclesTitle: "Ônibus agora",
  vehiclesError: "Não foi possível carregar os ônibus.",
  onboardOf: (onboard: number, capacity: number) => `${onboard} de ${capacity} pessoas`,
  percentAndSeats: (percent: number, seats: number) => `${percent}% da capacidade · ${seats} lugares sentados`,
  lastCountAt: (time: string) => `Última contagem às ${time}`,
  staleWarning: "O contador parou de enviar. O número pode estar desatualizado.",
  simulatedNote: "Sem contador: a lotação vem da simulação da demo.",

  stopsTitle: "Telas dos pontos",
  stopsHint: "Cada ponto tem um endereço próprio, para abrir em uma tela ou em um celular no ponto.",

  weatherTitle: "Clima agora",
  weatherNone: "Clima indisponível no momento.",
  temperature: (celsius: string) => `${celsius} °C`,
  feelsLike: (celsius: string) => `sensação de ${celsius} °C`,
  rain: (mm: string, minutes: number) => `chuva de ${mm} mm nos últimos ${minutes} min`,
  noRain: (minutes: number) => `sem chuva nos últimos ${minutes} min`,
  weatherCredit: "Clima: Open-Meteo.com",

  countsTitle: "Contagens recebidas",
  countsEmpty: "Nenhuma contagem ainda. O contador a bordo envia para POST /api/counts.",
  countsError: "Não foi possível carregar as contagens.",
  colTime: "Hora",
  colVehicle: "Ônibus",
  colBoarded: "Entraram",
  colAlighted: "Saíram",
  colReceived: "Chegou à API",
  colWeather: "Clima",
  receivedLate: (minutes: number) => `${minutes} min depois (sem internet)`,
  receivedOnTime: "na hora",

  smsTitle: "SMS (simulação)",
  smsHint: "O texto que a pessoa receberia ao consultar o ponto por mensagem, sem plano de dados. O protótipo não envia SMS.",
  smsStop: "Ponto",
  smsLength: (length: number, max: number) => `${length} de ${max} caracteres`,

  feedTitle: "Dados abertos",
  feedHint: "A mesma lotação sai no padrão GTFS-Realtime, que aplicativos de transporte já leem.",
  feedJson: "Ver o feed em JSON",
  feedProto: "Feed em Protocol Buffers",
  feedMock: "No modo de exemplo não há feed: quem o serve é a API.",

  stopLine: (shortName: string, longName: string) => `Linha ${shortName} · ${longName}`,
  arriving: "Chegando",
  inMinutes: (minutes: number) => `${minutes} min`,
  noArrivals: "Nenhum ônibus a caminho.",
  adviceWait: (minutes: number) => `Se puder, espere o próximo: chega ${minutes} min depois e tem lugares.`,
  adviceBoard: "Pode embarcar no primeiro ônibus.",
  boardError: "Não foi possível carregar este ponto.",
  boardUpdatedAt: (time: string) => `Atualizado às ${time}`,
  prototypeNote: "Protótipo: os minutos de chegada são simulados.",
  backToPanel: "Painel da operadora",
};

export type Texts = typeof pt;
