import { Pencil, Plus, Trash2 } from "lucide-react";
import { formatMoney, formatPercent } from "../lib/format";
import { goalSaved } from "../lib/stats";
import type { Goal, SavingsAccount, Transaction } from "../lib/types";

export function Goals({
  goals,
  transactions,
  savings,
  savingsBalances,
  onAdd,
  onEdit,
  onDelete,
}: {
  goals: Goal[];
  transactions: Transaction[];
  savings: SavingsAccount[];
  savingsBalances: Map<string, number>;
  onAdd: () => void;
  onEdit: (g: Goal) => void;
  onDelete: (g: Goal) => void;
}) {
  const items = goals.map((goal) => ({ goal, saved: goalSaved(goal, transactions, savingsBalances) }));
  const savingsNames = new Map(savings.map((x) => [x.id, x.name]));

  return (
    <section className="card" aria-labelledby="goals-title">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 id="goals-title" className="font-semibold">
          Objectifs d'épargne
        </h2>
        <button type="button" className="icon-btn -my-2 -mr-2" onClick={onAdd} aria-label="Nouvel objectif">
          <Plus size={18} />
        </button>
      </div>
      {items.length === 0 && <p className="text-sm text-muted">Créez un objectif pour suivre votre progression.</p>}
      <ul className="divide-y divide-line">
        {items.map(({ goal, saved }) => {
          const ratio = saved / goal.target;
          const shown = Math.min(Math.max(ratio, 0), 1);
          return (
            <li key={goal.id} className="py-4 first:pt-0 last:pb-0">
              <div className="flex items-center gap-1">
                <h3 className="min-w-0 flex-1 font-medium break-words">{goal.name}</h3>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => onEdit(goal)}
                  aria-label={`Modifier l'objectif ${goal.name}`}
                >
                  <Pencil size={15} />
                </button>
                <button
                  type="button"
                  className="icon-btn -mr-2"
                  onClick={() => onDelete(goal)}
                  aria-label={`Supprimer l'objectif ${goal.name}`}
                >
                  <Trash2 size={15} />
                </button>
              </div>
              <div
                role="progressbar"
                aria-label={goal.name}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(shown * 100)}
                aria-valuetext={`${formatMoney(saved)} sur ${formatMoney(goal.target)}`}
                className="mt-1 h-2.5 overflow-hidden rounded-full bg-savings-track"
              >
                <div className="h-full rounded-full bg-savings" style={{ width: `${shown * 100}%` }} />
              </div>
              <div className="mt-2 flex flex-wrap justify-between gap-x-3 text-sm">
                <span>
                  {formatMoney(saved)} <span className="text-muted">sur {formatMoney(goal.target)}</span>
                </span>
                <span className="font-medium">{ratio >= 1 ? "Objectif atteint" : formatPercent(ratio)}</span>
              </div>
              {goal.savingsId && savingsNames.has(goal.savingsId) && (
                <p className="text-sm text-muted">Suit le solde de {savingsNames.get(goal.savingsId)}</p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
