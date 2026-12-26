import { HourStrip, type Lane } from "../parts/HourStrip.tsx";

/** The shares are the ones measured in docs/news.md, "Hours of the attacks". */
const LANES: Lane[] = [
  { name: "Transporte", from: 19, to: 23, share: "42 % de los ataques" },
  { name: "Negocios", from: 0, to: 4, share: "33 % de los ataques" },
  { name: "Otras personas", from: 20, to: 24, share: "36 % de los ataques" },
];

/** When attacks concentrate. */
export function WatchTimes() {
  return (
    <HourStrip lanes={LANES}>
      Son horas de todo el país: ataques de 2026 con hora exacta en las
      noticias. Si fuera igual a toda hora, cuatro horas tendrían el 17 %.
    </HourStrip>
  );
}
