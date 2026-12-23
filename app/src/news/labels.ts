import type { CRIMES, OUTCOMES, ROLES, TARGETS } from "./incidents.ts";

export const TARGET_NAMES: Record<(typeof TARGETS)[number], string> = {
  transporte: "Transporte",
  comercio: "Comercio",
  construccion: "Construcción",
  mineria: "Minería",
  educacion: "Educación",
  espectaculos: "Espectáculos",
  autoridad: "Autoridades",
  policia: "Policía",
  particular: "Particulares",
  otro: "Otro rubro",
};

export const CRIME_NAMES: Record<(typeof CRIMES)[number], string> = {
  extorsion: "Extorsión",
  sicariato: "Sicariato",
  homicidio: "Homicidio",
  robo: "Robo",
  secuestro: "Secuestro",
  trafico_drogas: "Tráfico de drogas",
  trafico_armas: "Tráfico de armas",
  trata: "Trata de personas",
  mineria_ilegal: "Minería ilegal",
  tala_ilegal: "Tala ilegal",
  contrabando: "Contrabando",
  lavado: "Lavado de activos",
  estafa: "Estafa",
  violencia_sexual: "Violencia sexual",
  otro: "Otro delito",
};

export const OUTCOME_NAMES: Record<(typeof OUTCOMES)[number], string> = {
  ataque: "Ataque",
  captura: "Captura",
  incautacion: "Incautación",
  condena: "Condena",
  investigacion: "Investigación",
  otro: "Otro hecho",
};

/** What a story says a group did in an act. None of them is proof of guilt. */
export const ROLE_NAMES: Record<(typeof ROLES)[number], string> = {
  autor: "autor según la nota",
  presunto_autor: "presunto autor",
  victima: "víctima",
  rival: "rival",
  mencionado: "mencionado",
};
