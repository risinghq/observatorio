import {
  OutOfQuota,
  READING_PROMPT,
  READING_SCHEMA,
  type Reader,
  type Reading,
} from "./incidents.ts";

const TIMEOUT = 5 * 60_000;

/**
 * Reads notes with a Claude Code session on the account CLAUDE_CONFIG_DIR
 * names. The session has no tools, MCP servers or settings, so nothing a note
 * says can act on the host.
 */
export function claudeReader(
  bin: string,
  model: string,
  cwd: string,
  onUsage: (input: number, output: number) => void = () => {},
): Reader {
  return async (notes) => {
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
        READING_PROMPT,
        "--json-schema",
        JSON.stringify(READING_SCHEMA),
        "Extrae los hechos de cada nota de la entrada estándar.",
      ],
      {
        cwd,
        stdin: new Blob([JSON.stringify(notes)]),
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
    let reply: {
      result?: string;
      structured_output?: { stories: Reading[] };
      usage?: Record<string, number>;
    };
    try {
      reply = JSON.parse(out);
    } catch {
      throw new Error(`claude: ${(err || out).slice(0, 300)}`);
    }
    if (!reply.structured_output) {
      const why = String(reply.result ?? err).slice(0, 300);
      // A lost login or a spent window is no fault of the notes.
      if (/limit|authenticat|log ?in|overloaded/i.test(why)) {
        throw new OutOfQuota(why);
      }
      throw new Error(`claude: ${why}`);
    }
    const u = reply.usage ?? {};
    onUsage(
      (u.input_tokens ?? 0) +
        (u.cache_creation_input_tokens ?? 0) +
        (u.cache_read_input_tokens ?? 0),
      u.output_tokens ?? 0,
    );
    return reply.structured_output.stories;
  };
}
