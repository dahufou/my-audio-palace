import { useState, type FormEvent } from "react";
import { parseAmount, toInput } from "../lib/format";
import type { Account } from "../lib/types";
import { Field, FormFooter, Modal } from "./Modal";

export function AccountForm({
  account,
  onSave,
  onDelete,
  onClose,
}: {
  account?: Account;
  onSave: (a: Omit<Account, "id">) => void;
  /** Absent si le compte ne peut pas être supprimé. */
  onDelete?: () => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(account?.name ?? "");
  const [initial, setInitial] = useState(account ? toInput(account.initial) : "");
  const [error, setError] = useState<string | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    const cents = initial.trim() ? parseAmount(initial) : 0;
    if (!name.trim()) return setError("Donnez un nom au compte.");
    if (cents === null) return setError("Solde de départ illisible. Exemple : 1250,00.");
    onSave({ name: name.trim(), initial: cents });
  }

  return (
    <Modal title={account ? "Modifier le compte" : "Nouveau compte"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        {!account && (
          <p className="text-sm text-muted">
            Ajoutez ici vos comptes courants. Les livrets se suivent avec les virements d'épargne et les objectifs.
          </p>
        )}
        <Field label="Nom">
          <input className="field" placeholder="Compte joint" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field
          label="Solde de départ (€)"
          hint="Le solde juste avant la première opération enregistrée. Il peut être négatif."
        >
          <input className="field" placeholder="0,00" value={initial} onChange={(e) => setInitial(e.target.value)} />
        </Field>
        {onDelete && (
          <button type="button" className="text-sm text-danger underline underline-offset-4" onClick={onDelete}>
            Supprimer ce compte
          </button>
        )}
        <FormFooter error={error} onCancel={onClose} submit={account ? "Enregistrer" : "Créer le compte"} />
      </form>
    </Modal>
  );
}
