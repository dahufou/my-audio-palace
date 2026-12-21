import { useState } from "react";
import { findDuplicates, type CsvResult, type CsvRow } from "../lib/csv";
import { formatDay, formatSigned } from "../lib/format";
import { KIND_LABELS, type Kind, type Transaction } from "../lib/types";
import { Modal } from "./Modal";

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

export function ImportDialog({
  fileName,
  result,
  existing,
  onImport,
  onClose,
}: {
  fileName: string;
  result: CsvResult;
  existing: Transaction[];
  onImport: (rows: CsvRow[]) => void;
  onClose: () => void;
}) {
  const [rows, setRows] = useState(() => {
    const duplicates = findDuplicates(result.rows, existing);
    return result.rows.map((row, i) => ({ ...row, duplicate: duplicates[i]!, selected: !duplicates[i] }));
  });
  const selected = rows.filter((r) => r.selected);
  const duplicateCount = rows.filter((r) => r.duplicate).length;
  const patch = (index: number, change: { selected?: boolean; kind?: Kind }) =>
    setRows((all) => all.map((r, i) => (i === index ? { ...r, ...change } : r)));

  return (
    <Modal title="Vérifier l'import" onClose={onClose} wide>
      <p className="text-sm break-words text-muted">
        {fileName} : {plural(rows.length, "opération lue", "opérations lues")}. Le type est déduit du signe et du
        libellé, corrigez-le si besoin.
      </p>
      {duplicateCount > 0 && (
        <p className="mt-2 text-sm">
          {plural(duplicateCount, "opération déjà enregistrée, décochée", "opérations déjà enregistrées, décochées")}{" "}
          pour éviter les doublons.
        </p>
      )}
      {result.errors.length > 0 && (
        <details className="mt-3 rounded-lg bg-notice p-3 text-sm">
          <summary>{plural(result.errors.length, "ligne ignorée", "lignes ignorées")}</summary>
          <ul className="mt-2 max-h-32 space-y-1 overflow-y-auto">
            {result.errors.map((e) => (
              <li key={e.line}>
                Ligne {e.line} : {e.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
      {rows.length > 0 && (
        <div className="mt-4 max-h-[50dvh] overflow-auto rounded-lg border border-line">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-surface text-left text-muted shadow-[0_1px_0_var(--line)]">
              <tr>
                <th className="w-10 p-3">
                  <input
                    type="checkbox"
                    aria-label="Tout sélectionner"
                    className="size-4 align-middle"
                    checked={selected.length === rows.length}
                    onChange={(e) => setRows((all) => all.map((r) => ({ ...r, selected: e.target.checked })))}
                  />
                </th>
                <th className="p-3 font-medium">Date</th>
                <th className="p-3 font-medium">Libellé</th>
                <th className="p-3 font-medium">Type</th>
                <th className="p-3 text-right font-medium">Montant</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r, i) => (
                <tr key={i} className={r.selected ? "" : "text-muted"}>
                  <td className="px-3 py-1.5">
                    <input
                      type="checkbox"
                      aria-label={`Importer ${r.label}`}
                      className="size-4 align-middle"
                      checked={r.selected}
                      onChange={(e) => patch(i, { selected: e.target.checked })}
                    />
                  </td>
                  <td className="px-3 py-1.5 whitespace-nowrap">{formatDay(r.date)}</td>
                  <td className="min-w-40 px-3 py-1.5">
                    {r.label}
                    {r.duplicate && <span className="text-muted"> (déjà enregistrée)</span>}
                  </td>
                  <td className="px-3 py-1.5">
                    <select
                      aria-label={`Type de ${r.label}`}
                      className="field min-w-40"
                      value={r.kind}
                      onChange={(e) => patch(i, { kind: e.target.value as Kind })}
                    >
                      {([r.amount > 0 ? "income" : "expense", "savings"] as const).map((k) => (
                        <option key={k} value={k}>
                          {KIND_LABELS[k]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-3 py-1.5 text-right whitespace-nowrap">{formatSigned(r.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" className="btn" onClick={onClose}>
          Annuler
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={selected.length === 0}
          onClick={() => onImport(selected.map(({ date, label, amount, kind }) => ({ date, label, amount, kind })))}
        >
          {selected.length ? `Importer ${plural(selected.length, "opération", "opérations")}` : "Rien à importer"}
        </button>
      </div>
    </Modal>
  );
}
