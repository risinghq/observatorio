import { tmpdir } from "node:os";

import type { Ask } from "./ask.ts";
import { Budget } from "./budget.ts";
import { claude } from "./claude.ts";
import { codex } from "./codex.ts";
import { devin } from "./devin.ts";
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
} as const;

type Choice = {
  claude: string;
  account: string[];
  codex: string;
  "codex-account": string[];
  devin: string;
  "devin-account": string[];
};

type Connection = { ask: Ask; models: Models; budget: Budget };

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
