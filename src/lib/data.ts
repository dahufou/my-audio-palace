// Module partagé avec le serveur, que Node exécute sans compilation : d'où les extensions .ts.
import { isValidDate } from "./format.ts";
import type { FinanceData } from "./types.ts";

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

/** Lit une sauvegarde : fichier téléchargé depuis l'application ou copie faite par le serveur. */
export function parseBackup(text: string): FinanceData | null {
  try {
    const parsed: unknown = JSON.parse(text);
    if (isFinanceData(parsed)) return parsed;
    if (isRecord(parsed) && isFinanceData(parsed.data)) return parsed.data;
  } catch {
    // JSON invalide : même réponse qu'un contenu inattendu.
  }
  return null;
}

/** Données de la première version de l'application, qui enregistrait dans le navigateur. */
export function browserData(): FinanceData | null {
  try {
    return parseBackup(localStorage.getItem("suivi-financier") ?? "");
  } catch {
    return null; // Stockage bloqué par le navigateur.
  }
}
