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
  /** `harmless` : la ligne ne peut pas fausser le total (montant nul, ligne de pied sans date). */
  errors: { line: number; reason: string; harmless?: boolean }[];
  /** Texte placé avant les titres de colonnes, sans accents ni majuscules. */
  title?: string;
  /** Numéro de compte lu dans un PDF. */
  accountNumber?: string;
  /** Banque reconnue à ses titres de colonnes. */
  layout?: "Crédit Agricole" | "Boursorama";
  /** Soldes avant et après les opérations du relevé, en centimes. */
  opening?: number;
  closing?: number;
  closingDate?: string;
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

export function parseCsv(text: string): CsvResult[] {
  const tables = [";", ",", "\t", "|"].map((delimiter) => Papa.parse<string[]>(text, { delimiter }).data);
  const table = tables.find((lines) => headerIndex(lines) >= 0);
  // Sans en-tête reconnu, on garde le découpage qui donne le plus de colonnes pour décrire le fichier.
  const width = (lines: string[][]) => lines.reduce((sum, cells) => sum + cells.length, 0);
  return parseTables(table ?? tables.toSorted((a, b) => width(b) - width(a))[0]!, true);
}

/** Certaines banques placent des lignes d'information avant l'en-tête. */
const headerIndex = (lines: string[][]) => lines.slice(0, 40).findIndex((cells) => findColumns(cells) !== null);

/**
 * Lit chaque compte du tableau : une banque peut en mettre plusieurs à la suite, avec leurs titres.
 * `strictWidth` : refuse les lignes plus longues que l'en-tête, signe d'un CSV mal découpé.
 */
export function parseTables(lines: string[][], strictWidth = false): CsvResult[] {
  const first = headerIndex(lines);
  if (first < 0)
    throw new StatementError(
      "Colonnes introuvables. Le fichier doit contenir une ligne d'en-tête avec Date, Libellé et Montant (ou Débit et Crédit).",
      lines.slice(0, 40).map((cells) => cells.map((text) => ({ text }))),
    );
  const headers = lines.flatMap((cells, i) => (i >= first && findColumns(cells) ? [i] : []));
  let start = 0;
  return headers.map((header, n) => {
    const cols = findColumns(lines[header]!)!;
    let end = headers[n + 1] ?? lines.length;
    // Les lignes sans date juste avant l'en-tête suivant présentent le compte suivant.
    if (n + 1 < headers.length) while (end > header + 1 && !parseDate(lines[end - 1]![cols.date] ?? "")) end--;
    const result = readRows(lines, header, end, cols, strictWidth);
    const intro = lines.slice(start, header);
    start = end;
    result.title = intro.map((cells) => normalize(cells.join(" ")).replace(/\s+/g, " ").trim()).join("\n");
    const titles = lines[header]!.map(normalize);
    if (titles.includes("debit euros") && titles.includes("credit euros")) result.layout = "Crédit Agricole";
    if (titles.includes("dateop") && titles.includes("dateval")) result.layout = "Boursorama";
    const balance = readBalance(intro);
    if (balance) {
      result.closing = balance.cents;
      result.closingDate = balance.date;
      // Avec une ligne illisible, le solde de départ calculé serait faux.
      if (result.errors.every((e) => e.harmless))
        result.opening = balance.cents - result.rows.reduce((s, r) => s + r.amount, 0);
    }
    return result;
  });
}

/** Ligne « Solde au 22/12/2026 : 1 234,56 € » placée avant le tableau. */
function readBalance(intro: string[][]): { cents: number; date?: string } | undefined {
  for (const cells of intro) {
    const text = cells.join(" ").replace(/\s+/g, " ").trim();
    if (!/^solde\b/.test(normalize(text))) continue;
    const rest = text.replace(/\d{2}\/\d{2}\/\d{4}|\d{4}-\d{2}-\d{2}/, "|");
    const amount = /[-+]?\s?\d[\d\s.\u00a0\u202f]*(?:[.,]\d{1,2})?\s*(?:€|eur)?\s*$/i.exec(rest)?.[0];
    const cents = amount === undefined ? null : parseAmount(amount.trim());
    const date = /\d{2}\/\d{2}\/\d{4}|\d{4}-\d{2}-\d{2}/.exec(text)?.[0];
    if (cents !== null) return { cents, date: (date && parseDate(date)) || undefined };
  }
  return undefined;
}

function readRows(lines: string[][], header: number, end: number, cols: Columns, strictWidth: boolean): CsvResult {
  const result: CsvResult = { rows: [], errors: [] };
  const width = lines[header]!.length;
  for (let i = header + 1; i < end; i++) {
    const cells = lines[i]!;
    if (cells.every((c) => !c.trim())) continue;
    const fail = (reason: string, harmless = false) => result.errors.push({ line: i + 1, reason, harmless });

    // Ex. "01/02/2026,Courses,-12,50" : sans ce contrôle, on importerait -12 €.
    if (strictWidth && cells.slice(width).some((c) => c.trim())) {
      fail("trop de colonnes (virgule décimale sans guillemets ?)");
      continue;
    }
    const date = parseDate(cells[cols.date] ?? "");
    const { amount, raw } = readAmount(cells, cols);
    if (!(cells[cols.date] ?? "").trim()) fail("ligne sans date", true);
    else if (!date) fail(`date illisible « ${cells[cols.date] ?? ""} »`);
    else if (amount === null) fail(`montant illisible « ${raw} »`);
    else if (amount === 0) fail("montant nul", true);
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
