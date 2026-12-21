import type { FinanceData, Goal, Transaction } from "./types";

export const monthOf = (t: Pick<Transaction, "date">) => t.date.slice(0, 7);

export function shiftMonth(month: string, delta: number): string {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** Tous les mois de `from` à `to` inclus, dans l'ordre chronologique. */
export function monthRange(from: string, to: string): string[] {
  const months: string[] = [];
  for (let m = from; m <= to; m = shiftMonth(m, 1)) months.push(m);
  return months;
}

export interface MonthStats {
  month: string;
  income: number;
  expenses: number;
  /** Versements vers l'épargne moins retraits. */
  savings: number;
  /** savings / income ; null sans revenu, le taux n'étant alors pas défini. */
  savingsRate: number | null;
}

export function monthStats(transactions: Transaction[], month: string): MonthStats {
  let income = 0;
  let expenses = 0;
  let savings = 0;
  for (const t of transactions) {
    if (monthOf(t) !== month) continue;
    if (t.kind === "income") income += t.amount;
    else if (t.kind === "expense") expenses -= t.amount;
    else savings -= t.amount;
  }
  return { month, income, expenses, savings, savingsRate: income > 0 ? savings / income : null };
}

export const goalSaved = (goal: Goal, transactions: Transaction[]) =>
  transactions.reduce((sum, t) => (t.kind === "savings" && t.goalId === goal.id ? sum - t.amount : sum), goal.initial);

export function balances({ initialBalance, transactions, goals }: FinanceData) {
  let checking = initialBalance;
  let savings = goals.reduce((sum, g) => sum + g.initial, 0);
  for (const t of transactions) {
    checking += t.amount;
    if (t.kind === "savings") savings -= t.amount;
  }
  // Un virement d'épargne déplace l'argent sans changer le total.
  return { checking, savings, total: checking + savings };
}
