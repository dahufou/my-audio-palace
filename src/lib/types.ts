export type Kind = "income" | "expense" | "savings" | "transfer";

export interface Account {
  id: string;
  name: string;
  /** Solde avant la première opération enregistrée, en centimes. */
  initial: number;
}

export interface Transaction {
  id: string;
  accountId: string;
  /** Date ISO locale, AAAA-MM-JJ. */
  date: string;
  label: string;
  /**
   * Montant en centimes, signé comme sur le relevé du compte :
   * revenu > 0, dépense < 0, versement vers l'épargne < 0, retrait d'épargne > 0.
   * Un virement entre comptes donne deux opérations de signes opposés, une par compte.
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
  version: 2;
  /** Comptes courants ; il y en a toujours au moins un. */
  accounts: Account[];
  transactions: Transaction[];
  goals: Goal[];
}

export const KIND_LABELS: Record<Kind, string> = {
  income: "Revenu",
  expense: "Dépense",
  savings: "Virement d'épargne",
  transfer: "Virement entre comptes",
};
