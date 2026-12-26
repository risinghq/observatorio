/** Which model does each job. */
export type Models = {
  /** Reads the stories that may name a gang. */
  gang: string;
  /** Reads the rest. */
  plain: string;
  /** Says which stories and cases are one crime. */
  match: string;
  /** Says which close attacks are one: few questions, and errors cost more. */
  attacks: string;
};

/**
 * Haiku costs a thirteenth of Sonnet but misses gangs in round-up stories, and
 * attacks that two outlets tell unlike.
 */
export const CLAUDE_MODELS: Models = {
  gang: "claude-sonnet-5-6",
  plain: "claude-haiku-5-5",
  match: "claude-haiku-5-5",
  attacks: "claude-sonnet-5-6",
};

/** Light on a Codex account's week. */
const CODEX_MODEL = "gpt-6.1-terra";
export const CODEX_MODELS: Models = {
  gang: CODEX_MODEL,
  plain: CODEX_MODEL,
  match: CODEX_MODEL,
  attacks: CODEX_MODEL,
};

/** Free on a Devin account, up to a rate limit. */
const DEVIN_MODEL = "swe-2-medium";
export const DEVIN_MODELS: Models = {
  gang: DEVIN_MODEL,
  plain: DEVIN_MODEL,
  match: DEVIN_MODEL,
  attacks: DEVIN_MODEL,
};
