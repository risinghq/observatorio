import type { Budget, Usage } from "./budget.ts";
import {
  OutOfQuota,
  READING_PROMPT,
  READING_SCHEMA,
  type Reader,
  type Reading,
} from "./incidents.ts";

const TIMEOUT = 5 * 60_000;

type Window = { utilization: number; resetsAt: number };
type Result = {
  type: "result";
  result?: string;
  structured_output?: unknown;
};
type Event =
  | Result
  | {
      type: "rate_limit_event";
      rate_limit_info: {
        unifiedWindows?: { five_hour?: Window; seven_day?: Window };
      };
    }
  | { type: "system" | "assistant" | "user" };

const EMPTY: Window = { utilization: 0, resetsAt: 0 };
const window = (w = EMPTY) => ({
  used: w.utilization,
  resets: w.resetsAt * 1000,
});

function parse(out: string): { result?: Result; usage?: Usage } {
  const found: { result?: Result; usage?: Usage } = {};
  for (const line of out.split("\n")) {
    if (!line.startsWith("{")) continue;
    const event = JSON.parse(line) as Event;
    if (event.type === "result") found.result = event;
    if (event.type === "rate_limit_event") {
      const windows = event.rate_limit_info.unifiedWindows;
      if (windows) {
        found.usage = {
          fiveHour: window(windows.five_hour),
          week: window(windows.seven_day),
        };
      }
    }
  }
  return found;
}

/** One question to a model, answered in the shape of the schema. */
export type Ask = <T>(question: {
  model: string;
  system: string;
  schema: object;
  prompt: string;
  /** What the prompt is about. The session reads it as JSON. */
  input: unknown;
}) => Promise<T>;

/** Models count days badly, and "el lunes" needs the day the story came out. */
const weekday = (published: string | null) =>
  published &&
  new Date(`${published.slice(0, 10)}T12:00:00Z`).toLocaleDateString("es-PE", {
    weekday: "long",
    timeZone: "UTC",
  });

export const claudeReader =
  (ask: Ask): Reader =>
  async (notes, model) =>
    (
      await ask<{ stories: Reading[] }>({
        model,
        system: READING_PROMPT,
        schema: READING_SCHEMA,
        prompt: "Extrae los hechos de cada nota de la entrada estándar.",
        input: notes.map((n) => ({ ...n, weekday: weekday(n.published) })),
      })
    ).stories;

/**
 * Asks in a Claude Code session on an account the budget picks; an account is
 * its CLAUDE_CONFIG_DIR. The session has no tools, MCP servers or settings, so
 * nothing a note says can act on the host.
 */
export function claude(bin: string, cwd: string, budget: Budget): Ask {
  return async <T>({
    model,
    system,
    schema,
    prompt,
    input,
  }: Parameters<Ask>[0]) => {
    const account = budget.pick();
    if (!account) throw new OutOfQuota("every account is at its ceiling");
    const proc = Bun.spawn(
      [
        bin,
        "-p",
        "--model",
        model,
        "--effort",
        "low",
        "--output-format",
        "stream-json",
        "--verbose",
        "--no-session-persistence",
        "--tools",
        "",
        "--strict-mcp-config",
        "--setting-sources",
        "",
        "--system-prompt",
        system,
        "--json-schema",
        JSON.stringify(schema),
        prompt,
      ],
      {
        cwd,
        env: {
          ...process.env,
          CLAUDE_CONFIG_DIR: account,
          // No call reads another's notes again, and an hour's cache costs more.
          FORCE_PROMPT_CACHING_5M: "1",
        },
        stdin: new Blob([JSON.stringify(input)]),
        stdout: "pipe",
        stderr: "pipe",
        timeout: TIMEOUT,
      },
    );
    const [out, err] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    const { result, usage } = parse(out);
    if (usage) budget.report(account, usage);
    if (!result?.structured_output) {
      const why = (result?.result || err || out).slice(0, 300);
      // A lost login or a spent window is no fault of the notes.
      if (/limit|authenticat|log ?in|overloaded/i.test(why)) {
        budget.refused(account);
        throw new OutOfQuota(why);
      }
      throw new Error(`claude: ${why}`);
    }
    return result.structured_output as T;
  };
}
