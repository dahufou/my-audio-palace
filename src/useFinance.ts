import { useEffect, useState, useSyncExternalStore } from "react";
import { SyncStore } from "./lib/sync";
import type { FinanceData, Goal, Transaction } from "./lib/types";

const newId = () =>
  // randomUUID n'existe qu'en contexte sécurisé (https ou localhost).
  crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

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
    replaceAll: (data: FinanceData) => update(() => data),
    addTransactions: (items: Omit<Transaction, "id">[]) => {
      const added = items.map((t) => ({ ...t, id: newId() }));
      update((d) => ({ ...d, transactions: addMissing(d.transactions, added) }));
    },
    updateTransaction: (id: string, item: Omit<Transaction, "id">) =>
      update((d) => ({
        ...d,
        transactions: d.transactions.map((t) => (t.id === id ? { ...item, id } : t)),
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
    setInitialBalance: (initialBalance: number) => update((d) => ({ ...d, initialBalance })),
  };
}
