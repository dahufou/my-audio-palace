import { useState, type FormEvent } from "react";
import { isValidDate, parseAmount, toInput, today } from "../lib/format";
import { KIND_LABELS, type Account, type Goal, type Kind, type Transaction } from "../lib/types";
import { Field, FormFooter, Modal } from "./Modal";

export function TransactionForm({
  transaction,
  accounts,
  defaultAccountId,
  goals,
  onSave,
  onClose,
}: {
  transaction?: Transaction;
  accounts: Account[];
  defaultAccountId: string;
  goals: Goal[];
  /** Deux opérations pour un nouveau virement entre comptes, une seule sinon. */
  onSave: (items: Omit<Transaction, "id">[]) => void;
  onClose: () => void;
}) {
  const [kind, setKind] = useState<Kind>(transaction?.kind ?? "expense");
  // Sens d'un virement, vu du compte : l'argent y entre ou en sort.
  const [incoming, setIncoming] = useState((transaction?.amount ?? 0) > 0);
  const [accountId, setAccountId] = useState(transaction?.accountId ?? defaultAccountId);
  const [toAccountId, setToAccountId] = useState(accounts.find((a) => a.id !== defaultAccountId)?.id ?? "");
  const [date, setDate] = useState(transaction?.date ?? today());
  const [label, setLabel] = useState(transaction?.label ?? "");
  const [amount, setAmount] = useState(transaction ? toInput(Math.abs(transaction.amount)) : "");
  const [goalId, setGoalId] = useState(transaction?.goalId ?? "");
  const [error, setError] = useState<string | null>(null);

  const isMove = kind === "savings" || kind === "transfer";
  const newTransfer = kind === "transfer" && !transaction;
  const kinds: Kind[] = ["expense", "income", "savings"];
  if (accounts.length > 1 || transaction?.kind === "transfer") kinds.push("transfer");
  const accountOptions = accounts.map((a) => (
    <option key={a.id} value={a.id}>
      {a.name}
    </option>
  ));

  function submit(e: FormEvent) {
    e.preventDefault();
    const cents = parseAmount(amount);
    const text = label.trim() || (isMove ? KIND_LABELS[kind] : "");
    if (cents === null || cents <= 0) return setError("Saisissez un montant supérieur à zéro, par exemple 49,90.");
    if (!text) return setError("Saisissez un libellé.");
    if (!isValidDate(date)) return setError("Saisissez une date comprise entre 1970 et 2100.");
    if (newTransfer) {
      if (accountId === toAccountId) return setError("Choisissez deux comptes différents.");
      return onSave([
        { kind, date, label: text, amount: -cents, accountId },
        { kind, date, label: text, amount: cents, accountId: toAccountId },
      ]);
    }
    const positive = kind === "income" || (isMove && incoming);
    onSave([
      {
        kind,
        date,
        label: text,
        accountId,
        amount: positive ? cents : -cents,
        goalId: kind === "savings" && goalId ? goalId : undefined,
      },
    ]);
  }

  return (
    <Modal title={transaction ? "Modifier l'opération" : "Ajouter une opération"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <fieldset>
          <legend className="mb-1 text-sm font-medium">Type</legend>
          <div className={`grid gap-1 ${kinds.length > 3 ? "grid-cols-2" : "grid-cols-3"} rounded-lg bg-page p-1`}>
            {kinds.map((k) => (
              <label
                key={k}
                className="flex min-h-10 cursor-pointer items-center justify-center rounded-md px-2 text-center text-sm text-muted has-checked:bg-surface has-checked:font-medium has-checked:text-ink has-checked:shadow-sm has-focus-visible:outline-2 has-focus-visible:outline-income"
              >
                <input type="radio" name="kind" className="sr-only" checked={kind === k} onChange={() => setKind(k)} />
                {k === "savings" ? "Épargne" : k === "transfer" ? "Entre comptes" : KIND_LABELS[k]}
              </label>
            ))}
          </div>
        </fieldset>
        {(accounts.length > 1 || newTransfer) && (
          <Field label={newTransfer ? "Depuis le compte" : "Compte"}>
            <select className="field" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              {accountOptions}
            </select>
          </Field>
        )}
        {newTransfer && (
          <Field label="Vers le compte">
            <select className="field" value={toAccountId} onChange={(e) => setToAccountId(e.target.value)}>
              {accountOptions}
            </select>
          </Field>
        )}
        {isMove && !newTransfer && (
          <Field label="Sens du virement">
            <select
              className="field"
              value={incoming ? "in" : "out"}
              onChange={(e) => setIncoming(e.target.value === "in")}
            >
              <option value="out">{kind === "savings" ? "Du compte vers l'épargne" : "Sorti de ce compte"}</option>
              <option value="in">{kind === "savings" ? "De l'épargne vers le compte" : "Reçu sur ce compte"}</option>
            </select>
          </Field>
        )}
        {kind === "savings" && (
          <>
            <Field label="Objectif">
              <select className="field" value={goalId} onChange={(e) => setGoalId(e.target.value)}>
                <option value="">Aucun objectif</option>
                {goals.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </Field>
          </>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Montant (€)">
            <input
              className="field"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0,00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </Field>
          <Field label="Date">
            <input type="date" className="field" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>
        <Field label={isMove ? "Libellé (facultatif)" : "Libellé"}>
          <input className="field" value={label} onChange={(e) => setLabel(e.target.value)} />
        </Field>
        <FormFooter error={error} onCancel={onClose} submit={transaction ? "Enregistrer" : "Ajouter"} />
      </form>
    </Modal>
  );
}
