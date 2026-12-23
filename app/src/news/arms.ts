import { fold } from "./places.ts";

/** Explosives first: an attack that uses them often has gunshots too. */
const ARMS = {
  explosivos: /dinamit|explosi|granada|emulsi/,
  fuego:
    /armas? de fuego|pistol|revolver|fusil|escopet|ametrallad|carabin|\buzi\b|municion|dispar|a tiros|\b(balas?|balazos?|balacera)\b|acribill|abri(o|eron) fuego/,
  blanca: /armas? blanca|cuchill|punzo|navaja|machete|apunal/,
};
export type Arms = keyof typeof ARMS;

/** The arms an act used, or that were seized in it. */
export function armsOf(weapon: string | null, method: string | null) {
  // The weapon a story names says more than how it tells the attack.
  for (const told of [weapon, method].map((t) => fold(t ?? "")))
    for (const [arms, words] of Object.entries(ARMS))
      if (words.test(told)) return arms as Arms;
  return null;
}
