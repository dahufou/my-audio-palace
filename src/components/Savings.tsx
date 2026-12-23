import { Pencil, Plus } from "lucide-react";
import { formatDay, formatMoney } from "../lib/format";
import { ceilingStatus, type savingsBalances } from "../lib/savings";
import { SAVINGS_TYPES, type SavingsAccount } from "../lib/types";

export function Savings({
  accounts,
  balances,
  onAdd,
  onEdit,
}: {
  accounts: SavingsAccount[];
  balances: ReturnType<typeof savingsBalances>;
  onAdd: () => void;
  onEdit: (s: SavingsAccount) => void;
}) {
  return (
    <section className="card" aria-labelledby="savings-title">
      <div className="flex items-center justify-between gap-2">
        <h2 id="savings-title" className="font-semibold">
          Mon épargne
        </h2>
        <button type="button" className="icon-btn -my-2 -mr-2" onClick={onAdd} aria-label="Ajouter un livret">
          <Plus size={18} />
        </button>
      </div>
      <p className="mt-1 text-2xl font-semibold">{formatMoney(balances.total)}</p>
      {balances.locked !== 0 && (
        <p className="mt-1 text-sm text-muted">
          {formatMoney(balances.available)} disponibles, {formatMoney(balances.locked)} bloqués ou à long terme
        </p>
      )}
      {accounts.length === 0 ? (
        <>
          <p className="mt-3 text-sm text-muted">
            Ajoutez vos livrets et placements avec leur solde actuel pour connaître votre épargne réelle.
          </p>
          <button type="button" className="btn mt-3" onClick={onAdd}>
            <Plus size={16} /> Ajouter un livret
          </button>
        </>
      ) : (
        <ul className="mt-3 divide-y divide-line">
          {accounts.map((s) => {
            const balance = balances.byId.get(s.id) ?? 0;
            const { label, ceiling } = SAVINGS_TYPES[s.type];
            const status = ceilingStatus(s.type, balance);
            return (
              <li key={s.id} className="flex items-center gap-2 py-2 last:pb-0">
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-medium break-words">{s.name}</p>
                  <p className="text-muted">
                    {s.name !== label && `${label}, `}saisi le {formatDay(s.balanceDate)}
                  </p>
                  {status && (
                    <p>
                      {status === "reached" ? "Plafond atteint" : "Proche du plafond"} ({formatMoney(ceiling!)} hors
                      intérêts)
                    </p>
                  )}
                </div>
                <span className="text-sm font-medium whitespace-nowrap">{formatMoney(balance)}</span>
                <button
                  type="button"
                  className="icon-btn -mr-2"
                  onClick={() => onEdit(s)}
                  aria-label={`Modifier ${s.name}`}
                >
                  <Pencil size={15} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {balances.unassigned !== 0 && (
        <p className="mt-3 rounded-lg bg-notice p-3 text-sm">
          Virements d'épargne sans livret : {formatMoney(balances.unassigned)}.{" "}
          {accounts.length > 0
            ? "Modifiez ces opérations pour indiquer le livret concerné."
            : "Ils seront rattachés à vos livrets quand vous les ajouterez, si leur libellé le permet."}
        </p>
      )}
    </section>
  );
}
