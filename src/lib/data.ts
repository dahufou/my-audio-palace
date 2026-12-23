// Module partagé avec le serveur, que Node exécute sans compilation : d'où les extensions .ts.
import { isValidDate, shiftDay, today } from "./format.ts";
import { SAVINGS_TYPES, type FinanceData } from "./types.ts";

const MAIN_ACCOUNT = "compte-principal";

export const defaultData = (): FinanceData => ({
  version: 3,
  accounts: [{ id: MAIN_ACCOUNT, name: "Compte courant", initial: 0 }],
  savings: [],
  transactions: [],
  goals: [
    { id: "fonds-urgence", name: "Fonds d'urgence", target: 300_000, initial: 0 },
    { id: "vacances", name: "Vacances", target: 150_000, initial: 0 },
  ],
});

/** Repart de zéro. Les livrets gardés retrouvent leur solde saisi, avant les virements importés. */
export const clearedData = (d: FinanceData, keepSavings: boolean): FinanceData =>
  keepSavings ? { ...defaultData(), savings: d.savings, goals: d.goals } : defaultData();

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isOptionalId = (v: unknown) => v === undefined || typeof v === "string";
const isCents = (v: unknown): v is number => Number.isSafeInteger(v);

export function isFinanceData(v: unknown): v is FinanceData {
  if (!isRecord(v) || !Array.isArray(v.accounts) || v.accounts.length === 0) return false;
  const accountIds = new Set(v.accounts.map((a) => (isRecord(a) ? a.id : undefined)));
  return (
    v.version === 3 &&
    v.accounts.every(
      (a) => isRecord(a) && typeof a.id === "string" && typeof a.name === "string" && isCents(a.initial),
    ) &&
    Array.isArray(v.savings) &&
    v.savings.every(
      (s) =>
        isRecord(s) &&
        typeof s.id === "string" &&
        typeof s.name === "string" &&
        typeof s.type === "string" &&
        Object.hasOwn(SAVINGS_TYPES, s.type) &&
        isCents(s.balance) &&
        typeof s.balanceDate === "string" &&
        isValidDate(s.balanceDate),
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
        (t.kind === "income" ||
          t.kind === "expense" ||
          t.kind === "savings" ||
          t.kind === "transfer" ||
          t.kind === "card") &&
        (t.card === undefined || t.card === true) &&
        // Un livret ou un objectif supprimé entre-temps est simplement ignoré.
        isOptionalId(t.goalId) &&
        isOptionalId(t.savingsId),
    ) &&
    Array.isArray(v.goals) &&
    v.goals.every(
      (g) =>
        isRecord(g) &&
        typeof g.id === "string" &&
        typeof g.name === "string" &&
        isCents(g.target) &&
        g.target > 0 &&
        isCents(g.initial) &&
        isOptionalId(g.savingsId),
    )
  );
}

/**
 * Avant la version 3, l'épargne était la somme déjà épargnée des objectifs et des virements.
 * On la place dans un livret unique pour que le solde total ne change pas.
 */
function addSavings(v: Record<string, unknown>): Record<string, unknown> {
  const goals = (Array.isArray(v.goals) ? v.goals : []).filter(isRecord);
  const transactions = (Array.isArray(v.transactions) ? v.transactions : []).filter(isRecord);
  const balance = goals.reduce((sum, g) => sum + Number(g.initial), 0);
  if (balance === 0) return { ...v, version: 3, savings: [] };
  const first = transactions
    .filter((t) => t.kind === "savings")
    .map((t) => String(t.date))
    .sort()[0];
  const account = {
    id: "epargne-principale",
    name: "Épargne",
    type: "livret",
    balance,
    balanceDate: first && isValidDate(first) ? shiftDay(first, -1) : today(),
  };
  return {
    ...v,
    version: 3,
    savings: [account],
    transactions: transactions.map((t) => (t.kind === "savings" ? { ...t, savingsId: account.id } : t)),
  };
}

/** Valide des données enregistrées et convertit celles des versions précédentes. */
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
  if (isRecord(v) && v.version === 2) v = addSavings(v);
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
