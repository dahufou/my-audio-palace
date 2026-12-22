// Module partagé avec le serveur, que Node exécute sans compilation : d'où les extensions .ts.
import { isValidDate } from "./format.ts";
import type { FinanceData } from "./types.ts";

const MAIN_ACCOUNT = "compte-principal";

export const defaultData = (): FinanceData => ({
  version: 2,
  accounts: [{ id: MAIN_ACCOUNT, name: "Compte courant", initial: 0 }],
  transactions: [],
  goals: [
    { id: "fonds-urgence", name: "Fonds d'urgence", target: 300_000, initial: 0 },
    { id: "vacances", name: "Vacances", target: 150_000, initial: 0 },
  ],
});

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isCents = (v: unknown): v is number => Number.isSafeInteger(v);

export function isFinanceData(v: unknown): v is FinanceData {
  if (!isRecord(v) || !Array.isArray(v.accounts) || v.accounts.length === 0) return false;
  const accountIds = new Set(v.accounts.map((a) => (isRecord(a) ? a.id : undefined)));
  return (
    v.version === 2 &&
    v.accounts.every(
      (a) => isRecord(a) && typeof a.id === "string" && typeof a.name === "string" && isCents(a.initial),
    ) &&
    Array.isArray(v.transactions) &&
    v.transactions.every(
      (t) =>
        isRecord(t) &&
        typeof t.id === "string" &&
        accountIds.has(t.accountId) &&
        typeof t.date === "string" &&
        isValidDate(t.date) &&
        typeof t.label === "string" &&
        isCents(t.amount) &&
        (t.kind === "income" || t.kind === "expense" || t.kind === "savings" || t.kind === "transfer") &&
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

/** Valide des données enregistrées et convertit celles d'avant la gestion de plusieurs comptes. */
export function readFinanceData(v: unknown): FinanceData | null {
  if (isRecord(v) && v.version === 1 && Array.isArray(v.transactions)) {
    const { initialBalance, ...rest } = v;
    v = {
      ...rest,
      version: 2,
      accounts: [{ id: MAIN_ACCOUNT, name: "Compte courant", initial: initialBalance }],
      transactions: v.transactions.map((t: unknown) => (isRecord(t) ? { ...t, accountId: MAIN_ACCOUNT } : t)),
    };
  }
  return isFinanceData(v) ? v : null;
}

/** Lit une sauvegarde : fichier téléchargé depuis l'application ou copie faite par le serveur. */
export function parseBackup(text: string): FinanceData | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return readFinanceData(isRecord(parsed) && "data" in parsed ? parsed.data : parsed);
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
