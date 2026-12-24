import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Ask } from "./ask.ts";
import type { Budget } from "./budget.ts";
import { codexQuota } from "./codex-quota.ts";
import { OutOfQuota } from "./incidents.ts";
import { fitted, type Schema } from "./misfits.ts";
import { strict } from "./strict-schema.ts";

const TIMEOUT = 5 * 60_000;
/** An answer does not say how full its account is, so that is asked apart. */
const QUOTA_EVERY = 5 * 60_000;

type Event = {
  type: string;
  item?: { type: string; text?: string };
  error?: { message: string };
};

function parse(out: string): { answer?: string; error?: string } {
  const found: { answer?: string; error?: string } = {};
  for (const line of out.split("\n")) {
    if (!line.startsWith("{")) continue;
    const event = JSON.parse(line) as Event;
    if (event.item?.type === "agent_message") found.answer = event.item.text;
    if (event.type === "turn.failed") found.error = event.error?.message;
  }
  return found;
}

const flags = (model: string, system: string, schemaFile: string) => [
  ["--model", model],
  ["--effort", "low"],
  ["--sandbox", "read-only"],
  ["--disable", "shell_tool"],
  ["--web-search", "disabled"],
  ["--config", 'approval_policy="never"'],
  ["--config", `developer_instructions=${JSON.stringify(system)}`],
  ["--ignore-user-config"],
  ["--ignore-rules"],
  ["--ephemeral"],
  ["--skip-git-repo-check"],
  ["--output-schema", schemaFile],
  ["--json"],
];

/**
 * Asks in a Codex session on an account the budget picks; an account is its
 * CODEX_HOME. The session has no shell, reads no settings and may write
 * nothing, so nothing a note says can act on the host.
 */
export function codex(bin: string, budget: Budget): Ask {
  const lookedAt = new Map<string, number>();

  async function lookAtQuota(account: string) {
    const now = Date.now();
    if (now - (lookedAt.get(account) ?? 0) < QUOTA_EVERY) return;
    lookedAt.set(account, now);
    const usage = await codexQuota(bin, account);
    if (usage) budget.report(account, usage);
  }

  return async <T>({
    model,
    system,
    schema,
    prompt,
    input,
  }: Parameters<Ask>[0]): Promise<T> => {
    const account = budget.pick();
    if (!account) throw new OutOfQuota("every Codex account is at its ceiling");

    const folder = await mkdtemp(join(tmpdir(), "codex-ask-"));
    try {
      const schemaFile = join(folder, "schema.json");
      await Bun.write(schemaFile, JSON.stringify(strict(schema as Schema)));
      // From a file, since a call now and then waits for a pipe to close.
      const inputFile = join(folder, "input.json");
      await Bun.write(inputFile, JSON.stringify(input));

      const proc = Bun.spawn(
        [bin, "exec", ...flags(model, system, schemaFile).flat(), prompt],
        {
          cwd: folder,
          env: { ...process.env, CODEX_HOME: account },
          stdin: Bun.file(inputFile),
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
      await lookAtQuota(account);

      const { answer, error } = parse(out);
      if (!answer) {
        const why = (error || err || out).slice(0, 300);
        // A lost login or a spent window is no fault of the notes.
        if (
          /usage limit|rate limit|log ?in|unauthorized|overloaded/i.test(why)
        ) {
          budget.refused(account);
          throw new OutOfQuota(why);
        }
        throw new Error(`codex: ${why}`);
      }
      return fitted(JSON.parse(answer), schema) as T;
    } finally {
      await rm(folder, { recursive: true });
    }
  };
}
