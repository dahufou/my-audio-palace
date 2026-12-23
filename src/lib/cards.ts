import type { Transaction } from "./types";

const DAY = 86_400_000;

/**
 * Cartes à débit différé. Les achats (`card`) sont les vraies dépenses ; le prélèvement mensuel
 * (type « card ») ne fait que les régler. S'il dépasse les achats connus, faute de relevé de
 * carte, la différence reste une dépense : rien n'est compté deux fois, rien ne disparaît.
 */
export function settleCards(transactions: Transaction[]) {
  const owed = new Map<string, number>();
  const uncovered = new Map<string, number>();
  const events = transactions
    .filter((t) => t.card || t.kind === "card")
    // Le même jour, les achats passent avant le prélèvement.
    .sort((a, b) => a.date.localeCompare(b.date) || Number(a.kind === "card") - Number(b.kind === "card"));
  for (const t of events) {
    const before = owed.get(t.accountId) ?? 0;
    if (t.kind === "card") {
      const covered = Math.min(-t.amount, Math.max(0, before));
      owed.set(t.accountId, before - covered);
      uncovered.set(t.id, -t.amount - covered);
    } else owed.set(t.accountId, before - t.amount);
  }
  return {
    /** Achats pas encore prélevés, par compte. */
    owed,
    /** Mêmes opérations, chaque prélèvement étant réduit à sa part sans détail connu. */
    effective: transactions.map((t) =>
      t.kind === "card" ? { ...t, kind: "expense" as const, amount: -(uncovered.get(t.id) ?? 0) } : t,
    ),
  };
}

/** Achats trop anciens pour attendre encore leur prélèvement : il n'a sans doute pas été reconnu. */
export function overdueCards(transactions: Transaction[], accountId: string): number {
  const own = transactions.filter((t) => t.accountId === accountId);
  const last = own.reduce((max, t) => (!t.card && t.date > max ? t.date : max), "");
  if (!last) return 0;
  const recent = own
    .filter((t) => t.card && Date.parse(last) - Date.parse(t.date) <= 65 * DAY)
    .reduce((sum, t) => sum - t.amount, 0);
  return Math.max(0, (settleCards(own).owed.get(accountId) ?? 0) - Math.max(0, recent));
}
