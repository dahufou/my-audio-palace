import type { CsvResult } from "./csv";
import { guessKind } from "./csv";
import { formatMoney, formatSigned, normalize, parseAmount, parseDate } from "./format";
import { StatementError } from "./statementError";

interface Cell {
  text: string;
  x: number;
  width: number;
}

export interface PdfLine {
  page: number;
  /** Distance au bas de la page. */
  y: number;
  cells: Cell[];
}

const DATE_START = /^(\d{2}[/.]\d{2}[/.]\d{4})(?:\s+|$)/;
const DATE_END = /\s*\d{2}[/.]\d{2}[/.]\d{4}$/;
const AMOUNT_END = /(?:^|\s)([-+]?\s?(?:\d{1,3}(?:[ .\u00a0\u202f]\d{3})+|\d+),\d{2})\s*(?:€|eur)?$/i;

const textOf = (line: PdfLine) => line.cells.map((c) => c.text).join(" ");

/** Extrait le texte ligne par ligne, en gardant sa position : c'est elle qui distingue débit et crédit. */
export async function extractLines(bytes: ArrayBuffer): Promise<PdfLine[]> {
  // Chargé à la demande : la bibliothèque est lourde et ne sert qu'aux relevés PDF.
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  if (typeof window !== "undefined") {
    const worker = await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url");
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  }
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)), verbosity: 0 });
  try {
    const document = await task.promise;
    const lines: PdfLine[] = [];
    for (let page = 1; page <= document.numPages; page++) {
      const content = await (await document.getPage(page)).getTextContent();
      const pieces = content.items.flatMap((item) =>
        "str" in item && item.str.trim()
          ? [{ text: item.str, x: item.transform[4] as number, y: item.transform[5] as number, width: item.width }]
          : [],
      );
      lines.push(...groupLines(pieces, page));
    }
    return lines;
  } finally {
    await task.destroy();
  }
}

function groupLines(pieces: (Cell & { y: number })[], page: number): PdfLine[] {
  const rows: { y: number; pieces: Cell[] }[] = [];
  for (const { y, ...piece } of pieces.toSorted((a, b) => b.y - a.y)) {
    const row = rows.at(-1);
    if (row && Math.abs(row.y - y) <= 3) row.pieces.push(piece);
    else rows.push({ y, pieces: [piece] });
  }
  return rows.map(({ y, pieces: parts }) => {
    const cells: Cell[] = [];
    for (const part of parts.toSorted((a, b) => a.x - b.x)) {
      const last = cells.at(-1);
      const gap = last ? part.x - (last.x + last.width) : Infinity;
      // Un même mot ou une même phrase est souvent découpé en plusieurs morceaux.
      if (last && gap < 5) {
        last.text += (gap > 1 && !last.text.endsWith(" ") ? " " : "") + part.text;
        last.width = part.x + part.width - last.x;
      } else cells.push({ ...part });
    }
    for (const c of cells) c.text = c.text.replace(/\s+/g, " ").trim();
    return { page, y, cells };
  });
}

/** Une colonne Débit et une colonne Crédit, ou une seule colonne Montant (relevés de carte). */
interface Columns {
  debit: number;
  credit: number;
  label: number;
  single: boolean;
}

/** Position du milieu d'un mot dans la ligne, même s'il partage sa cellule avec d'autres. */
function locate(line: PdfLine, word: string): number | undefined {
  for (const cell of line.cells) {
    const index = normalize(cell.text).search(new RegExp(`\\b${word}`));
    if (index >= 0) return cell.x + (cell.width * (index + word.length / 2)) / cell.text.length;
  }
  return undefined;
}

/** Titres Débit et Crédit. Date et Libellé peuvent manquer ou se trouver sur une autre ligne. */
function readColumns(line: PdfLine): Columns | null {
  if (/\d/.test(textOf(line))) return null;
  const [date, label, debit, credit] = ["date", "libelle", "debit", "credit"].map((w) => locate(line, w));
  if (debit === undefined || credit === undefined || Math.abs(debit - credit) < 20) return null;
  // Sans Date ni Libellé, les deux mots doivent former des titres et non faire partie d'une phrase.
  const isTitle = (word: string) => line.cells.some((c) => c.text.length < 25 && normalize(c.text).startsWith(word));
  if ((date === undefined || label === undefined) && !(isTitle("debit") && isTitle("credit"))) return null;
  return { debit, credit, label: label ?? Math.min(debit, credit) - 320, single: false };
}

/** Titre Montant unique, pour les relevés sans colonnes Débit et Crédit. */
function readSingleColumn(line: PdfLine): Columns | null {
  const [date, label, amount] = ["date", "libelle", "montant"].map((w) => locate(line, w));
  if (date === undefined || amount === undefined || amount < date) return null;
  // Des titres tiennent dans plusieurs cellules et ne contiennent aucun chiffre.
  if (line.cells.length < 2 || /\d/.test(textOf(line))) return null;
  return { debit: amount, credit: amount, label: label ?? date + 80, single: true };
}

/** Numéro de compte placé sous son titre, dans l'encadré en haut du relevé. */
function findAccountNumber(lines: PdfLine[]): string | undefined {
  for (const [i, line] of lines.entries()) {
    const title = line.cells.find((c) => /^(n°|numero) (de |du )?compte\b/.test(normalize(c.text)));
    if (!title) continue;
    for (const next of lines.slice(i + 1, i + 3)) {
      const cell = next.cells.find((c) => /^\d[\d ]{7,}$/.test(c.text) && Math.abs(c.x - title.x) < 40);
      if (cell && next.page === line.page) return cell.text.replace(/ /g, "");
    }
  }
  return undefined;
}

/** Montant en fin de ligne, signé selon la colonne la plus proche ; null si la colonne est incertaine. */
function readAmount(line: PdfLine, columns: Columns): { cents: number | null; cell: Cell; start: number } | undefined {
  const cell = line.cells.at(-1);
  const match = cell && AMOUNT_END.exec(cell.text);
  if (!cell || !match) return undefined;
  const start = cell.text.length - match[0].trimStart().length;
  const middle = cell.x + (cell.width * (start + cell.text.length)) / 2 / cell.text.length;
  if (middle < Math.min(columns.debit, columns.credit) - 60) return undefined;
  if (columns.single) return { cents: parseAmount(match[1]!), cell, start };
  const [toDebit, toCredit] = [Math.abs(middle - columns.debit), Math.abs(middle - columns.credit)];
  const value = parseAmount(match[1]!);
  const sure = Math.abs(toDebit - toCredit) > Math.abs(columns.debit - columns.credit) * 0.2;
  return { cents: value === null || !sure ? null : toDebit < toCredit ? -value : value, cell, start };
}

export function parsePdfLines(lines: PdfLine[]): CsvResult {
  if (lines.length === 0)
    throw new StatementError("Ce PDF ne contient pas de texte. C'est sans doute un document scanné, illisible ici.");

  const result: CsvResult = { rows: [], errors: [] };
  // Un encadré « Date … Montant » ne doit pas être pris pour le tableau s'il existe Débit et Crédit.
  const findHeader = lines.some((l) => readColumns(l)) ? readColumns : readSingleColumn;
  let columns: Columns | null = null;
  let opening: number | undefined;
  let closing: number | undefined;
  const title: string[] = [];
  const totals: number[] = [];
  // Les libellés longs continuent sur les lignes suivantes, sans date ni montant.
  let open: { row: CsvResult["rows"][number]; page: number; y: number; labelX: number | undefined } | null = null;

  for (const [index, line] of lines.entries()) {
    const header = findHeader(line);
    if (header) {
      columns = header;
      open = null;
      continue;
    }
    const text = textOf(line);
    if (!columns) {
      title.push(normalize(text));
      continue;
    }
    const plain = normalize(text);
    const amount = readAmount(line, columns);

    if (/^(ancien |nouveau )?solde\b/.test(plain)) {
      open = null;
      if (amount?.cents == null) continue;
      if (plain.startsWith("nouveau")) {
        if (closing !== undefined) throw severalAccounts(lines);
        closing = amount.cents;
      } else if (opening === undefined) opening = amount.cents;
      else if (closing === undefined) closing = amount.cents;
      else throw severalAccounts(lines);
      continue;
    }

    if (!DATE_START.test(text) && amount?.cents) totals.push(Math.abs(amount.cents));

    const start = DATE_START.exec(text);
    if (start) {
      open = null;
      if (!amount) continue;
      const date = parseDate(start[1]!);
      const cells = line.cells.map((c) => (c === amount.cell ? c.text.slice(0, amount.start) : c.text));
      const label = cells.join(" ").trim().replace(DATE_START, "").replace(DATE_END, "").trim() || "Sans libellé";
      if (!date) result.errors.push({ line: index + 1, reason: `date illisible « ${start[1]} »` });
      else if (!amount.cents)
        result.errors.push({ line: index + 1, reason: `montant illisible ou mal placé pour « ${label} »` });
      else {
        const row = { date, label, amount: amount.cents, kind: guessKind(label, amount.cents) };
        result.rows.push(row);
        // La date occupe d'ordinaire sa propre cellule et le libellé commence à la suivante.
        const separate = DATE_START.exec(line.cells[0]!.text)?.[0].length === line.cells[0]!.text.length;
        open = { row, page: line.page, y: line.y, labelX: separate ? line.cells[1]?.x : undefined };
      }
      continue;
    }

    const first = line.cells[0]!;
    if (
      open &&
      !amount &&
      open.page === line.page &&
      open.y - line.y < 16 &&
      isUnderLabel(first, open.labelX, columns)
    ) {
      open.row.label += ` ${text}`;
      open.y = line.y;
    } else open = null;
  }

  if (!columns)
    throw new StatementError(
      "Ce PDF n'a pas la forme attendue : colonnes Date, Libellé et Montant (ou Débit et Crédit) introuvables.",
      describe(lines),
    );
  if (result.rows.length === 0 && result.errors.length === 0)
    throw new StatementError("Aucune opération trouvée dans ce PDF.", describe(lines));
  // Le libellé complet peut changer la déduction du type.
  for (const row of result.rows) row.kind = guessKind(row.label, row.amount);

  const sum = result.rows.reduce((total, r) => total + r.amount, 0);
  result.accountNumber = findAccountNumber(lines);
  result.opening = opening;
  result.closing = closing;
  // Seuls les titres comptent : l'en-tête d'un relevé contient aussi des adresses et des publicités.
  result.title = title.filter((t) => /^(votre |vos )?(releve|extrait|carte|livret|compte)/.test(t)).join("\n");
  if (lines.some((l) => !DATE_START.test(textOf(l)) && /boursorama|boursobank/.test(normalize(textOf(l)))))
    result.layout = "Boursorama";
  if ((opening === undefined || closing === undefined) && totals.includes(Math.abs(sum)))
    result.check = {
      ok: true,
      message: `Contrôle réussi : le total du relevé, ${formatMoney(Math.abs(sum))}, est exact.`,
    };
  else if (opening === undefined || closing === undefined)
    result.check = {
      ok: false,
      message: `Les soldes du relevé n'ont pas été trouvés, l'import n'a donc pas pu être contrôlé. Total lu : ${formatSigned(sum)}.`,
      structure: describe(lines),
    };
  else if (closing - opening !== sum)
    result.check = {
      ok: false,
      message: `Il manque sans doute des opérations : les soldes du relevé donnent ${formatSigned(closing - opening)}, les lignes lues ${formatSigned(sum)}.`,
      structure: describe(lines),
    };
  else
    result.check = {
      ok: true,
      message: `Contrôle réussi : les opérations lues expliquent exactement le passage de ${formatMoney(opening)} à ${formatMoney(closing)}.`,
    };
  return result;
}

/** Aligné sur le libellé de l'opération, ou à défaut placé sous la colonne Libellé. */
const isUnderLabel = (cell: Cell, labelX: number | undefined, columns: Columns) =>
  labelX !== undefined
    ? Math.abs(cell.x - labelX) < 12
    : cell.x > columns.label - 60 && cell.x < Math.min(columns.debit, columns.credit) - 30;

const severalAccounts = (lines: PdfLine[]) =>
  new StatementError("Ce PDF semble contenir plusieurs comptes. Importez un relevé par compte.", describe(lines));

const describe = (lines: PdfLine[]) =>
  lines.slice(0, 80).map((l) => l.cells.map((c) => ({ text: c.text, at: Math.round(c.x) })));
