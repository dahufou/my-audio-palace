import { Pencil, Trash2 } from "lucide-react";
import { formatDay, formatMonth, formatSigned } from "../lib/format";
import { KIND_LABELS, type Account, type Goal, type SavingsAccount, type Transaction } from "../lib/types";

const DOT = {
  income: "bg-income",
  expense: "bg-expense",
  savings: "bg-savings",
  transfer: "bg-muted",
  card: "bg-muted",
};

export function TransactionList({
  month,
  transactions,
  accounts,
  savings,
  goals,
  onEdit,
  onDelete,
}: {
  month: string;
  transactions: Transaction[];
  accounts: Account[];
  savings: SavingsAccount[];
  goals: Goal[];
  onEdit: (t: Transaction) => void;
  onDelete: (t: Transaction) => void;
}) {
  const goalNames = new Map(goals.map((g) => [g.id, g.name]));
  const savingsNames = new Map(savings.map((s) => [s.id, s.name]));
  const detail = (t: Transaction) =>
    [t.savingsId && savingsNames.get(t.savingsId), t.goalId && goalNames.get(t.goalId)].filter(Boolean).join(", ");
  const accountNames = new Map(accounts.map((a) => [a.id, a.name]));
  // Tri stable après inversion : à date égale, la dernière saisie est en tête.
  const sorted = transactions.toReversed().sort((a, b) => b.date.localeCompare(a.date));

  return (
    <section className="card" aria-labelledby="list-title">
      <h2 id="list-title" className="mb-2 font-semibold">
        Opérations de {formatMonth(month)}
      </h2>
      {sorted.length === 0 && <p className="py-6 text-sm text-muted">Aucune opération ce mois-ci.</p>}
      <ul className="divide-y divide-line">
        {sorted.map((t) => (
          <li key={t.id} className="flex items-center gap-3 py-2">
            <span className={`size-2.5 shrink-0 rounded-full ${DOT[t.kind]}`} />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium break-words">{t.label}</p>
              <p className="text-sm text-muted">
                {formatDay(t.date)}, {accounts.length > 1 && `${accountNames.get(t.accountId)}, `}
                {t.card ? "achat par carte" : KIND_LABELS[t.kind].toLowerCase()}
                {t.kind === "savings" && detail(t) && ` (${detail(t)})`}
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-end sm:flex-row sm:items-center sm:gap-3">
              <span className="text-sm font-medium whitespace-nowrap">{formatSigned(t.amount)}</span>
              <div className="-mr-2 flex">
                <button type="button" className="icon-btn" onClick={() => onEdit(t)} aria-label={`Modifier ${t.label}`}>
                  <Pencil size={15} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => onDelete(t)}
                  aria-label={`Supprimer ${t.label}`}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
