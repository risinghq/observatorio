import { expect, test } from "bun:test";

import { strFromU8, unzipSync } from "fflate";

import { workbook } from "../src/xlsx.ts";

const sheetXml = (book: Uint8Array) =>
  strFromU8(unzipSync(book)["xl/worksheets/sheet1.xml"]!);

test("text is escaped and stripped of characters XML forbids", () => {
  const xml = sheetXml(
    workbook([{ name: "Hoja", header: ["a"], rows: [["\u0001x & <y>\t"]] }]),
  );
  expect(xml).toContain(">x &amp; &lt;y&gt;\t</t>");
});

test("columns past Z are named AA, AB", () => {
  const header = Array.from({ length: 28 }, (_, i) => `c${i}`);
  const xml = sheetXml(workbook([{ name: "Hoja", header, rows: [] }]));
  expect(xml).toContain('r="Z1"');
  expect(xml).toContain('r="AA1"');
  expect(xml).toContain('r="AB1"');
});
