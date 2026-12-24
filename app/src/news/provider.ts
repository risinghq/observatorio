import { tmpdir } from "node:os";

import type { Ask } from "./ask.ts";
import { Budget } from "./budget.ts";
import { claude } from "./claude.ts";
import { devin } from "./devin.ts";
import { CLAUDE_MODELS, DEVIN_MODELS, type Models } from "./models.ts";

/** The options every script that asks a model takes, for `parseArgs`. */
export const MODEL_OPTIONS = {
  claude: { type: "string", default: "claude" },
  /** A Claude Code config folder. Repeat it to share the work. */
  account: { type: "string", multiple: true, default: [] as string[] },
  devin: { type: "string", default: "devin" },
  /** A Devin data folder. With one, Devin does all the work and Claude none. */
  "devin-account": { type: "string", multiple: true, default: [] as string[] },
} as const;

type Choice = {
  claude: string;
  account: string[];
  devin: string;
  "devin-account": string[];
};

/** Who answers the questions, with which models and on what budget. */
export function connect(
  choice: Choice,
  wholeWeek: string[] = [],
): { ask: Ask; models: Models; budget: Budget } {
  const devinAccounts = choice["devin-account"];
  if (devinAccounts.length) {
    const budget = new Budget(devinAccounts);
    return { ask: devin(choice.devin, budget), models: DEVIN_MODELS, budget };
  }

  const budget = new Budget(choice.account, wholeWeek);
  return {
    ask: claude(choice.claude, tmpdir(), budget),
    models: CLAUDE_MODELS,
    budget,
  };
}
