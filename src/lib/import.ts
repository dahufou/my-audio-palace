import { settleCards } from "./cards";
import { findDuplicates, findTransfers } from "./csv";
import { normalize, today } from "./format";
import { guessSavings } from "./savings";
import type { Bank, Statement } from "./statement";
import { SAVINGS_TYPES, type FinanceData, type Kind, type SavingsAccount, type Transaction } from "./types";

export interface ImportFile {
  name: string;
  statement: Statement;
}

/** Où va un relevé : "skip", "savings", ou un compte existant ou à créer, éventuellement côté cartes. */
export type Destination = "skip" | "savings" | "" | `account:${string}` | `card:${string}`;

export interface RowChange {
  selected?: boolean;
  kind?: Kind;
  savingsId?: string;
}

export interface PlannedRow {
  id: string;
  date: string;
  label: string;
  amount: number;
  kind: Kind;
  savingsId?: string;
  duplicate: boolean;
  selected: boolean;
  match?: Transaction;
}

export interface ImportPlan {
  files: { rows: PlannedRow[]; note?: string }[];
  accounts: {
    id: string;
    name: string;
    isNew: boolean;
    initial?: number;
    computed: number;
    expected?: number;
    reasons: string[];
  }[];
  savings: SavingsAccount[];
  added: Transaction[];
  /** Opérations déjà enregistrées dont le type change (virement ou prélèvement reconnu). */
  kinds: Map<string, Kind>;
}

const BANK_NAMES: Record<Bank, RegExp> = { "Crédit Agricole": /agricole|\bca\b/, Boursorama: /bourso/ };
const SETTLEMENT =
  /\bdiffere\b|\breleves? (de |des |de la |de vos )?(cartes?|cb)\b|\b(achats|depenses|factures|prelevement|prlv|reglement|total|encours) (de |des |de la |de vos |par )?(cartes?|cb)\b/;

export const newAccountId = (bank: Bank, ref?: string) =>
  `nouveau-${normalize(bank).replace(/\W+/g, "-")}${ref ? `-${ref}` : ""}`;

/** Nom d'un compte à créer, retrouvé d'après son identifiant. */
export function newAccountName(id: string): string {
  const bank = (Object.keys(BANK_NAMES) as Bank[]).find((b) => id.startsWith(newAccountId(b)));
  if (!bank) return "Compte";
  const ref = id.slice(newAccountId(bank).length + 1);
  return ref ? `${bank} …${ref}` : bank;
}
export const accountOf = (d: Destination) => /^(?:account|card):(.+)$/.exec(d)?.[1];

/** Compte tout neuf, jamais utilisé : on le renomme plutôt que d'en laisser un vide. */
export const unusedAccount = (data: FinanceData) =>
  data.accounts.length === 1 && data.accounts[0]!.initial === 0 && data.transactions.length === 0
    ? data.accounts[0]
    : undefined;

export function guessDestination({ statement }: ImportFile, data: FinanceData): Destination {
  if (statement.type === "savings") return statement.closing === undefined ? "skip" : "savings";
  const { bank } = statement;
  const side = statement.type === "card" ? "card" : "account";
  const seen = data.accounts
    .map((a) => {
      const own = data.transactions.filter((t) => t.accountId === a.id && Boolean(t.card) === (side === "card"));
      return { id: a.id, count: findDuplicates(statement.rows, own).filter(Boolean).length };
    })
    .sort((a, b) => b.count - a.count)[0]!;
  if (seen.count >= 2) return `${side}:${seen.id}`;
  if (bank) {
    const named = data.accounts.filter((a) => BANK_NAMES[bank].test(normalize(a.name)));
    if (named.length === 1) return `${side}:${named[0]!.id}`;
    return named.length > 1 ? "" : `${side}:${newAccountId(bank)}`;
  }
  return data.accounts.length === 1 ? `${side}:${data.accounts[0]!.id}` : "";
}

/** Répartit tous les relevés, sans jamais mélanger deux comptes différents de la même banque. */
export function guessDestinations(files: ImportFile[], data: FinanceData): Destination[] {
  const guesses = files.map((f) => guessDestination(f, data));
  return files.map((file, i): Destination => {
    const guess = guesses[i]!;
    const { ref, bank } = file.statement;
    if (!guess.startsWith("account:")) return guess;
    const same = files.filter((_, j) => guesses[j] === guess);
    if (!ref || new Set(same.flatMap((f) => f.statement.ref ?? [])).size < 2) return guess;
    const id = accountOf(guess)!;
    // Compte à créer : chaque numéro a le sien. Compte existant : seul le bon numéro y va.
    if (!data.accounts.some((a) => a.id === id)) return bank ? `account:${newAccountId(bank, ref)}` : "";
    const known = same.filter((f) => seenIn(f, data, id) >= 2).map((f) => f.statement.ref);
    if (known.includes(ref)) return guess;
    return known.length > 0 && bank ? `account:${newAccountId(bank, ref)}` : "";
  });
}

const seenIn = ({ statement }: ImportFile, data: FinanceData, accountId: string) =>
  findDuplicates(
    statement.rows,
    data.transactions.filter((t) => t.accountId === accountId && !t.card),
  ).filter(Boolean).length;

const days = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;
const sum = (list: { amount: number }[]) => list.reduce((total, x) => total + x.amount, 0);
const firstDate = (f: ImportFile) => f.statement.rows.reduce((min, r) => (r.date < min ? r.date : min), "9999");
const lastDate = (f: ImportFile) => f.statement.rows.reduce((max, r) => (r.date > max ? r.date : max), "");

/** Calcule tout ce que l'import changerait, sans rien modifier. `ids[f][r]` identifie chaque ligne. */
export function planImport(
  data: FinanceData,
  files: ImportFile[],
  destinations: Destination[],
  changes: Map<string, RowChange>,
  ids: string[][],
): ImportPlan {
  const plan: ImportPlan = {
    files: files.map(() => ({ rows: [] })),
    accounts: [],
    savings: [],
    added: [],
    kinds: new Map(),
  };
  const existing = () =>
    [...data.transactions, ...plan.added].map((t) => ({ ...t, kind: plan.kinds.get(t.id) ?? t.kind }));

  // Les comptes d'abord : les cartes se comparent ensuite à leurs prélèvements.
  const order = files
    .map((file, index) => ({ file, index, to: destinations[index]! }))
    .sort(
      (a, b) =>
        Number(a.to.startsWith("card:")) - Number(b.to.startsWith("card:")) ||
        firstDate(a.file).localeCompare(firstDate(b.file)),
    );

  for (const { file, index, to } of order) {
    const { statement } = file;
    const out = plan.files[index]!;
    if (to === "savings") {
      planSavings(plan, data, file, out);
      continue;
    }
    const accountId = accountOf(to);
    if (!accountId) continue;
    const card = to.startsWith("card:");
    const all = existing();
    const own = all.filter((t) => t.accountId === accountId);
    const duplicates = findDuplicates(
      statement.rows,
      own.filter((t) => Boolean(t.card) === card),
    );
    // Certaines banques détaillent déjà les achats par carte dans le compte lui-même.
    const detailed = card && alreadyDetailed(file, own);
    if (detailed) out.note = "Ces achats figurent déjà un par un dans le compte : ils ne sont pas importés.";
    const matches = card
      ? []
      : findTransfers(
          statement.rows.filter((_, i) => !duplicates[i]),
          accountId,
          all.filter((t) => !t.card),
        );
    out.rows = statement.rows.map((row, i) => {
      const id = ids[index]![i]!;
      const change = changes.get(id) ?? {};
      const duplicate = duplicates[i]! || detailed;
      const match = !card && !duplicates[i] ? matches.shift() : undefined;
      const settles = !card && row.amount < 0 && SETTLEMENT.test(normalize(row.label));
      const guessed = settles ? "card" : match ? "transfer" : row.kind;
      const base: Kind = card ? (row.amount > 0 ? "income" : "expense") : guessed;
      return {
        ...{ id, date: row.date, label: row.label, amount: row.amount },
        kind: change.kind ?? base,
        savingsId: "savingsId" in change ? change.savingsId : guessSavings(row.label, data.savings),
        duplicate,
        selected: change.selected ?? !duplicate,
        match,
      };
    });
    for (const r of out.rows) {
      if (!r.selected) continue;
      if (r.kind === "transfer" && r.match) plan.kinds.set(r.match.id, "transfer");
      plan.added.push({
        ...{ id: r.id, accountId, date: r.date, label: r.label, amount: r.amount },
        // Un remboursement sur la carte diminue les dépenses, ce n'est pas un revenu.
        kind: card ? "expense" : r.kind,
        ...(card && { card: true as const }),
        ...(r.kind === "savings" && { savingsId: r.savingsId }),
      });
    }
    if (card && !detailed) matchSettlement(plan, file, accountId, existing(), changes);
  }

  // Le type affiché suit les prélèvements reconnus grâce au total d'un relevé de carte.
  for (const f of plan.files) for (const r of f.rows) r.kind = plan.kinds.get(r.id) ?? r.kind;
  plan.added = plan.added.map((t) => ({ ...t, kind: plan.kinds.get(t.id) ?? t.kind }));
  planAccounts(plan, data, order);
  return plan;
}

function alreadyDetailed(file: ImportFile, own: Transaction[]): boolean {
  const { rows } = file.statement;
  const left = own.filter((t) => !t.card);
  let found = 0;
  for (const row of rows) {
    const i = left.findIndex((t) => t.amount === row.amount && Math.abs(days(t.date, row.date)) <= 5);
    if (i < 0) continue;
    left.splice(i, 1);
    found++;
  }
  return rows.length >= 3 && found >= rows.length * 0.6;
}

/** Le total d'un relevé de carte mensuel est égal au prélèvement, quel que soit son libellé. */
function matchSettlement(
  plan: ImportPlan,
  file: ImportFile,
  accountId: string,
  all: Transaction[],
  changes: Map<string, RowChange>,
) {
  const total = sum(file.statement.rows);
  const last = lastDate(file);
  const match = all.find(
    (t) =>
      t.accountId === accountId &&
      !t.card &&
      t.kind === "expense" &&
      t.amount === total &&
      !changes.get(t.id)?.kind &&
      days(last, t.date) >= -5 &&
      days(last, t.date) <= 45,
  );
  if (match && file.statement.rows.length > 1) plan.kinds.set(match.id, "card");
}

function planSavings(plan: ImportPlan, data: FinanceData, file: ImportFile, out: ImportPlan["files"][number]) {
  const { closing, closingDate, savingsType = "livret" } = file.statement;
  if (closing === undefined) {
    out.note = "Le solde de ce livret n'a pas été trouvé.";
    return;
  }
  const date = closingDate ?? (lastDate(file) || today());
  const same = data.savings.filter((s) => s.type === savingsType);
  const pending = plan.savings.find((s) => s.type === savingsType);
  const known = pending ?? (same.length === 1 ? same[0] : undefined);
  if (same.length > 1) {
    out.note = "Vous avez plusieurs livrets de ce type : mettez son solde à jour dans « Mon épargne ».";
    return;
  }
  if (known && known.balanceDate > date) {
    out.note = "Un solde plus récent est déjà enregistré.";
    return;
  }
  const saved: SavingsAccount = {
    id: known?.id ?? `livret-${savingsType}`,
    name: known?.name ?? SAVINGS_TYPES[savingsType].label,
    type: savingsType,
    balance: closing,
    balanceDate: date,
  };
  plan.savings = [...plan.savings.filter((s) => s.id !== saved.id), saved];
}

function planAccounts(plan: ImportPlan, data: FinanceData, order: { file: ImportFile; to: Destination }[]) {
  const unused = unusedAccount(data);
  for (const id of new Set(order.flatMap(({ to }) => accountOf(to) ?? []))) {
    const known = data.accounts.find((a) => a.id === id);
    const before = data.transactions.filter((t) => t.accountId === id && !t.card);
    const own = [...before, ...plan.added.filter((t) => t.accountId === id && !t.card)];
    const files = order.filter(({ to, file }) => to === `account:${id}` && file.statement.rows.length > 0);

    // Le relevé le plus ancien donne le solde de départ, si rien d'enregistré ne le précède.
    const first = files[0]?.file;
    const earliest = before.reduce((min, t) => (t.date < min ? t.date : min), "9999");
    const opening = first && firstDate(first) <= earliest ? first.statement.opening : undefined;
    const initial = opening !== undefined && opening !== (known?.initial ?? 0) ? opening : undefined;

    const latest = files.map((f) => f.file).sort((a, b) => lastDate(b).localeCompare(lastDate(a)))[0];
    const comparable = latest && own.every((t) => t.date <= lastDate(latest));
    const computed = (initial ?? known?.initial ?? 0) + sum(own);
    const expected = comparable ? latest.statement.closing : undefined;
    plan.accounts.push({
      reasons:
        expected === undefined || computed === expected
          ? []
          : explain(
              files.map((f) => f.file),
              before,
              own,
            ),
      id,
      name: known?.name ?? newAccountName(id),
      isNew: !known,
      initial,
      computed,
      expected,
    });
  }
  const created = plan.accounts.find((a) => a.isNew);
  if (unused && created && !plan.accounts.some((a) => a.id === unused.id)) {
    // Le compte vide d'origine devient le premier compte importé.
    for (const t of plan.added) if (t.accountId === created.id) t.accountId = unused.id;
    created.id = unused.id;
  }
}

/** Causes possibles d'un écart avec le solde de la banque, de la plus sûre à la moins sûre. */
function explain(files: ImportFile[], before: Transaction[], own: Transaction[]): string[] {
  const reasons: string[] = [];
  const refs = new Set(files.flatMap((f) => f.statement.ref ?? []));
  if (refs.size > 1)
    reasons.push(
      `Ces relevés viennent de ${refs.size} comptes différents (${[...refs].map((r) => `…${r}`).join(", ")}). Choisissez un compte pour chacun.`,
    );
  if (before.length > 0) {
    const first = files[0] && firstDate(files[0]);
    const older = before.filter((t) => first && t.date < first).length;
    reasons.push(
      `Ce compte contient déjà ${before.length} opération(s)${older ? `, dont ${older} avant ce relevé` : ""}. Si elles viennent d'un ancien essai, annulez puis utilisez « Mes données > Tout effacer ».`,
    );
  }
  const bad = files.reduce((n, f) => n + f.statement.errors.filter((e) => !e.harmless).length, 0);
  if (bad > 0) reasons.push(`${bad} ligne(s) illisible(s) manquent dans le total : voir « lignes ignorées ».`);
  const labels = new Map<string, Set<string>>();
  for (const t of own) {
    const key = `${t.date}|${t.amount}`;
    labels.set(key, (labels.get(key) ?? new Set()).add(normalize(t.label)));
  }
  const similar = [...labels.values()].filter((l) => l.size > 1).length;
  if (similar > 0 && (files.length > 1 || before.length > 0))
    reasons.push(
      `${similar} montant(s) reviennent le même jour avec un libellé différent : des doublons sont possibles.`,
    );
  files.forEach((f, i) => {
    const next = files[i + 1];
    if (!next || refs.size > 1 || f.statement.closing === undefined || next.statement.opening === undefined) return;
    if (firstDate(next) > lastDate(f) && f.statement.closing !== next.statement.opening)
      reasons.push(`Il manque un relevé entre « ${f.name} » et « ${next.name} ».`);
  });
  return reasons;
}

/** Applique le plan. Réexécutable sans effet double, même si un autre appareil a changé les données. */
export function applyImport(d: FinanceData, plan: ImportPlan): FinanceData {
  const accounts = [...d.accounts];
  for (const p of plan.accounts) {
    const i = accounts.findIndex((a) => a.id === p.id);
    if (i >= 0)
      accounts[i] = {
        ...accounts[i]!,
        ...(p.isNew && { name: p.name }),
        ...(p.initial !== undefined && { initial: p.initial }),
      };
    else if (p.isNew) accounts.push({ id: p.id, name: p.name, initial: p.initial ?? 0 });
  }
  const accountIds = new Set(accounts.map((a) => a.id));
  const done = new Set(d.transactions.map((t) => t.id));
  const savings = [...d.savings];
  for (const s of plan.savings) {
    const i = savings.findIndex((x) => x.id === s.id);
    if (i >= 0) savings[i] = s;
    else savings.push(s);
  }
  return {
    ...d,
    accounts,
    savings,
    transactions: [
      ...d.transactions.map((t) => (plan.kinds.has(t.id) ? { ...t, kind: plan.kinds.get(t.id)! } : t)),
      ...plan.added
        .filter((t) => !done.has(t.id))
        .map((t) => (accountIds.has(t.accountId) ? t : { ...t, accountId: accounts[0]!.id })),
    ],
  };
}

export const owedAfter = (data: FinanceData, plan: ImportPlan) =>
  settleCards(applyImport(data, plan).transactions).owed;
