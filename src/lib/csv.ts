import Papa from "papaparse";
import { parseAmount, parseDate } from "./format";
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
}

const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase();

const HEADERS = {
  date: ["date", "date operation", "date d'operation", "date de l'operation", "date comptable"],
  label: ["libelle", "libelle operation", "libelle de l'operation", "description"],
  amount: ["montant", "montant (eur)", "montant (€)", "montant eur", "montant(euros)", "montant en euros"],
};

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
  for (const delimiter of [";", ",", "\t", "|"]) {
    const lines = Papa.parse<string[]>(text, { delimiter }).data;
    // Certaines banques placent des lignes d'information avant l'en-tête.
    for (let h = 0; h < Math.min(lines.length, 20); h++) {
      const cells = lines[h]!.map(normalize);
      const find = (names: string[]) => cells.findIndex((c) => names.includes(c));
      const cols = { date: find(HEADERS.date), label: find(HEADERS.label), amount: find(HEADERS.amount) };
      if (cols.date >= 0 && cols.label >= 0 && cols.amount >= 0) return readRows(lines, h, cols);
    }
  }
  throw new Error("Colonnes introuvables. Le fichier doit contenir une ligne d'en-tête avec Date, Libellé et Montant.");
}

function readRows(lines: string[][], header: number, cols: { date: number; label: number; amount: number }): CsvResult {
  const result: CsvResult = { rows: [], errors: [] };
  const width = lines[header]!.length;
  for (let i = header + 1; i < lines.length; i++) {
    const cells = lines[i]!;
    if (cells.every((c) => !c.trim())) continue;
    const fail = (reason: string) => result.errors.push({ line: i + 1, reason });

    // Ex. "01/02/2026,Courses,-12,50" : sans ce contrôle, on importerait -12 €.
    if (cells.slice(width).some((c) => c.trim())) {
      fail("trop de colonnes (virgule décimale sans guillemets ?)");
      continue;
    }
    const date = parseDate(cells[cols.date] ?? "");
    const amount = parseAmount(cells[cols.amount] ?? "");
    if (!date) fail(`date illisible « ${cells[cols.date] ?? ""} »`);
    else if (amount === null) fail(`montant illisible « ${cells[cols.amount] ?? ""} »`);
    else if (amount === 0) fail("montant nul");
    else {
      const label = (cells[cols.label] ?? "").replace(/\s+/g, " ").trim() || "Sans libellé";
      result.rows.push({ date, label, amount, kind: guessKind(label, amount) });
    }
  }
  return result;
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
