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
