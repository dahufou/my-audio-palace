import { normalize } from "./format";
import { SAVINGS_TYPES, type FinanceData, type SavingsAccount, type SavingsType, type Transaction } from "./types";

const KEYWORDS: [SavingsType, RegExp][] = [
  ["livret-a", /\blivret a\b/],
  ["ldds", /\bldds?\b|developpement durable/],
  ["lep", /\blep\b|epargne populaire/],
  ["livret-jeune", /\blivret jeune\b/],
  ["pel", /\bpel\b|plan epargne logement/],
  ["cel", /\bcel\b|compte epargne logement/],
  ["assurance-vie", /\bassurance[ -]vie\b/],
  ["pea", /\bpea\b/],
];

export const guessSavingsType = (text: string): SavingsType | undefined =>
  KEYWORDS.find(([, pattern]) => pattern.test(normalize(text)))?.[0] ??
  (/\blivret\b/.test(normalize(text)) ? "livret" : undefined);

/** Déduit du libellé le livret concerné, seulement s'il n'y a qu'une réponse possible. */
export function guessSavings(label: string, savings: SavingsAccount[]): string | undefined {
  const text = normalize(label);
  const only = (list: SavingsAccount[]) => (list.length === 1 ? list[0]!.id : undefined);
  const named = savings.filter((s) => text.includes(normalize(s.name)));
  if (named.length > 0) return only(named);
  const type = KEYWORDS.find(([, pattern]) => pattern.test(text))?.[0];
  return only(type ? savings.filter((s) => s.type === type) : savings);
}

/** Un virement jusqu'à la date du solde saisi est déjà compris dans ce solde. */
export const isIncluded = (date: string, account: SavingsAccount) => date <= account.balanceDate;

/** Rattache les virements d'épargne encore sans livret, après la création d'un livret. */
export function attachTransfers(data: FinanceData): FinanceData {
  const known = new Set(data.savings.map((s) => s.id));
  const attach = (t: Transaction): Transaction =>
    t.kind !== "savings" || (t.savingsId && known.has(t.savingsId))
      ? t
      : { ...t, savingsId: guessSavings(t.label, data.savings) };
  return { ...data, transactions: data.transactions.map(attach) };
}

export function savingsBalances({ savings, transactions }: Pick<FinanceData, "savings" | "transactions">) {
  const accounts = new Map(savings.map((s) => [s.id, s]));
  const byId = new Map(savings.map((s) => [s.id, s.balance]));
  let unassigned = 0;
  for (const t of transactions) {
    if (t.kind !== "savings") continue;
    const account = t.savingsId ? accounts.get(t.savingsId) : undefined;
    if (!account) unassigned -= t.amount;
    else if (!isIncluded(t.date, account)) byId.set(account.id, byId.get(account.id)! - t.amount);
  }
  let available = 0;
  let locked = 0;
  for (const s of savings) {
    if (SAVINGS_TYPES[s.type].available) available += byId.get(s.id)!;
    else locked += byId.get(s.id)!;
  }
  return { byId, unassigned, available, locked, total: available + locked + unassigned };
}

/** Avertissement à partir de 90 % du plafond de versement. Les intérêts peuvent le dépasser. */
export function ceilingStatus(type: SavingsType, balance: number): "reached" | "near" | null {
  const { ceiling } = SAVINGS_TYPES[type];
  if (!ceiling || balance < ceiling * 0.9) return null;
  return balance >= ceiling ? "reached" : "near";
}
