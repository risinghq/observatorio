import type { Backing, GroupRef } from "./acts-query.ts";
import type { Arms } from "./arms.ts";
import type { MOTIVES, PERIODS, THREATS, VEHICLES } from "./attacks.ts";
import type {
  CRIMES,
  OUTCOMES,
  People,
  PEOPLE,
  ROLES,
  TARGETS,
} from "./incidents.ts";
import type { HARMS, SETTINGS, SHIFTS, TRADES } from "./scenes.ts";

export const TRADE_NAMES: Record<(typeof TRADES)[number], string> = {
  chofer: "Chofer de transporte",
  mototaxista: "Mototaxista",
  taxista: "Taxista",
  cobrador: "Cobrador de transporte",
  comerciante: "Comerciante",
  empresario: "Empresario",
  construccion: "Trabajador de construcción",
  minero: "Minero",
  agricultor: "Agricultor",
  vigilante: "Vigilante",
  policia: "Policía",
  autoridad: "Autoridad o funcionario",
  dirigente: "Dirigente",
  abogado: "Abogado",
  docente: "Docente",
  estudiante: "Estudiante",
  artista: "Artista",
  empleado: "Otro empleado",
  otro: "Otro oficio",
};

export const SHIFT_NAMES: Record<(typeof SHIFTS)[number], string> = {
  madrugada: "Madrugada",
  mañana: "Mañana",
  tarde: "Tarde",
  noche: "Noche",
};

export const SETTING_NAMES: Record<(typeof SETTINGS)[number], string> = {
  "via publica": "En la calle, a pie",
  vehiculo: "En un vehículo",
  paradero: "Paradero o terminal",
  negocio: "Negocio, mercado u oficina",
  "bar o restaurante": "Bar, restaurante o discoteca",
  vivienda: "Vivienda",
  obra: "Obra de construcción",
  colegio: "Colegio",
  campo: "Campo o descampado",
  otro: "Otro lugar",
};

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
  ataque_armado: "Ataque armado o explosivo",
  trafico_armas: "Armas ilegales",
  trata: "Trata de personas",
  mineria_ilegal: "Minería ilegal",
  tala_ilegal: "Tala ilegal",
  contrabando: "Contrabando",
  lavado: "Lavado de activos",
  estafa: "Estafa y falsificación",
  corrupcion: "Corrupción",
  terrorismo: "Terrorismo",
  violencia_sexual: "Violencia sexual",
  violencia_familiar: "Violencia familiar",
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

export const ARMS_NAMES: Record<Arms, string> = {
  fuego: "Armas de fuego",
  explosivos: "Explosivos",
  blanca: "Armas blancas",
};

/** An extortion backed by one of these and not by the other. */
export const WAY_NAMES = {
  explosivos: "Con explosivos, sin disparos",
  disparos: "Con disparos, sin explosivos",
};

export const MOTIVE_NAMES: Record<(typeof MOTIVES)[number], string> = {
  extorsion: "Cobro de cupos",
  bandas: "Pelea entre bandas",
  venganza: "Venganza o ajuste de cuentas",
  deuda: "Deuda",
  robo: "Robo",
  pareja: "Celos o fin de una relación",
  pelea: "Discusión del momento",
  familia: "Conflicto familiar",
  gremio: "Sindicato u obra",
  tierras: "Tierras o mina",
  otro: "Otro motivo",
};

export const VEHICLE_NAMES: Record<(typeof VEHICLES)[number], string> = {
  moto: "En moto",
  mototaxi: "En mototaxi",
  auto: "En auto o camioneta",
  "a pie": "A pie",
};

/** How many took part in the attack itself. */
export const ATTACKERS_NAMES = {
  1: "Un atacante",
  2: "Dos atacantes",
  3: "Tres o más atacantes",
};

export const THREAT_NAMES: Record<(typeof THREATS)[number], string> = {
  mensaje: "Mensajes",
  llamada: "Llamadas",
  nota: "Nota o panfleto",
  explosivo: "Explosivo",
  disparos: "Disparos",
  incendio: "Incendio",
  "en persona": "Amenaza en persona",
};

/** Said of a man, and of a woman or a person whose sex is not told. */
export const HARM_NAMES: Record<
  (typeof HARMS)[number],
  [man: string, person: string]
> = {
  muerto: ["muerto", "muerta"],
  herido: ["herido", "herida"],
  amenazado: ["amenazado", "amenazada"],
  secuestrado: ["secuestrado", "secuestrada"],
  ileso: ["ileso", "ilesa"],
};

export const DEMAND_NAMES: Record<(typeof PERIODS)[number], string> = {
  unico: "Un solo pago",
  diario: "Pago diario",
  semanal: "Pago semanal",
  mensual: "Pago mensual",
};

export const BACKING_NAMES: Record<Backing, string> = {
  oficial: "Una entidad del Estado",
  varios: "Dos o más medios",
  uno: "Un solo medio",
};

/** "presunto autor (un solo medio)": the claim an analyst must check first. */
export const roleText = ({ role, backing }: GroupRef): string =>
  ((ROLE_NAMES as Record<string, string>)[role] ?? role) +
  (/autor$/.test(role) && backing === "uno" ? " (un solo medio)" : "");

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
