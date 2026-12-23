import { decodeCsv, parseCsv, parseTables, type CsvResult } from "./csv";
import { normalize } from "./format";
import { extractLines, parsePdfLines } from "./pdf";
import { guessSavingsType } from "./savings";
import { StatementError } from "./statementError";
import type { SavingsType } from "./types";

export type Bank = "Crédit Agricole" | "Boursorama";

/** Un compte, une carte ou un livret lu dans un fichier. */
export interface Statement extends CsvResult {
  bank?: Bank;
  type: "account" | "card" | "savings";
  savingsType?: SavingsType;
  /** Quatre derniers chiffres du numéro de compte, pour distinguer deux comptes d'une même banque. */
  ref?: string;
}

const CARD =
  /\bdiffere\b|\breleves? (de |de la |de votre )?(carte|cb)\b|\bachats? (par |de la )?carte|\bcartes? (n°|n |no |visa|mastercard|gold|premier|bancaire|ultim|welcome|metal)/;

/** Un compte courant peut citer sa carte dans son titre ou ses prélèvements : il reste un compte. */
const CURRENT = /\bcompte (de |en )?(depot|courant|cheques?|joint|bancaire)\b|\breleve de compte\b/;

/** Lit un relevé CSV, Excel ou PDF. Le format est déduit du contenu, pas de l'extension. */
export async function readStatements(name: string, bytes: ArrayBuffer): Promise<Statement[]> {
  return (await readResults(bytes)).map((result) => ({
    ...describe(name, result),
    ref: result.accountNumber?.slice(-4) ?? accountRef(result.title),
  }));
}

function accountRef(title = ""): string | undefined {
  const line = title.split("\n").find((l) => /\b(compte|livret|carte)\b/.test(l) && !/^solde/.test(l));
  const number = line?.match(/\d(?: ?\d){7,}/)?.[0];
  return number?.replace(/ /g, "").slice(-4);
}

async function readResults(bytes: ArrayBuffer): Promise<CsvResult[]> {
  const head = new Uint8Array(bytes.slice(0, 1024));
  const starts = (...signature: number[]) => signature.every((b, i) => head[i] === b);
  if (starts(0x50, 0x4b)) return readExcel(bytes);
  if (starts(0xd0, 0xcf, 0x11, 0xe0))
    throw new StatementError("Ancien format Excel (.xls). Ouvrez le fichier puis enregistrez-le en .xlsx.");
  if (new TextDecoder("latin1").decode(head).includes("%PDF-")) {
    const lines = await extractLines(bytes).catch((error: unknown) => {
      if (error instanceof Error && error.name === "PasswordException")
        throw new StatementError("Ce PDF est protégé par un mot de passe.");
      throw new StatementError("Ce PDF est illisible ou endommagé.");
    });
    return [parsePdfLines(lines)];
  }
  return parseCsv(decodeCsv(bytes));
}

/** Reconnaît la banque et la nature du relevé d'après son titre et le nom du fichier. */
function describe(name: string, result: CsvResult): Statement {
  const file = normalize(name).replace(/[_\-.]+/g, " ");
  const title = result.title ?? "";
  const text = `${title}\n${file}`;
  let bank: Bank | undefined;
  if (/credit agricole|\bca ?\d{6,}/.test(text) || result.layout === "Crédit Agricole") bank = "Crédit Agricole";
  else if (/bourso/.test(text) || result.layout === "Boursorama") bank = "Boursorama";

  const lines = title.split("\n");
  const isCard = !lines.some((l) => CURRENT.test(l) && !/differe/.test(l)) && CARD.test(text);
  if (isCard) {
    // Les achats sont parfois écrits en positif sur un relevé de carte.
    const positive = result.rows.filter((r) => r.amount > 0).length;
    const flip = positive > result.rows.length / 2;
    const rows = flip ? result.rows.map((r) => ({ ...r, amount: -r.amount })) : result.rows;
    return { ...result, rows, bank, type: "card", opening: undefined, closing: undefined };
  }
  // Le titre prime : un fichier de plusieurs comptes porte un seul nom.
  const savingsType = guessSavingsType(title) ?? (title ? undefined : guessSavingsType(file));
  if (savingsType) return { ...result, bank, type: "savings", savingsType };
  return { ...result, bank, type: "account" };
}

async function readExcel(bytes: ArrayBuffer): Promise<CsvResult[]> {
  const { default: readSheets } = await import("read-excel-file/universal");
  const sheets = await readSheets(new Blob([bytes])).catch(() => {
    throw new StatementError("Ce fichier Excel est illisible ou endommagé.");
  });
  const results: CsvResult[] = [];
  let failure: unknown;
  for (const sheet of sheets.filter((s) => s.data.length > 0)) {
    const table = sheet.data.map((row) =>
      row.map((cell: unknown) => {
        if (cell === null || cell === undefined) return "";
        if (cell instanceof Date) return cell.toISOString().slice(0, 10);
        // Excel stocke des nombres binaires : 12.35 peut valoir 12.349999.
        return typeof cell === "number" ? cell.toFixed(2) : String(cell);
      }),
    );
    try {
      results.push(...parseTables(table));
    } catch (error) {
      failure = error; // Feuille d'informations sans opérations, sauf si toutes échouent.
    }
  }
  if (results.length === 0) throw failure ?? new StatementError("Ce fichier Excel est vide.");
  return results;
}
