import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { parseExtraction, type Extraction, type Task } from "./extract.ts";

const TIMEOUT = 300_000;
const DEEPSEEK_URL = "https://api.deepseek.com/chat/completions";

/** The tokens a tagger spent, summed over its calls. */
export type Usage = {
  calls: number;
  input: number;
  cachedInput: number;
  output: number;
};

export type Tagger = {
  tag: (task: Task, note: string) => Promise<Extraction>;
  usage: Usage;
  close: () => Promise<void>;
};

function emptyUsage(): Usage {
  return { calls: 0, input: 0, cachedInput: 0, output: 0 };
}

/**
 * A Claude Code session per story, on the subscription of the account that
 * CLAUDE_CONFIG_DIR names. The session gets no tools, no MCP servers and no
 * settings, so a user hook cannot act on the story.
 */
export async function sonnetTagger(
  bin: string,
  model: string,
): Promise<Tagger> {
  const dir = await mkdtemp(join(tmpdir(), "observatorio-harvest-"));
  const usage = emptyUsage();
  const tag = async (task: Task, note: string) => {
    const proc = Bun.spawn(
      [
        bin,
        "-p",
        "--model",
        model,
        "--output-format",
        "json",
        "--no-session-persistence",
        "--tools",
        "",
        "--strict-mcp-config",
        "--setting-sources",
        "",
        "--system-prompt",
        task.system,
        "--json-schema",
        JSON.stringify(task.schema),
        "Analiza la nota que llega por la entrada estándar.",
      ],
      {
        cwd: dir,
        stdin: new Blob([note]),
        stdout: "pipe",
        stderr: "pipe",
        timeout: TIMEOUT,
      },
    );
    const [out, err, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    if (code !== 0) {
      throw new Error(`claude exited ${code}: ${(err || out).slice(0, 300)}`);
    }
    const result = JSON.parse(out) as {
      is_error?: boolean;
      result?: string;
      structured_output?: unknown;
      usage?: {
        input_tokens?: number;
        cache_creation_input_tokens?: number;
        cache_read_input_tokens?: number;
        output_tokens?: number;
      };
    };
    const u = result.usage ?? {};
    const cached = u.cache_read_input_tokens ?? 0;
    usage.calls++;
    usage.input +=
      (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + cached;
    usage.cachedInput += cached;
    usage.output += u.output_tokens ?? 0;
    if (result.is_error || !result.structured_output) {
      throw new Error(`claude gave no extraction: ${result.result ?? out}`);
    }
    return parseExtraction(JSON.stringify(result.structured_output));
  };
  return {
    tag,
    usage,
    close: () => rm(dir, { recursive: true, force: true }),
  };
}

/** DeepSeek's chat API in JSON mode; the schema travels in the prompt. */
export function deepseekTagger(key: string, model: string): Tagger {
  const usage = emptyUsage();
  const tag = async (task: Task, note: string) => {
    const res = await fetch(DEEPSEEK_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: task.system },
          { role: "user", content: note },
        ],
      }),
      signal: AbortSignal.timeout(TIMEOUT),
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`deepseek: HTTP ${res.status} ${text.slice(0, 300)}`);
    }
    const body = JSON.parse(text) as {
      choices: { message: { content: string } }[];
      usage?: {
        prompt_tokens?: number;
        prompt_cache_hit_tokens?: number;
        completion_tokens?: number;
      };
    };
    usage.calls++;
    usage.input += body.usage?.prompt_tokens ?? 0;
    usage.cachedInput += body.usage?.prompt_cache_hit_tokens ?? 0;
    usage.output += body.usage?.completion_tokens ?? 0;
    const reply = body.choices[0]?.message.content;
    if (!reply) throw new Error("deepseek gave an empty reply");
    return parseExtraction(reply);
  };
  return { tag, usage, close: async () => {} };
}

// Every tool the Devin CLI could use is denied: the note is untrusted news
// text and the model must answer with JSON only.
const SWE_DENY = {
  permissions: {
    deny: ["Read(**)", "Write(**)", "Exec(**)", "Fetch(**)"],
  },
};

// The free model's limit is a rolling window: the CLI fails with "Your limit
// will reset in 17 seconds" and the next call after that succeeds. A wait up
// to MAX_RATE_WAIT is slept through; a longer one fails the call.
const MAX_RATE_WAIT = 10 * 60_000;
const RATE_RETRIES = 5;
const UNIT_MS: Record<string, number> = {
  second: 1_000,
  minute: 60_000,
  hour: 3_600_000,
};

/** The wait a free-model rate-limit error names, in ms, or null for any other error. */
function rateLimitWait(output: string): number | null {
  if (!output.includes("free model rate limit")) return null;
  const m = /reset in (\d+) (second|minute|hour)s?/.exec(output);
  return m ? +m[1]! * UNIT_MS[m[2]!]! : null;
}

/** Devin CLI calls that answer with one JSON object, with every tool denied. */
export type DevinJson = {
  /** The JSON object text of the reply to `system`, `schema` and the labelled `input`. */
  ask: (
    system: string,
    schema: unknown,
    label: string,
    input: string,
  ) => Promise<string>;
  usage: Usage;
  close: () => Promise<void>;
};

/**
 * Devin CLI calls on the free SWE model of the account that `home`
 * (XDG_DATA_HOME) selects. The CLI prints login banners besides the reply, so
 * only the JSON object in the output is kept.
 */
export async function devinJson(
  bin: string,
  model: string,
  home: string | undefined,
): Promise<DevinJson> {
  const dir = await mkdtemp(join(tmpdir(), "observatorio-swe-"));
  const cfg = join(dir, "deny.json");
  await Bun.write(cfg, JSON.stringify(SWE_DENY));
  const usage = emptyUsage();
  const env = home ? { ...process.env, XDG_DATA_HOME: home } : process.env;
  const ask = async (
    system: string,
    schema: unknown,
    label: string,
    input: string,
  ) => {
    const file = join(dir, `prompt-${crypto.randomUUID()}.txt`);
    await Bun.write(
      file,
      `${system}\n\nResponde solo con el objeto JSON que pide el esquema, sin herramientas ni texto adicional.\n\nEsquema JSON:\n${JSON.stringify(schema)}\n\n--- ${label} ---\n${input}`,
    );
    try {
      let out = "";
      for (let attempt = 0; ; attempt++) {
        const run = await runDevin(bin, model, cfg, file, dir, env);
        out = run.out;
        if (run.code === 0) break;
        const failure = run.err || run.out;
        const wait = rateLimitWait(failure);
        if (wait === null || wait > MAX_RATE_WAIT || attempt >= RATE_RETRIES) {
          throw new Error(`devin exited ${run.code}: ${failure.slice(0, 300)}`);
        }
        await Bun.sleep(wait + 2_000);
      }
      usage.calls++;
      const start = out.indexOf("{");
      const end = out.lastIndexOf("}");
      if (start === -1 || end <= start) {
        throw new Error(`devin gave no JSON: ${out.slice(0, 300)}`);
      }
      return out.slice(start, end + 1);
    } finally {
      await rm(file, { force: true });
    }
  };
  return {
    ask,
    usage,
    close: () => rm(dir, { recursive: true, force: true }),
  };
}

async function runDevin(
  bin: string,
  model: string,
  cfg: string,
  file: string,
  dir: string,
  env: Record<string, string | undefined>,
): Promise<{ out: string; err: string; code: number }> {
  const proc = Bun.spawn(
    [
      bin,
      "-p",
      "--model",
      model,
      "--config",
      cfg,
      "--respect-workspace-trust",
      "false",
      "--prompt-file",
      file,
    ],
    { cwd: dir, env, stdout: "pipe", stderr: "pipe", timeout: TIMEOUT },
  );
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { out, err, code };
}

/** A Devin SWE call per story. */
export async function devinTagger(
  bin: string,
  model: string,
  home: string | undefined,
): Promise<Tagger> {
  const devin = await devinJson(bin, model, home);
  return {
    tag: async (task: Task, note: string) =>
      parseExtraction(await devin.ask(task.system, task.schema, "NOTA", note)),
    usage: devin.usage,
    close: devin.close,
  };
}
