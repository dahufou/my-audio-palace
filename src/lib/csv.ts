import Papa from "papaparse";
import { normalize, parseAmount, parseDate } from "./format";
import { StatementError, type Structure } from "./statementError";
import type { Kind, Transaction } from "./types";

export interface CsvRow {
  date: string;
  label: string;
  amount: number;
  kind: Kind;
}

export interface CsvResult {
  rows: CsvRow[];
  errors: { line: number; reason: string }[];
  /** Comparaison avec les soldes imprimés, pour un relevé PDF. */
  check?: { ok: boolean; message: string; structure?: Structure };
}

/** Titres de colonnes reconnus, après suppression des accents et des majuscules. */
const HEADERS = {
  date: /^date( ?op|( d.| de l.| )operation| comptable)?$/,
  label: /^(libelle\b.*|label|description)$/,
  amount: /^(montant\b.*|amount)$/,
  debit: /^debit\b/,
  credit: /^credit\b/,
};
type Columns = Record<keyof typeof HEADERS, number>;

function findColumns(cells: string[]): Columns | null {
  const titles = cells.map((c) => normalize(c).replace(/\s+/g, " "));
  const find = (pattern: RegExp) => titles.findIndex((t) => pattern.test(t));
  const cols = {
    date: find(HEADERS.date),
    label: find(HEADERS.label),
    amount: find(HEADERS.amount),
    debit: find(HEADERS.debit),
    credit: find(HEADERS.credit),
  };
  const hasAmount = cols.amount >= 0 || (cols.debit >= 0 && cols.credit >= 0);
  return cols.date >= 0 && cols.label >= 0 && hasAmount ? cols : null;
}

const SAVINGS = /\b(epargne|livret|ldds?|lep|pel|cel|pea|assurance[ -]vie)\b/;
const NOT_SAVINGS = /\b(interets?|frais|cotisation)\b/;

export function guessKind(label: string, amount: number): Kind {
  const l = normalize(label);
  if (SAVINGS.test(l) && !NOT_SAVINGS.test(l)) return "savings";
  return amount > 0 ? "income" : "expense";
}

/** Beaucoup de banques françaises exportent en Windows-1252 et non en UTF-8. */
export function decodeCsv(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

export function parseCsv(text: string): CsvResult {
  const tables = [";", ",", "\t", "|"].map((delimiter) => Papa.parse<string[]>(text, { delimiter }).data);
  const table = tables.find((lines) => headerIndex(lines) >= 0);
  // Sans en-tête reconnu, on garde le découpage qui donne le plus de colonnes pour décrire le fichier.
  const width = (lines: string[][]) => lines.reduce((sum, cells) => sum + cells.length, 0);
  return parseTable(table ?? tables.toSorted((a, b) => width(b) - width(a))[0]!, true);
}

/** Certaines banques placent des lignes d'information avant l'en-tête. */
const headerIndex = (lines: string[][]) => lines.slice(0, 40).findIndex((cells) => findColumns(cells) !== null);

/** `strictWidth` : refuse les lignes plus longues que l'en-tête, signe d'un CSV mal découpé. */
export function parseTable(lines: string[][], strictWidth = false): CsvResult {
  const header = headerIndex(lines);
  const structure = () => lines.slice(0, 40).map((cells) => cells.map((text) => ({ text })));
  if (header < 0)
    throw new StatementError(
      "Colonnes introuvables. Le fichier doit contenir une ligne d'en-tête avec Date, Libellé et Montant (ou Débit et Crédit).",
      structure(),
    );
  const cols = findColumns(lines[header]!)!;
  const result: CsvResult = { rows: [], errors: [] };
  const width = lines[header]!.length;
  for (let i = header + 1; i < lines.length; i++) {
    const cells = lines[i]!;
    if (cells.every((c) => !c.trim())) continue;
    if (findColumns(cells))
      throw new StatementError("Ce fichier contient plusieurs comptes ou cartes. Exportez-les un par un.", structure());
    const fail = (reason: string) => result.errors.push({ line: i + 1, reason });

    // Ex. "01/02/2026,Courses,-12,50" : sans ce contrôle, on importerait -12 €.
    if (strictWidth && cells.slice(width).some((c) => c.trim())) {
      fail("trop de colonnes (virgule décimale sans guillemets ?)");
      continue;
    }
    const date = parseDate(cells[cols.date] ?? "");
    const { amount, raw } = readAmount(cells, cols);
    if (!date) fail(`date illisible « ${cells[cols.date] ?? ""} »`);
    else if (amount === null) fail(`montant illisible « ${raw} »`);
    else if (amount === 0) fail("montant nul");
    else {
      const label = (cells[cols.label] ?? "").replace(/\s+/g, " ").trim() || "Sans libellé";
      result.rows.push({ date, label, amount, kind: guessKind(label, amount) });
    }
  }
  return result;
}

function readAmount(cells: string[], cols: Columns): { amount: number | null; raw: string } {
  if (cols.amount >= 0) {
    const raw = cells[cols.amount] ?? "";
    return { amount: parseAmount(raw), raw };
  }
  const debit = (cells[cols.debit] ?? "").trim();
  const credit = (cells[cols.credit] ?? "").trim();
  const [out, into] = [parseAmount(debit || "0"), parseAmount(credit || "0")];
  // Selon les banques, le débit est écrit avec ou sans signe moins.
  const readable = (debit || credit) && out !== null && into !== null && !(out && into);
  return { amount: readable ? Math.abs(into) - Math.abs(out) : null, raw: [debit, credit].filter(Boolean).join(" / ") };
}

/**
 * Indique, pour chaque ligne, si elle est déjà enregistrée. On compte les occurrences :
 * deux cafés identiques le même jour dans un fichier restent deux opérations.
 */
export function findDuplicates(rows: CsvRow[], existing: Transaction[]): boolean[] {
  const key = (r: Pick<CsvRow, "date" | "label" | "amount">) => `${r.date}|${r.amount}|${normalize(r.label)}`;
  const counts = new Map<string, number>();
  for (const t of existing) counts.set(key(t), (counts.get(key(t)) ?? 0) + 1);
  return rows.map((r) => {
    const left = counts.get(key(r)) ?? 0;
    if (left > 0) counts.set(key(r), left - 1);
    return left > 0;
  });
}

const TRANSFER = /\b(vir|virt|virement)\b/;
const MAX_DAYS = 3;

/**
 * Repère les virements entre comptes : pour chaque ligne importée dans `accountId`, renvoie
 * l'opération de montant opposé déjà présente dans un autre compte à trois jours près, si les
 * deux libellés parlent de virement. Chaque opération ne sert qu'une fois.
 */
export function findTransfers(
  rows: CsvRow[],
  accountId: string,
  transactions: Transaction[],
): (Transaction | undefined)[] {
  const isTransfer = (label: string) => TRANSFER.test(normalize(label));
  const candidates = transactions.filter(
    (t) => t.accountId !== accountId && t.kind !== "savings" && (t.kind === "transfer" || isTransfer(t.label)),
  );
  const used = new Set<string>();
  return rows.map((row) => {
    if (row.kind === "savings" || !isTransfer(row.label)) return undefined;
    const distance = (t: Transaction) => Math.abs(Date.parse(t.date) - Date.parse(row.date)) / 86_400_000;
    const match = candidates
      .filter((t) => !used.has(t.id) && t.amount === -row.amount && distance(t) <= MAX_DAYS)
      .sort((a, b) => distance(a) - distance(b))[0];
    if (match) used.add(match.id);
    return match;
  });
}
