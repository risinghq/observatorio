import { strToU8, zipSync } from "fflate";

export type Link = { text: string; href: string };
export type Cell = string | number | Link | null | undefined;

export type Sheet = {
  name: string;
  header: string[];
  rows: Cell[][];
  // Column widths in characters, one per header column.
  widths?: number[];
};

// Builds an Office Open XML workbook. Text is written as inline strings, which
// Excel and LibreOffice never evaluate, so a cell starting with "=" stays
// text. The first row of each sheet is bold and frozen.
export function workbook(sheets: Sheet[]): Uint8Array<ArrayBuffer> {
  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8(contentTypes(sheets.length)),
    "_rels/.rels": strToU8(
      xml(
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
      ),
    ),
    "xl/workbook.xml": strToU8(workbookXml(sheets)),
    "xl/_rels/workbook.xml.rels": strToU8(workbookRels(sheets.length)),
    "xl/styles.xml": strToU8(STYLES),
  };
  sheets.forEach((sheet, i) => {
    const links = linksOf(sheet);
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheetXml(sheet, links));
    if (links.length)
      files[`xl/worksheets/_rels/sheet${i + 1}.xml.rels`] = strToU8(
        linkRels(links),
      );
  });
  return zipSync(files) as Uint8Array<ArrayBuffer>;
}

const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

// Style 1 is the bold header, 2 a link and 0 the default.
const STYLES = xml(
  `<styleSheet xmlns="${MAIN}"><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><u/><sz val="11"/><color rgb="FF0563C1"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
);

function xml(body: string): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${body}`;
}

function contentTypes(count: number): string {
  const sheets = Array.from(
    { length: count },
    (_, i) =>
      `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
  ).join("");
  return xml(
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets}</Types>`,
  );
}

function workbookXml(sheets: Sheet[]): string {
  const entries = sheets
    .map(
      (s, i) =>
        `<sheet name="${escape(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`,
    )
    .join("");
  return xml(
    `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${entries}</sheets></workbook>`,
  );
}

function workbookRels(count: number): string {
  const rels = Array.from(
    { length: count },
    (_, i) =>
      `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
  );
  rels.push(
    `<Relationship Id="rId${count + 1}" Type="${REL}/styles" Target="styles.xml"/>`,
  );
  return xml(
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join("")}</Relationships>`,
  );
}

/** The address of each link, by its cell. */
const linksOf = (sheet: Sheet): [ref: string, href: string][] =>
  sheet.rows.flatMap((cells, y) =>
    cells.flatMap((v, x): [string, string][] =>
      v && typeof v === "object" ? [[`${column(x)}${y + 2}`, v.href]] : [],
    ),
  );

const linkRels = (links: [string, string][]): string =>
  xml(
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${links
      .map(
        ([, href], i) =>
          `<Relationship Id="rId${i + 1}" Type="${REL}/hyperlink" Target="${escape(href)}" TargetMode="External"/>`,
      )
      .join("")}</Relationships>`,
  );

function sheetXml(sheet: Sheet, links: [string, string][]): string {
  const rows = [
    row(1, sheet.header, 1),
    ...sheet.rows.map((r, i) => row(i + 2, r, 0)),
  ].join("");
  const cols = sheet.widths
    ? `<cols>${sheet.widths
        .map(
          (w, i) =>
            `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`,
        )
        .join("")}</cols>`
    : "";
  const anchors = links.length
    ? `<hyperlinks>${links.map(([ref], i) => `<hyperlink ref="${ref}" r:id="rId${i + 1}"/>`).join("")}</hyperlinks>`
    : "";
  return xml(
    `<worksheet xmlns="${MAIN}" xmlns:r="${REL}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${cols}<sheetData>${rows}</sheetData>${anchors}</worksheet>`,
  );
}

function row(n: number, cells: Cell[], style: number): string {
  const s = style ? ` s="${style}"` : "";
  const body = cells
    .map((v, i) => {
      const ref = `${column(i)}${n}`;
      if (v === null || v === undefined || v === "") return "";
      if (typeof v === "number" && Number.isFinite(v)) {
        return `<c r="${ref}"${s}><v>${v}</v></c>`;
      }
      const text = typeof v === "object" ? v.text : String(v);
      const look = typeof v === "object" ? ' s="2"' : s;
      return `<c r="${ref}"${look} t="inlineStr"><is><t xml:space="preserve">${escape(text)}</t></is></c>`;
    })
    .join("");
  return `<row r="${n}">${body}</row>`;
}

function column(i: number): string {
  let name = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  }
  return name;
}

// XML 1.0 forbids most control characters, even escaped.
function escape(s: string): string {
  return Array.from(s)
    .filter((ch) => {
      const c = ch.codePointAt(0)!;
      if (c < 0x20) return c === 0x09 || c === 0x0a || c === 0x0d;
      return c !== 0xfffe && c !== 0xffff;
    })
    .join("")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
