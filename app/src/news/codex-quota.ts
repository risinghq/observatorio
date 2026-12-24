import type { Usage } from "./budget.ts";

const TIMEOUT = 20_000;
const FIVE_HOURS = 300;
const WEEK = 7 * 24 * 60;

type Window = {
  usedPercent: number;
  windowDurationMins: number;
  resetsAt: number;
};
type Answer = {
  id?: number;
  result?: {
    rateLimits?: { primary: Window | null; secondary: Window | null };
  };
};

const ASKED = 2;
const MESSAGES = [
  {
    id: 1,
    method: "initialize",
    params: { clientInfo: { name: "observatorio", version: "1" } },
  },
  { method: "initialized" },
  { id: ASKED, method: "account/rateLimits/read" },
];

/** A plan may lack a window, and the week comes first when it is alone. */
function usageIn({ result }: Answer): Usage | null {
  const limits = result?.rateLimits;
  if (!limits) return null;

  const window = (minutes: number) => {
    const found = [limits.primary, limits.secondary].find(
      (w) => w?.windowDurationMins === minutes,
    );
    return {
      used: (found?.usedPercent ?? 0) / 100,
      resets: (found?.resetsAt ?? 0) * 1000,
    };
  };
  return { fiveHour: window(FIVE_HOURS), week: window(WEEK) };
}

/** The quota windows of a Codex account. Asking spends none of them. */
export async function codexQuota(
  bin: string,
  account: string,
): Promise<Usage | null> {
  const server = Bun.spawn([bin, "app-server"], {
    env: { ...process.env, CODEX_HOME: account },
    stdin: "pipe",
    stdout: "pipe",
    stderr: "ignore",
    timeout: TIMEOUT,
  });

  // The server runs until it is stopped, so its output is read as it comes.
  const decoder = new TextDecoder();
  let rest = "";
  try {
    for (const message of MESSAGES)
      await server.stdin.write(`${JSON.stringify(message)}\n`);
    await server.stdin.flush();

    // The DOM types that the web app needs leave out that a stream iterates.
    const output = server.stdout as unknown as AsyncIterable<Uint8Array>;
    for await (const chunk of output) {
      const text = rest + decoder.decode(chunk, { stream: true });
      const lines = text.split("\n");
      rest = lines.pop() ?? "";
      const answers = lines
        .filter((line) => line.startsWith("{"))
        .map((line) => JSON.parse(line) as Answer);
      const answer = answers.find(({ id }) => id === ASKED);
      if (answer) return usageIn(answer);
    }
    return null;
  } finally {
    server.kill();
  }
}
