/** What a gang, a network or a chain of smugglers does, whoever is blamed. */
const ALWAYS = [
  "extorsion",
  "sicariato",
  "secuestro",
  "ataque_armado",
  "terrorismo",
  "trafico_drogas",
  "trafico_armas",
  "trata",
  "mineria_ilegal",
  "tala_ilegal",
  "contrabando",
  "lavado",
];

const NAMES_A_GROUP = `EXISTS (SELECT 1 FROM act_groups named JOIN groups ON groups.id = named.group_id
  WHERE named.act_id = acts.id AND NOT hidden)`;

/**
 * The acts that bear on organised crime. A robbery or a murder counts when it
 * was done with firearms or explosives, and any crime when the press names a
 * group. The rest is mostly theft, scams and violence at home.
 */
export const ORGANISED = `(acts.crime IN (${ALWAYS.map((c) => `'${c}'`).join(", ")})
  OR (acts.crime IN ('robo', 'homicidio') AND acts.arms IN ('fuego', 'explosivos'))
  OR ${NAMES_A_GROUP})`;
