import { useState, type FormEvent } from "react";
import { parseAmount, toInput } from "../lib/format";
import type { Goal, SavingsAccount } from "../lib/types";
import { Field, FormFooter, Modal } from "./Modal";

export function GoalForm({
  goal,
  savings,
  onSave,
  onClose,
}: {
  goal?: Goal;
  /** Livrets qui ne sont pas déjà consacrés à un autre objectif. */
  savings: SavingsAccount[];
  onSave: (g: Omit<Goal, "id">) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(goal?.name ?? "");
  const [target, setTarget] = useState(goal ? toInput(goal.target) : "");
  const [initial, setInitial] = useState(goal?.initial ? toInput(goal.initial) : "");
  const [savingsId, setSavingsId] = useState(goal?.savingsId ?? "");
  const [error, setError] = useState<string | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    const targetCents = parseAmount(target);
    const initialCents = initial.trim() ? parseAmount(initial) : 0;
    if (!name.trim()) return setError("Donnez un nom à l'objectif.");
    if (targetCents === null || targetCents <= 0) return setError("Saisissez un montant cible supérieur à zéro.");
    if (initialCents === null || initialCents < 0) return setError("Le montant déjà épargné est illisible.");
    onSave({ name: name.trim(), target: targetCents, initial: initialCents, savingsId: savingsId || undefined });
  }

  return (
    <Modal title={goal ? "Modifier l'objectif" : "Nouvel objectif"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Nom">
          <input className="field" placeholder="Vacances" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Montant cible (€)">
          <input className="field" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} />
        </Field>
        {savings.length > 0 && (
          <Field
            label="Suivi"
            hint={
              savingsId
                ? "Tout le solde de ce livret compte pour cet objectif."
                : "Seuls les virements que vous affectez à cet objectif comptent."
            }
          >
            <select className="field" value={savingsId} onChange={(e) => setSavingsId(e.target.value)}>
              <option value="">Virements affectés à l'objectif</option>
              {savings.map((s) => (
                <option key={s.id} value={s.id}>
                  Solde de {s.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        {!savingsId && (
          <Field
            label="Déjà épargné (€)"
            hint="La part de vos livrets déjà réservée à cet objectif. Elle ne change pas le solde total."
          >
            <input
              className="field"
              inputMode="decimal"
              placeholder="0,00"
              value={initial}
              onChange={(e) => setInitial(e.target.value)}
            />
          </Field>
        )}
        <FormFooter error={error} onCancel={onClose} submit={goal ? "Enregistrer" : "Créer l'objectif"} />
      </form>
    </Modal>
  );
}
