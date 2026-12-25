import { tmpdir } from "node:os";

import { type Ask, modelReader } from "./ask.ts";
import { Budget } from "./budget.ts";
import { claude } from "./claude.ts";
import { codex } from "./codex.ts";
import { dateChecked } from "./date-check.ts";
import { devin } from "./devin.ts";
import type { Reader } from "./incidents.ts";
import {
  CLAUDE_MODELS,
  CODEX_MODELS,
  DEVIN_MODELS,
  type Models,
} from "./models.ts";

/** The options every script that asks a model takes, for `parseArgs`. */
export const MODEL_OPTIONS = {
  claude: { type: "string", default: "claude" },
  /** A Claude Code config folder. Repeat it to share the work. */
  account: { type: "string", multiple: true, default: [] as string[] },
  codex: { type: "string", default: "codex" },
  /** A Codex home. With one, Codex does all the work. */
  "codex-account": { type: "string", multiple: true, default: [] as string[] },
  devin: { type: "string", default: "devin" },
  /** A Devin data folder. With one and no Codex home, Devin does all the work. */
  "devin-account": { type: "string", multiple: true, default: [] as string[] },
  /** A Devin data folder that is asked about the attacks before the rest. */
  "attack-devin-account": {
    type: "string",
    multiple: true,
    default: [] as string[],
  },
  /** A Codex home that checks another provider's dates and recalled killings. */
  "date-check-account": {
    type: "string",
    multiple: true,
    default: [] as string[],
  },
} as const;

type Choice = {
  claude: string;
  account: string[];
  codex: string;
  "codex-account": string[];
  devin: string;
  "devin-account": string[];
  "attack-devin-account": string[];
  "date-check-account": string[];
};

type Connection = { ask: Ask; models: Models; budget: Budget };

/** Reads the stories, and has Codex check the dates when an account is given. */
export function readerFor(
  ask: Ask,
  choice: Choice,
  log: (line: string) => void = console.log,
): Reader {
  const read = modelReader(ask);
  const checker = checkerFor(choice);
  return checker
    ? dateChecked(read, checker.ask, checker.models.plain, log)
    : read;
}

/** The Codex account that only checks, when one is given. */
export function checkerFor(choice: Choice): Connection | null {
  const accounts = choice["date-check-account"];
  if (!accounts.length) return null;
  const budget = new Budget(accounts);
  return { ask: codex(choice.codex, budget), models: CODEX_MODELS, budget };
}

/** Who is asked about the attacks, in order: the free accounts, then `main`. */
export function attackConnections(
  choice: Choice,
  main: Connection,
): Connection[] {
  const accounts = choice["attack-devin-account"];
  if (!accounts.length) return [main];
  const budget = new Budget(accounts);
  const ask = devin(choice.devin, budget);
  return [{ ask, models: DEVIN_MODELS, budget }, main];
}

/** Who answers the questions, with which models and on what budget. */
export function connect(choice: Choice, wholeWeek: string[] = []): Connection {
  if (choice["codex-account"].length) {
    const budget = new Budget(choice["codex-account"]);
    return { ask: codex(choice.codex, budget), models: CODEX_MODELS, budget };
  }

  if (choice["devin-account"].length) {
    const budget = new Budget(choice["devin-account"]);
    return { ask: devin(choice.devin, budget), models: DEVIN_MODELS, budget };
  }

  const budget = new Budget(choice.account, wholeWeek);
  return {
    ask: claude(choice.claude, tmpdir(), budget),
    models: CLAUDE_MODELS,
    budget,
  };
}
