import { expect, test } from "bun:test";
import { chmod, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { modelReader } from "../src/news/ask.ts";
import { Budget } from "../src/news/budget.ts";
import { devin, queue } from "../src/news/devin.ts";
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

/** A stand-in for the CLI that runs `script`, and one account for it. */
async function fakeDevin(script: string) {
  const folder = await mkdtemp(join(tmpdir(), "devin-test-"));
  const bin = join(folder, "devin-cli");
  await Bun.write(bin, `#!/bin/sh\n${script}\n`);
  await chmod(bin, 0o755);

  const budget = new Budget([folder]);
  return { budget, read: modelReader(devin(bin, budget)) };
}

test("an answer in a fence is read, without the counts it got wrong", async () => {
  const people = { muertos: 2, heridos: 0, menores: null, testigos: 3 };
  const answer = {
    stories: [{ id: 7, incidents: [{ ...INCIDENT, people }] }],
  };
  const { read } = await fakeDevin(
    `cat <<'END'\nAquí está:\n\`\`\`json\n${JSON.stringify(answer)}\n\`\`\`\nEND`,
  );

  const readings = await read([NOTE], "swe-2-medium");

  expect(readings).toEqual([
    { id: 7, incidents: [{ ...INCIDENT, people: { muertos: 2 } }] },
  ] as never);
});

test("an answer without a required field is refused", async () => {
  const { read } = await fakeDevin(`echo '{"stories": [{"id": 7}]}'`);
  await expect(read([NOTE], "swe-2-medium")).rejects.toThrow("incidents");
});

test("a rate limit rests the account until the reset it names", async () => {
  for (const [said, least] of [
    ["5 minutes", 5],
    ["2 hours 31 minutes", 151],
  ] as const) {
    const { budget, read } = await fakeDevin(
      `echo "Reached free model rate limit. Your limit will reset in ${said} (at 03:51 UTC)." >&2; exit 1`,
    );
    const start = Date.now();

    await expect(read([NOTE], "swe-2-medium")).rejects.toBeInstanceOf(
      OutOfQuota,
    );

    const minutes = (budget.nextFree() - start) / 60_000;
    expect(minutes).toBeGreaterThan(least);
    expect(minutes).toBeLessThan(least + 2);
  }
});

test("no more tasks run at once than the queue allows, and a failure frees its place", async () => {
  const inTurn = queue(2);
  let open = 0;
  let most = 0;
  const task = async () => {
    open += 1;
    most = Math.max(most, open);
    await Bun.sleep(1);
    open -= 1;
    throw new Error("refused");
  };

  const ended = await Promise.allSettled(
    Array.from({ length: 6 }, () => inTurn(task)),
  );

  expect(ended.length).toBe(6);
  expect(most).toBe(2);
});
