import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { readStatement } from "./statement";
import { anonymize, StatementError } from "./statementError";

type Text = [x: number, y: number, text: string];

/** PDF minimal : chaque texte est posé à une position précise, comme dans un relevé. */
function pdf(...pages: Text[][]): ArrayBuffer {
  const objects = [
    "<</Type/Catalog/Pages 2 0 R>>",
    "",
    "<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>",
  ];
  const kids: string[] = [];
  for (const page of pages) {
    const body = page.map(([x, y, t]) => `BT /F1 8 Tf ${x} ${y} Td (${t.replace(/[()\\]/g, "\\$&")}) Tj ET`).join("\n");
    objects.push(`<</Length ${body.length}>>stream\n${body}\nendstream`);
    objects.push(
      `<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 3 0 R>>>>/Contents ${objects.length} 0 R>>`,
    );
    kids.push(`${objects.length} 0 R`);
  }
  objects[1] = `<</Type/Pages/Count ${kids.length}/Kids[${kids.join(" ")}]>>`;
  let out = "%PDF-1.4\n";
  const offsets = objects.map((o, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return `${String(at).padStart(10, "0")} 00000 n \n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.join("")}`;
  out += `trailer<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  return Uint8Array.from(out, (c) => c.charCodeAt(0)).buffer;
}

const header = (y: number): Text[] => [
  [40, y, "Date opération"],
  [120, y, "Libellé"],
  [360, y, "Valeur"],
  [440, y, "Débit"],
  [510, y, "Crédit"],
];
const row = (y: number, date: string, label: string, x: number, amount: string): Text[] => [
  [40, y, date],
  [120, y, label],
  [360, y, date],
  [x, y, amount],
];

const statement = (closing: string) =>
  pdf(
    [
      [40, 800, "M. DUPONT 12 RUE X"],
      ...header(700),
      [120, 685, "SOLDE AU : 30/11/2026"],
      [505, 685, "1.000,00"],
      ...row(670, "01/12/2026", "CARTE 30/11/26 BOULANGERIE", 445, "3,50"),
      [120, 661, "PARIS CB*1234"],
      ...row(645, "02/12/2026", "VIR SEPA SALAIRE", 505, "2.100,00"),
    ],
    [
      ...header(780),
      ...row(765, "05/12/2026", "VIR LIVRET A", 442, "300,00"),
      [120, 740, "Nouveau solde en EUR :"],
      [505, 740, closing],
    ],
  );

describe("relevé PDF", () => {
  it("lit les opérations, le sens, les libellés sur deux lignes, et contrôle les soldes", async () => {
    const { rows, errors, check } = await readStatement(statement("2.796,50"));
    expect(errors).toEqual([]);
    expect(rows).toEqual([
      { date: "2026-12-01", label: "CARTE 30/11/26 BOULANGERIE PARIS CB*1234", amount: -350, kind: "expense" },
      { date: "2026-12-02", label: "VIR SEPA SALAIRE", amount: 210_000, kind: "income" },
      { date: "2026-12-05", label: "VIR LIVRET A", amount: -30_000, kind: "savings" },
    ]);
    expect(check?.ok).toBe(true);
  });

  it("signale un écart avec les soldes", async () => {
    expect((await readStatement(statement("2.000,00"))).check).toMatchObject({ ok: false });
  });

  it("refuse un PDF sans tableau, sans texte ou endommagé", async () => {
    await expect(readStatement(pdf([[40, 700, "Bonjour"]]))).rejects.toThrow(/n'a pas la forme/);
    await expect(readStatement(pdf([]))).rejects.toThrow(/scanné/);
    await expect(readStatement(new TextEncoder().encode("%PDF-1.4 cassé").buffer)).rejects.toThrow(/illisible/);
  });
});

describe("relevé Excel", () => {
  const xlsx = (rows: string) =>
    zipSync({
      "[Content_Types].xml": strToU8(
        `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>`,
      ),
      "xl/workbook.xml": strToU8(
        `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="A" sheetId="1" r:id="r1"/></sheets></workbook>`,
      ),
      "xl/_rels/workbook.xml.rels": strToU8(
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="r2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
      ),
      "xl/styles.xml": strToU8(
        `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14" applyNumberFormat="1"/></cellXfs></styleSheet>`,
      ),
      "xl/worksheets/sheet1.xml": strToU8(
        `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData></worksheet>`,
      ),
    }).slice().buffer;
  const text = (ref: string, t: string) => `<c r="${ref}" t="inlineStr"><is><t>${t}</t></is></c>`;

  it("lit dates et montants typés, après un préambule", async () => {
    const { rows, errors } = await readStatement(
      xlsx(
        `<row r="1">${text("A1", "Compte n° 123")}</row>
         <row r="4">${text("A4", "Date")}${text("B4", "Libellé")}${text("C4", "Débit euros")}${text("D4", "Crédit euros")}</row>
         <row r="5"><c r="A5" s="1"><v>46357</v></c>${text("B5", "CB PAIN")}<c r="C5"><v>12.349999999999999</v></c></row>
         <row r="6">${text("A6", "02/12/2026")}${text("B6", "VIR SALAIRE")}<c r="D6"><v>2100</v></c></row>`,
      ),
    );
    expect(errors).toEqual([]);
    expect(rows).toEqual([
      { date: "2026-12-01", label: "CB PAIN", amount: -1235, kind: "expense" },
      { date: "2026-12-02", label: "VIR SALAIRE", amount: 210_000, kind: "income" },
    ]);
  });
});

it("anonymise tout sauf les titres de colonnes", async () => {
  const error = await readStatement(new TextEncoder().encode("Date;Dupont;Débit\n01/12/2026;Élan 42;3,5").buffer).catch(
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(StatementError);
  expect(anonymize((error as StatementError).structure!)).toBe("Date | xxxxxx | Débit\n99/99/9999 | xxxx 99 | 9,9");
});
