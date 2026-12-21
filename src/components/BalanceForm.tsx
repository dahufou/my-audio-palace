import { useState, type FormEvent } from "react";
import { parseAmount, toInput } from "../lib/format";
import { Field, FormFooter, Modal } from "./Modal";

export function BalanceForm({
  value,
  onSave,
  onClose,
}: {
  value: number;
  onSave: (cents: number) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(toInput(value));
  const [error, setError] = useState<string | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    const cents = parseAmount(text);
    if (cents === null) return setError("Montant illisible. Exemple : 1250,00.");
    onSave(cents);
  }

  return (
    <Modal title="Solde de départ" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field
          label="Solde du compte courant (€)"
          hint="Le solde juste avant votre première opération enregistrée. Il peut être négatif."
        >
          <input className="field" value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <FormFooter error={error} onCancel={onClose} submit="Enregistrer" />
      </form>
    </Modal>
  );
}
