import { decodeCsv, parseCsv, parseTable, type CsvResult } from "./csv";
import { extractLines, parsePdfLines } from "./pdf";
import { StatementError } from "./statementError";

/** Lit un relevé CSV, Excel ou PDF. Le format est déduit du contenu, pas de l'extension. */
export async function readStatement(bytes: ArrayBuffer): Promise<CsvResult> {
  const head = new Uint8Array(bytes.slice(0, 1024));
  const starts = (...signature: number[]) => signature.every((b, i) => head[i] === b);
  if (starts(0x50, 0x4b)) return parseTable(await readExcel(bytes));
  if (starts(0xd0, 0xcf, 0x11, 0xe0))
    throw new StatementError("Ancien format Excel (.xls). Ouvrez le fichier puis enregistrez-le en .xlsx.");
  if (new TextDecoder("latin1").decode(head).includes("%PDF-")) {
    const lines = await extractLines(bytes).catch((error: unknown) => {
      if (error instanceof Error && error.name === "PasswordException")
        throw new StatementError("Ce PDF est protégé par un mot de passe.");
      throw new StatementError("Ce PDF est illisible ou endommagé.");
    });
    return parsePdfLines(lines);
  }
  return parseCsv(decodeCsv(bytes));
}

async function readExcel(bytes: ArrayBuffer): Promise<string[][]> {
  const { default: readSheets } = await import("read-excel-file/universal");
  const sheets = await readSheets(new Blob([bytes])).catch(() => {
    throw new StatementError("Ce fichier Excel est illisible ou endommagé.");
  });
  const filled = sheets.filter((s) => s.data.length > 0);
  if (filled.length > 1)
    throw new StatementError("Ce fichier Excel contient plusieurs feuilles. Exportez un seul compte à la fois.");
  return (filled[0]?.data ?? []).map((row) =>
    row.map((cell: unknown) => {
      if (cell === null || cell === undefined) return "";
      if (cell instanceof Date) return cell.toISOString().slice(0, 10);
      // Excel stocke des nombres binaires : 12.35 peut valoir 12.349999.
      return typeof cell === "number" ? cell.toFixed(2) : String(cell);
    }),
  );
}
