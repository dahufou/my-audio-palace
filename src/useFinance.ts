import { useEffect, useState, useSyncExternalStore } from "react";
import { applyImport, type ImportPlan } from "./lib/import";
import { attachTransfers } from "./lib/savings";
import { clearedData } from "./lib/data";
import { SyncStore } from "./lib/sync";
import type { Account, FinanceData, Goal, SavingsAccount, Transaction } from "./lib/types";

export const newId = () =>
  // randomUUID n'existe qu'en contexte sécurisé (https ou localhost).
  crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

/** Si le compte vient d'être supprimé sur un autre appareil, on garde l'opération dans le premier. */
const withAccount = <T extends { accountId: string }>(d: FinanceData, t: T): T =>
  d.accounts.some((a) => a.id === t.accountId) ? t : { ...t, accountId: d.accounts[0]!.id };

/** Ajoute les éléments absents : réappliqué après une coupure, l'ajout ne crée pas de doublon. */
const addMissing = <T extends { id: string }>(list: T[], items: T[]) => {
  const known = new Set(list.map((x) => x.id));
  return [...list, ...items.filter((x) => !known.has(x.id))];
};

export type Finance = ReturnType<typeof useFinance>;

export function useFinance() {
  const [store] = useState(() => new SyncStore());
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const { update } = store;

  useEffect(() => {
    void store.load();
    // Récupère ce qui a été saisi sur un autre appareil quand on revient sur la page.
    const onVisible = () => {
      if (document.visibilityState === "visible" && store.getState().status !== "login") void store.load();
    };
    const onLeave = (e: BeforeUnloadEvent) => {
      if (store.hasPending()) e.preventDefault();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    window.addEventListener("beforeunload", onLeave);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("beforeunload", onLeave);
    };
  }, [store]);

  return {
    ...state,
    reload: store.load,
    login: store.login,
    logout: store.logout,
    clearAll: (keepSavings: boolean) => update((d) => clearedData(d, keepSavings)),
    replaceAll: (data: FinanceData) => update(() => data),
    addTransactions: (items: Omit<Transaction, "id">[]) => {
      const added = items.map((t) => ({ ...t, id: newId() }));
      update((d) => ({
        ...d,
        transactions: addMissing(
          d.transactions,
          added.map((t) => withAccount(d, t)),
        ),
      }));
    },
    importPlan: (plan: ImportPlan) => update((d) => attachTransfers(applyImport(d, plan))),
    updateTransaction: (id: string, item: Omit<Transaction, "id">) =>
      update((d) => ({
        ...d,
        transactions: d.transactions.map((t) => (t.id === id ? withAccount(d, { ...item, id }) : t)),
      })),
    deleteTransaction: (id: string) =>
      update((d) => ({ ...d, transactions: d.transactions.filter((t) => t.id !== id) })),
    saveGoal: (goal: Omit<Goal, "id">, id?: string) => {
      const saved = { ...goal, id: id ?? newId() };
      update((d) => ({
        ...d,
        goals: id ? d.goals.map((g) => (g.id === id ? saved : g)) : addMissing(d.goals, [saved]),
      }));
    },
    deleteGoal: (id: string) =>
      update((d) => ({
        ...d,
        goals: d.goals.filter((g) => g.id !== id),
        transactions: d.transactions.map((t) => (t.goalId === id ? { ...t, goalId: undefined } : t)),
      })),
    saveAccount: (account: Omit<Account, "id">, id?: string) => {
      const saved = { ...account, id: id ?? newId() };
      update((d) => ({
        ...d,
        accounts: id ? d.accounts.map((a) => (a.id === id ? saved : a)) : addMissing(d.accounts, [saved]),
      }));
    },
    saveSavings: (account: Omit<SavingsAccount, "id">, id?: string) => {
      const saved = { ...account, id: id ?? newId() };
      update((d) =>
        attachTransfers({
          ...d,
          savings: id ? d.savings.map((s) => (s.id === id ? saved : s)) : addMissing(d.savings, [saved]),
        }),
      );
    },
    deleteSavings: (id: string) =>
      update((d) => ({
        ...d,
        savings: d.savings.filter((s) => s.id !== id),
        transactions: d.transactions.map((t) => (t.savingsId === id ? { ...t, savingsId: undefined } : t)),
        goals: d.goals.map((g) => (g.savingsId === id ? { ...g, savingsId: undefined } : g)),
      })),
    deleteAccount: (id: string) =>
      update((d) =>
        d.accounts.some((a) => a.id !== id)
          ? {
              ...d,
              accounts: d.accounts.filter((a) => a.id !== id),
              transactions: d.transactions.filter((t) => t.accountId !== id),
            }
          : d,
      ),
  };
}
