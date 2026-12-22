export type Kind = "income" | "expense" | "savings" | "transfer" | "card";

export interface Account {
  id: string;
  name: string;
  /** Solde avant la première opération enregistrée, en centimes. */
  initial: number;
}

export type SavingsType =
  | "livret-a"
  | "ldds"
  | "lep"
  | "livret-jeune"
  | "cel"
  | "livret"
  | "pel"
  | "assurance-vie"
  | "pea"
  | "autre";

interface SavingsTypeInfo {
  label: string;
  /** L'argent peut être retiré à tout moment sans perdre d'avantage. */
  available: boolean;
  /** Plafond de versement réglementaire, en centimes. */
  ceiling?: number;
}

export const SAVINGS_TYPES: Record<SavingsType, SavingsTypeInfo> = {
  "livret-a": { label: "Livret A", available: true, ceiling: 2_295_000 },
  ldds: { label: "LDDS", available: true, ceiling: 1_200_000 },
  lep: { label: "LEP", available: true, ceiling: 1_000_000 },
  "livret-jeune": { label: "Livret Jeune", available: true, ceiling: 160_000 },
  cel: { label: "CEL", available: true, ceiling: 1_530_000 },
  livret: { label: "Livret bancaire", available: true },
  pel: { label: "PEL", available: false, ceiling: 6_120_000 },
  "assurance-vie": { label: "Assurance-vie", available: false },
  pea: { label: "PEA", available: false },
  autre: { label: "Autre placement", available: false },
};

export interface SavingsAccount {
  id: string;
  name: string;
  type: SavingsType;
  /** Solde constaté le `balanceDate`, en centimes. Seuls les virements postérieurs s'y ajoutent. */
  balance: number;
  balanceDate: string;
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
  /** Achat par carte à débit différé : il ne touche le solde du compte qu'au prélèvement mensuel. */
  card?: true;
  /** Livret concerné, uniquement pour les virements d'épargne. */
  savingsId?: string;
}

export interface Goal {
  id: string;
  name: string;
  /** Centimes. */
  target: number;
  /** Part de l'épargne déjà réservée à cet objectif avant le suivi, en centimes. */
  initial: number;
  /** Livret entièrement consacré à l'objectif : son solde remplace `initial` et les virements. */
  savingsId?: string;
}

export interface FinanceData {
  version: 3;
  /** Comptes courants ; il y en a toujours au moins un. */
  accounts: Account[];
  savings: SavingsAccount[];
  transactions: Transaction[];
  goals: Goal[];
}

export const KIND_LABELS: Record<Kind, string> = {
  income: "Revenu",
  expense: "Dépense",
  savings: "Virement d'épargne",
  transfer: "Virement entre comptes",
  card: "Prélèvement de carte",
};
