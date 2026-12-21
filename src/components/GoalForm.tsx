import { useState, type FormEvent } from "react";
import { parseAmount, toInput } from "../lib/format";
import type { Goal } from "../lib/types";
import { Field, FormFooter, Modal } from "./Modal";

export function GoalForm({
  goal,
  onSave,
  onClose,
}: {
  goal?: Goal;
  onSave: (g: Omit<Goal, "id">) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(goal?.name ?? "");
  const [target, setTarget] = useState(goal ? toInput(goal.target) : "");
  const [initial, setInitial] = useState(goal?.initial ? toInput(goal.initial) : "");
  const [error, setError] = useState<string | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    const targetCents = parseAmount(target);
    const initialCents = initial.trim() ? parseAmount(initial) : 0;
    if (!name.trim()) return setError("Donnez un nom à l'objectif.");
    if (targetCents === null || targetCents <= 0) return setError("Saisissez un montant cible supérieur à zéro.");
    if (initialCents === null || initialCents < 0) return setError("Le montant déjà épargné est illisible.");
    onSave({ name: name.trim(), target: targetCents, initial: initialCents });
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
        <Field label="Déjà épargné (€)" hint="La somme mise de côté avant d'utiliser l'application.">
          <input
            className="field"
            inputMode="decimal"
            placeholder="0,00"
            value={initial}
            onChange={(e) => setInitial(e.target.value)}
          />
        </Field>
        <FormFooter error={error} onCancel={onClose} submit={goal ? "Enregistrer" : "Créer l'objectif"} />
      </form>
    </Modal>
  );
}
