import { isValidDate } from "./format";
import type { FinanceData } from "./types";

export const STORAGE_KEY = "suivi-financier";
export const BACKUP_KEY = `${STORAGE_KEY}:illisible`;

export const defaultData = (): FinanceData => ({
  version: 1,
  initialBalance: 0,
  transactions: [],
  goals: [
    { id: "fonds-urgence", name: "Fonds d'urgence", target: 300_000, initial: 0 },
    { id: "vacances", name: "Vacances", target: 150_000, initial: 0 },
  ],
});

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isCents = (v: unknown): v is number => Number.isSafeInteger(v);

export function isFinanceData(v: unknown): v is FinanceData {
  return (
    isRecord(v) &&
    v.version === 1 &&
    isCents(v.initialBalance) &&
    Array.isArray(v.transactions) &&
    v.transactions.every(
      (t) =>
        isRecord(t) &&
        typeof t.id === "string" &&
        typeof t.date === "string" &&
        isValidDate(t.date) &&
        typeof t.label === "string" &&
        isCents(t.amount) &&
        (t.kind === "income" || t.kind === "expense" || t.kind === "savings") &&
        (t.goalId === undefined || typeof t.goalId === "string"),
    ) &&
    Array.isArray(v.goals) &&
    v.goals.every(
      (g) =>
        isRecord(g) &&
        typeof g.id === "string" &&
        typeof g.name === "string" &&
        isCents(g.target) &&
        g.target > 0 &&
        isCents(g.initial),
    )
  );
}

export function loadData(): { data: FinanceData; warning: string | null } {
  let raw: string | null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    return { data: defaultData(), warning: null }; // L'échec sera signalé à la première écriture.
  }
  if (raw === null) return { data: defaultData(), warning: null };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (isFinanceData(parsed)) return { data: parsed, warning: null };
  } catch {
    // JSON invalide : traité comme des données illisibles ci-dessous.
  }
  try {
    localStorage.setItem(BACKUP_KEY, raw);
  } catch {
    // Pas de place pour la copie : rien de plus à tenter.
  }
  return {
    data: defaultData(),
    warning: `Les données enregistrées étaient illisibles. L'application repart de zéro ; une copie est conservée dans le localStorage sous « ${BACKUP_KEY} ».`,
  };
}

/** Renvoie false si le navigateur refuse l'écriture (quota atteint, stockage bloqué). */
export function saveData(data: FinanceData): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}
