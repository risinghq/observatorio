// Spanish names of catalog codes, shown in the web and written in the
// spreadsheet export. A caller shows the code itself when it is missing here.

export const DOMAIN_NAMES: Record<string, string> = {
  "crimen-organizado": "Crimen organizado",
  "el-nino": "El Niño",
};

export const TYPE_NAMES: Record<string, string> = {
  organization: "Organización",
  person: "Persona",
  company: "Empresa",
  place: "Lugar",
  typology: "Tipología",
  event: "Hecho",
  extorsion: "Extorsión",
  homicidio: "Homicidio",
  incautacion: "Incautación",
  alerta: "Alerta",
  emergencia: "Emergencia",
};

export const EDGE_TYPE_NAMES: Record<string, string> = {
  LEADS: "Dirige",
  MEMBER_OF: "Integra",
  OPERATES_IN: "Opera en",
  EXECUTES: "Ejecuta",
  PARTICIPATES_IN: "Participa en",
  EMITS: "Emite",
  AFFECTS: "Afecta",
  RESPONDS_TO: "Atiende",
};

export const CONFIDENCE_NAMES: Record<string, string> = {
  judicial: "Judicial",
  investigacion: "Investigación",
  prensa: "Prensa",
  hipotesis: "Hipótesis",
  oficial: "Oficial",
  tecnica: "Técnica",
};
