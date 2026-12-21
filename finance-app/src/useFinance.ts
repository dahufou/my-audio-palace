import { useEffect, useRef, useState } from "react";
import { loadData, saveData, STORAGE_KEY } from "./lib/storage";
import type { FinanceData, Goal, Transaction } from "./lib/types";

const newId = () =>
  // randomUUID n'existe qu'en contexte sécurisé (https ou localhost).
  crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

export function useFinance() {
  const [loaded] = useState(loadData);
  const [data, setData] = useState(loaded.data);
  const [saveFailed, setSaveFailed] = useState(false);

  const latest = useRef(loaded.data);

  // On n'écrit que sur action de l'utilisateur, jamais au chargement : un onglet qui
  // s'ouvre pourrait sinon écraser une modification faite au même moment dans un autre.
  function update(change: (d: FinanceData) => FinanceData) {
    latest.current = change(latest.current);
    setData(latest.current);
    setSaveFailed(!saveData(latest.current));
  }

  // Garde plusieurs onglets synchronisés, pour qu'aucun n'écrase les ajouts de l'autre.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY && e.key !== null) return;
      latest.current = loadData().data;
      setData(latest.current);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  return {
    data,
    loadWarning: loaded.warning,
    saveFailed,
    addTransactions: (items: Omit<Transaction, "id">[]) =>
      update((d) => ({
        ...d,
        transactions: [...d.transactions, ...items.map((t) => ({ ...t, id: newId() }))],
      })),
    updateTransaction: (id: string, item: Omit<Transaction, "id">) =>
      update((d) => ({
        ...d,
        transactions: d.transactions.map((t) => (t.id === id ? { ...item, id } : t)),
      })),
    deleteTransaction: (id: string) =>
      update((d) => ({ ...d, transactions: d.transactions.filter((t) => t.id !== id) })),
    saveGoal: (goal: Omit<Goal, "id">, id?: string) =>
      update((d) => ({
        ...d,
        goals: id ? d.goals.map((g) => (g.id === id ? { ...goal, id } : g)) : [...d.goals, { ...goal, id: newId() }],
      })),
    deleteGoal: (id: string) =>
      update((d) => ({
        ...d,
        goals: d.goals.filter((g) => g.id !== id),
        transactions: d.transactions.map((t) => (t.goalId === id ? { ...t, goalId: undefined } : t)),
      })),
    setInitialBalance: (initialBalance: number) => update((d) => ({ ...d, initialBalance })),
  };
}
