import { useState, type FormEvent } from "react";
import { formatDay, formatMoney, isValidDate, parseAmount, toInput, today } from "../lib/format";
import { SAVINGS_TYPES, type SavingsAccount, type SavingsType } from "../lib/types";
import { Field, FormFooter, Modal } from "./Modal";

export function SavingsForm({
  account,
  currentBalance,
  onSave,
  onDelete,
  onClose,
}: {
  account?: SavingsAccount;
  /** Solde calculé avec les virements enregistrés depuis la dernière saisie. */
  currentBalance?: number;
  onSave: (s: Omit<SavingsAccount, "id">) => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const [type, setType] = useState<SavingsType>(account?.type ?? "livret-a");
  const [name, setName] = useState(account?.name ?? SAVINGS_TYPES["livret-a"].label);
  const [balance, setBalance] = useState(account ? toInput(account.balance) : "");
  const [date, setDate] = useState(account?.balanceDate ?? today());
  const [error, setError] = useState<string | null>(null);

  function changeType(next: SavingsType) {
    if (!name.trim() || name === SAVINGS_TYPES[type].label) setName(SAVINGS_TYPES[next].label);
    setType(next);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const cents = parseAmount(balance);
    if (!name.trim()) return setError("Donnez un nom à ce livret.");
    if (cents === null || cents < 0) return setError("Saisissez le solde, par exemple 8250,00.");
    if (!isValidDate(date) || date > today()) return setError("Saisissez la date du solde, au plus tard aujourd'hui.");
    onSave({ name: name.trim(), type, balance: cents, balanceDate: date });
  }

  return (
    <Modal title={account ? "Modifier le livret" : "Nouveau livret ou placement"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Type">
          <select className="field" value={type} onChange={(e) => changeType(e.target.value as SavingsType)}>
            {[true, false].map((available) => (
              <optgroup
                key={String(available)}
                label={available ? "Disponible à tout moment" : "Bloqué ou à long terme"}
              >
                {(Object.keys(SAVINGS_TYPES) as SavingsType[])
                  .filter((t) => SAVINGS_TYPES[t].available === available)
                  .map((t) => (
                    <option key={t} value={t}>
                      {SAVINGS_TYPES[t].label}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </Field>
        <Field label="Nom">
          <input className="field" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Solde (€)">
            <input
              className="field"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0,00"
              value={balance}
              onChange={(e) => {
                setBalance(e.target.value);
                // Un nouveau solde est en général celui du jour.
                if (account && date === account.balanceDate) setDate(today());
              }}
            />
          </Field>
          <Field label="À la date du">
            <input type="date" className="field" max={today()} value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>
        <p className="text-sm text-muted">
          Les virements jusqu'à cette date incluse sont déjà compris dans le solde. Les suivants s'y ajouteront.
        </p>
        {account && currentBalance !== undefined && currentBalance !== account.balance && (
          <p className="text-sm">
            Avec les virements enregistrés depuis le {formatDay(account.balanceDate)}, le solde est de{" "}
            {formatMoney(currentBalance)}. Pour ajouter des intérêts, saisissez le solde indiqué par votre banque.
          </p>
        )}
        {onDelete && (
          <button type="button" className="text-sm text-danger underline underline-offset-4" onClick={onDelete}>
            Supprimer ce livret
          </button>
        )}
        <FormFooter error={error} onCancel={onClose} submit={account ? "Enregistrer" : "Ajouter"} />
      </form>
    </Modal>
  );
}
