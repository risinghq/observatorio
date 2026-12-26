import type { Database } from "bun:sqlite";

import type { MOTIVES, PERIODS, THREATS, VEHICLES } from "./attacks.ts";
import type { SETTINGS, SHIFTS, Victim } from "./scenes.ts";

type AttackDetail = {
  amount: number | null;
  currency: "soles" | "dolares" | null;
  period: (typeof PERIODS)[number] | null;
  attackers: number | null;
  vehicle: (typeof VEHICLES)[number] | null;
  motive: (typeof MOTIVES)[number] | null;
};
type SceneDetail = {
  /** 0 to 23. */
  hour: number | null;
  shift: (typeof SHIFTS)[number] | null;
  setting: (typeof SETTINGS)[number] | null;
};
/** What the press tells of one attack. A field it does not tell is null. */
export type ActDetail = AttackDetail &
  SceneDetail & {
    threats: (typeof THREATS)[number][];
    victims: Victim[];
    /** The transport companies attacked: only these are named. */
    companies: string[];
  };

const NO_ATTACK: AttackDetail = {
  amount: null,
  currency: null,
  period: null,
  attackers: null,
  vehicle: null,
  motive: null,
};
const NO_SCENE: SceneDetail = { hour: null, shift: null, setting: null };

/** An act whose stories changed has `stories` null until it is read again. */
export function actDetail(db: Database, act: number): ActDetail {
  const attack = db
    .query<AttackDetail, [number]>(
      `SELECT amount, currency, period, attackers, vehicle, motive
       FROM attacks WHERE act_id = ? AND stories IS NOT NULL`,
    )
    .get(act);
  const threats = db
    .query<{ threat: ActDetail["threats"][number] }, [number]>(
      "SELECT threat FROM threats WHERE act_id = ? ORDER BY threat",
    )
    .all(act);

  const scene = db
    .query<SceneDetail, [number]>(
      `SELECT hour, shift, setting FROM scenes
       WHERE act_id = ? AND stories IS NOT NULL`,
    )
    .get(act);
  const victims = db
    .query<Victim, [number]>(
      "SELECT harm, sex, age, trade FROM victims WHERE act_id = ?",
    )
    .all(act);
  const companies = db
    .query<{ name: string }, [number]>(
      `SELECT DISTINCT name FROM act_companies JOIN acts ON acts.id = act_id
       WHERE act_id = ? AND target = 'transporte' ORDER BY name`,
    )
    .all(act);

  return {
    ...(attack ?? NO_ATTACK),
    ...(scene ?? NO_SCENE),
    threats: attack ? threats.map((t) => t.threat) : [],
    victims: scene ? victims : [],
    companies: companies.map((c) => c.name),
  };
}
