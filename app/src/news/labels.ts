import type {
  CRIMES,
  OUTCOMES,
  People,
  PEOPLE,
  ROLES,
  TARGETS,
} from "./incidents.ts";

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

/** How far the press says a case got. No news of an arrest is not proof of none. */
export const STATE_NAMES = {
  abierto: "Sin capturas en la prensa",
  captura: "Con capturas",
  condena: "Con condena",
};

/** What a story says a group did in an act. None of them is proof of guilt. */
export const ROLE_NAMES: Record<(typeof ROLES)[number], string> = {
  autor: "autor según la nota",
  presunto_autor: "presunto autor",
  victima: "víctima",
  rival: "rival",
  mencionado: "mencionado",
};

const PEOPLE_NAMES: Record<(typeof PEOPLE)[number], [string, string]> = {
  muertos: ["muerto", "muertos"],
  heridos: ["herido", "heridos"],
  detenidos: ["detenido", "detenidos"],
  cabecillas: ["presunto cabecilla", "presuntos cabecillas"],
  profugos: ["prófugo", "prófugos"],
  menores: ["menor de edad señalado", "menores de edad señalados"],
  agentes: ["agente del Estado señalado", "agentes del Estado señalados"],
};

/** "3 detenidos, 1 presunto cabecilla" */
export const peopleText = (people: People): string =>
  (Object.keys(PEOPLE_NAMES) as (keyof typeof PEOPLE_NAMES)[])
    .flatMap((p) => {
      const n = people[p];
      return n ? `${n} ${PEOPLE_NAMES[p][n === 1 ? 0 : 1]}` : [];
    })
    .join(", ");
