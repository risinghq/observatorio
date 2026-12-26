import { expect, test } from "bun:test";

import { voicesOf } from "../src/news/voices.ts";

/** Forty words no other text has. */
const text = (name: string) =>
  Array.from({ length: 40 }, (_, n) => `${name}${n}`).join(" ");
const agency = text("agencia");

test.each([
  ["each in its own words", { A: [text("a")], B: [text("b")] }, 2, 2],
  ["one agency's text", { A: [agency], B: [agency], C: [agency] }, 3, 1],
  ["a copy with a line added", { A: [agency], B: [`Lima. ${agency}`] }, 2, 1],
  ["one outlet, many stories", { A: [text("a"), text("b")] }, 1, 1],
  // A tells it too, so B is left with the agency's text and C with none.
  [
    "a copy beside its own story",
    { A: [agency, text("a")], B: [agency], C: [agency] },
    3,
    2,
  ],
  [
    "texts too short to be copies",
    { A: ["Una bala."], B: ["Una bala."] },
    2,
    2,
  ],
])("%s", (_, printed: Record<string, string[]>, outlets, voices) => {
  const told = Object.entries(printed).flatMap(([outlet, texts]) =>
    texts.map((t) => ({ outlet, text: t })),
  );
  expect(voicesOf(told)).toEqual({ outlets, voices });
});
