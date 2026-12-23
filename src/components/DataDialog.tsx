import { Download, LogOut, Trash2, Upload } from "lucide-react";
import { useRef, useState, type ChangeEvent } from "react";
import { parseBackup } from "../lib/data";
import { today } from "../lib/format";
import type { FinanceData } from "../lib/types";
import type { Finance } from "../useFinance";
import { Modal } from "./Modal";

export function downloadBackup(data: FinanceData) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `suivi-financier-${today()}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function DataDialog({ finance, onClose }: { finance: Finance; onClose: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [clearing, setClearing] = useState(false);
  const [keepSavings, setKeepSavings] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function clear() {
    downloadBackup(finance.data);
    finance.clearAll(keepSavings);
    onClose();
  }

  async function restore(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const data = parseBackup(await file.text());
    if (!data) return setError(`${file.name} n'est pas une sauvegarde de cette application.`);
    const current = finance.data.transactions.length;
    if (
      current > 0 &&
      !confirm(
        `Remplacer toutes les données actuelles (opérations : ${current}) par cette sauvegarde (opérations : ${data.transactions.length}) ?`,
      )
    )
      return;
    finance.replaceAll(data);
    onClose();
  }

  return (
    <Modal title="Mes données" onClose={onClose}>
      <p className="text-sm text-muted">
        Vos données sont enregistrées sur votre serveur, qui en garde une copie par jour. Téléchargez-en une de temps en
        temps pour la conserver ailleurs.
      </p>
      <input
        ref={input}
        type="file"
        accept=".json,application/json"
        className="hidden"
        aria-label="Fichier de sauvegarde"
        onChange={restore}
      />
      <div className="mt-4 grid gap-2">
        <button type="button" className="btn" onClick={() => downloadBackup(finance.data)}>
          <Download size={16} /> Télécharger une sauvegarde
        </button>
        <button type="button" className="btn" onClick={() => input.current?.click()}>
          <Upload size={16} /> Restaurer une sauvegarde
        </button>
        <button type="button" className="btn" disabled={finance.offline} onClick={() => void finance.logout()}>
          <LogOut size={16} /> Se déconnecter
        </button>
        {!clearing && (
          <button
            type="button"
            className="btn text-danger"
            disabled={finance.offline}
            onClick={() => setClearing(true)}
          >
            <Trash2 size={16} /> Tout effacer
          </button>
        )}
      </div>
      {clearing && (
        <div className="mt-4 rounded-lg bg-notice p-4 text-sm">
          <p>
            Tous les comptes et toutes les opérations ({finance.data.transactions.length}) seront effacés, sur tous vos
            appareils. Une sauvegarde est téléchargée juste avant : gardez-la pour pouvoir revenir en arrière.
          </p>
          <label className="mt-3 flex items-center gap-2">
            <input
              type="checkbox"
              className="size-4"
              checked={keepSavings}
              onChange={(e) => setKeepSavings(e.target.checked)}
            />
            Garder mes livrets et mes objectifs
          </label>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" className="btn" onClick={() => setClearing(false)}>
              Annuler
            </button>
            <button type="button" className="btn text-danger" disabled={finance.offline} onClick={clear}>
              Effacer
            </button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      )}
    </Modal>
  );
}
