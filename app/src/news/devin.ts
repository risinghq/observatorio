import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Ask } from "./ask.ts";
import type { Budget } from "./budget.ts";
import { OutOfQuota } from "./incidents.ts";
import { fitted } from "./misfits.ts";

const TIMEOUT = 5 * 60_000;
const MINUTE = 60_000;
/** The free rate limit falls on an account with more calls open than this. */
const PER_ACCOUNT = 5;

/** Print mode refuses what would need a yes; reading files needs none. */
const NO_TOOLS = {
  version: 1,
  permissions: {
    allow: [],
    deny: ["Read(**)", "Write(**)", "Exec(**)", "Fetch(**)", "mcp__*"],
  },
};

/** Devin takes no system prompt and no schema, so the question holds both. */
const questionFor = ({ system, schema, prompt, input }: Parameters<Ask>[0]) =>
  [
    system,
    "No uses herramientas. Responde solo con un JSON que cumpla este esquema, sin explicación:",
    JSON.stringify(schema),
    prompt.replace("la entrada estándar", "esta entrada"),
    JSON.stringify(input),
  ].join("\n\n");

/** The answer, without the fence or the words a model may put around it. */
export function answerIn(out: string, schema: object): unknown {
  const json = out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1);
  return fitted(JSON.parse(json), schema);
}

/** How long a refusal asks to wait, in ms, when it says so. */
export function waitIn(refusal: string): number | undefined {
  const said = /reset in (?:(\d+) hours?)?\s*(?:(\d+) minutes?)?/i.exec(
    refusal,
  );
  const minutes = Number(said?.[1] ?? 0) * 60 + Number(said?.[2] ?? 0);
  return minutes ? (minutes + 1) * MINUTE : undefined;
}

/** Runs at most `most` tasks at once; the rest wait their turn. */
export function queue(most: number) {
  const waiting: (() => void)[] = [];
  let open = 0;

  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (open < most) open += 1;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else open -= 1;
    }
  };
}

/** A data folder for one session. It holds the account's login and no history. */
async function signedIn(folder: string, account: string): Promise<string> {
  const data = join(folder, "data");
  await mkdir(join(data, "devin"), { recursive: true });
  await symlink(
    join(account, "devin/credentials.toml"),
    join(data, "devin/credentials.toml"),
  );
  return data;
}

/**
 * Asks in a Devin session on an account the budget picks; an account is its
 * XDG_DATA_HOME. The session has no tools, so nothing a note says can act on
 * the host, and its folder is deleted after the answer.
 */
export function devin(bin: string, budget: Budget): Ask {
  const inTurn = queue(PER_ACCOUNT * budget.accounts.length);

  const ask = async <T>(question: Parameters<Ask>[0]): Promise<T> => {
    const account = budget.pick();
    if (!account) throw new OutOfQuota("every Devin account rests");

    const folder = await mkdtemp(join(tmpdir(), "devin-ask-"));
    try {
      const config = join(folder, "config.json");
      const questionFile = join(folder, "question.txt");
      await Bun.write(config, JSON.stringify(NO_TOOLS));
      await Bun.write(questionFile, questionFor(question));

      const proc = Bun.spawn(
        [
          bin,
          "--model",
          question.model,
          "--permission-mode",
          "normal",
          "--respect-workspace-trust",
          "false",
          "--config",
          config,
          "--prompt-file",
          questionFile,
          "--print",
        ],
        {
          cwd: folder,
          env: {
            ...process.env,
            XDG_DATA_HOME: await signedIn(folder, account),
          },
          stdin: "ignore",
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

      if (proc.exitCode !== 0 || !out.includes("{")) {
        const why = `${out} ${err}`.trim().slice(0, 300);
        // A lost login or a spent limit is no fault of the notes.
        if (/rate limit|quota|logged in|auth|overloaded/i.test(why)) {
          budget.refused(account, Date.now(), waitIn(why));
          throw new OutOfQuota(why);
        }
        throw new Error(`devin: ${why || `exit ${proc.exitCode}`}`);
      }
      return answerIn(out, question.schema) as T;
    } finally {
      await rm(folder, { recursive: true });
    }
  };

  return (question) => inTurn(() => ask(question));
}
