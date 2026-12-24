import { expect, test } from "bun:test";
import { chmod, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { modelReader } from "../src/news/ask.ts";
import { Budget } from "../src/news/budget.ts";
import { codex } from "../src/news/codex.ts";
import { type Note, OutOfQuota } from "../src/news/incidents.ts";

const NOTE: Note = {
  id: 7,
  outlet: "ejemplo",
  published: "2026-03-02",
  title: "Atacan un local",
  text: "Atacan un local en Virú.",
};
const INCIDENT = {
  crime: "homicidio",
  outcome: "ataque",
  evidence: null,
  happened: null,
  news: "nuevo",
  date: "2026-03-02",
  department: "La Libertad",
  province: "Virú",
  district: null,
  summary: "Atacan un local",
  method: null,
  weapon: null,
  target: null,
  spot: null,
  groups: [],
};
const WEEK_RESET = Math.round(Date.now() / 1000) + 3 * 86_400;

/** A stand-in for the CLI, on an account whose week is `used` percent full. */
async function fakeCodex(events: object[], used: number) {
  const week = {
    usedPercent: used,
    windowDurationMins: 10_080,
    resetsAt: WEEK_RESET,
  };
  const quota = {
    id: 2,
    result: { rateLimits: { primary: week, secondary: null } },
  };
  const folder = await mkdtemp(join(tmpdir(), "codex-test-"));
  const bin = join(folder, "codex-cli");
  await Bun.write(
    bin,
    `#!/bin/sh
if [ "$1" = app-server ]; then
  echo '${JSON.stringify(quota)}'
  exec cat >/dev/null
fi
cat >/dev/null
cat <<'END'
${events.map((e) => JSON.stringify(e)).join("\n")}
END
`,
  );
  await chmod(bin, 0o755);

  const budget = new Budget([folder]);
  return { budget, read: modelReader(codex(bin, budget)) };
}

const answered = (people: object) => {
  const stories = [{ id: 7, incidents: [{ ...INCIDENT, people }] }];
  return [
    {
      type: "item.completed",
      item: { type: "agent_message", text: JSON.stringify({ stories }) },
    },
  ];
};

test("an answer is read without the nulls that stand for a missing count", async () => {
  const { read } = await fakeCodex(answered({ muertos: 2, heridos: null }), 1);

  const readings = await read([NOTE], "gpt-6.1-terra");

  expect(readings).toEqual([
    { id: 7, incidents: [{ ...INCIDENT, people: { muertos: 2 } }] },
  ] as never);
});

test("an account past its share of the week gets no more stories until the last day", async () => {
  const { budget, read } = await fakeCodex(answered({}), 85);

  await read([NOTE], "gpt-6.1-terra");

  await expect(read([NOTE], "gpt-6.1-terra")).rejects.toBeInstanceOf(
    OutOfQuota,
  );
  expect(budget.nextFree()).toBe((WEEK_RESET - 86_400) * 1000);
});

test("a spent limit rests the account and costs the stories no try", async () => {
  const { budget, read } = await fakeCodex(
    [
      {
        type: "turn.failed",
        error: { message: "You've hit your usage limit." },
      },
    ],
    1,
  );

  await expect(read([NOTE], "gpt-6.1-terra")).rejects.toBeInstanceOf(
    OutOfQuota,
  );

  expect(budget.pick()).toBeNull();
});
