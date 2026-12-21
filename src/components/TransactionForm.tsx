import { useState, type FormEvent } from "react";
import { isValidDate, parseAmount, toInput, today } from "../lib/format";
import { KIND_LABELS, type Goal, type Kind, type Transaction } from "../lib/types";
import { Field, FormFooter, Modal } from "./Modal";

export function TransactionForm({
  transaction,
  goals,
  onSave,
  onClose,
}: {
  transaction?: Transaction;
  goals: Goal[];
  onSave: (t: Omit<Transaction, "id">) => void;
  onClose: () => void;
}) {
  const [kind, setKind] = useState<Kind>(transaction?.kind ?? "expense");
  const [withdrawal, setWithdrawal] = useState(transaction?.kind === "savings" && transaction.amount > 0);
  const [date, setDate] = useState(transaction?.date ?? today());
  const [label, setLabel] = useState(transaction?.label ?? "");
  const [amount, setAmount] = useState(transaction ? toInput(Math.abs(transaction.amount)) : "");
  const [goalId, setGoalId] = useState(transaction?.goalId ?? "");
  const [error, setError] = useState<string | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    const cents = parseAmount(amount);
    const text = label.trim() || (kind === "savings" ? KIND_LABELS.savings : "");
    if (cents === null || cents <= 0) return setError("Saisissez un montant supérieur à zéro, par exemple 49,90.");
    if (!text) return setError("Saisissez un libellé.");
    if (!isValidDate(date)) return setError("Saisissez une date comprise entre 1970 et 2100.");
    const positive = kind === "income" || (kind === "savings" && withdrawal);
    onSave({
      kind,
      date,
      label: text,
      amount: positive ? cents : -cents,
      goalId: kind === "savings" && goalId ? goalId : undefined,
    });
  }

  return (
    <Modal title={transaction ? "Modifier l'opération" : "Ajouter une opération"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <fieldset>
          <legend className="mb-1 text-sm font-medium">Type</legend>
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-page p-1">
            {(["expense", "income", "savings"] as const).map((k) => (
              <label
                key={k}
                className="flex min-h-10 cursor-pointer items-center justify-center rounded-md px-2 text-center text-sm text-muted has-checked:bg-surface has-checked:font-medium has-checked:text-ink has-checked:shadow-sm has-focus-visible:outline-2 has-focus-visible:outline-income"
              >
                <input type="radio" name="kind" className="sr-only" checked={kind === k} onChange={() => setKind(k)} />
                {k === "savings" ? "Épargne" : KIND_LABELS[k]}
              </label>
            ))}
          </div>
        </fieldset>
        {kind === "savings" && (
          <>
            <Field label="Sens du virement">
              <select
                className="field"
                value={withdrawal ? "out" : "in"}
                onChange={(e) => setWithdrawal(e.target.value === "out")}
              >
                <option value="in">Du compte courant vers l'épargne</option>
                <option value="out">De l'épargne vers le compte courant</option>
              </select>
            </Field>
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
        <Field label={kind === "savings" ? "Libellé (facultatif)" : "Libellé"}>
          <input className="field" value={label} onChange={(e) => setLabel(e.target.value)} />
        </Field>
        <FormFooter error={error} onCancel={onClose} submit={transaction ? "Enregistrer" : "Ajouter"} />
      </form>
    </Modal>
  );
}
