export type Kind = "income" | "expense" | "savings";

export interface Transaction {
  id: string;
  /** Date ISO locale, AAAA-MM-JJ. */
  date: string;
  label: string;
  /**
   * Montant en centimes, signé comme sur le relevé du compte courant :
   * revenu > 0, dépense < 0, versement vers l'épargne < 0, retrait d'épargne > 0.
   */
  amount: number;
  kind: Kind;
  /** Objectif alimenté, uniquement pour les virements d'épargne. */
  goalId?: string;
}

export interface Goal {
  id: string;
  name: string;
  /** Centimes. */
  target: number;
  /** Somme déjà épargnée avant le début du suivi, en centimes. */
  initial: number;
}

export interface FinanceData {
  version: 1;
  /** Solde du compte courant avant la première opération, en centimes. */
  initialBalance: number;
  transactions: Transaction[];
  goals: Goal[];
}

export const KIND_LABELS: Record<Kind, string> = {
  income: "Revenu",
  expense: "Dépense",
  savings: "Virement d'épargne",
};
