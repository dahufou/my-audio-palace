import { useState } from "react";
import { findDuplicates, findTransfers, type CsvResult, type CsvRow } from "../lib/csv";
import { formatDay, formatSigned } from "../lib/format";
import { guessSavings } from "../lib/savings";
import { KIND_LABELS, type Account, type Kind, type SavingsAccount, type Transaction } from "../lib/types";
import { Field, Modal } from "./Modal";
import { StructureHelp } from "./StructureHelp";

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

interface Props {
  fileName: string;
  result: CsvResult;
  accounts: Account[];
  savings: SavingsAccount[];
  existing: Transaction[];
  onImport: (rows: Omit<Transaction, "id">[], counterparts: string[]) => void;
  onClose: () => void;
}

export function ImportDialog({ defaultAccountId, ...props }: Props & { defaultAccountId: string }) {
  const { accounts, onClose } = props;
  const [accountId, setAccountId] = useState(defaultAccountId);
  return (
    <Modal title="Vérifier l'import" onClose={onClose} wide>
      {accounts.length > 1 && (
        <div className="mb-4 max-w-xs">
          <Field label="Compte de ce relevé">
            <select className="field" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              {!accountId && <option value="">Choisissez un compte</option>}
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
      )}
      {/* Doublons et virements dépendent du compte : l'aperçu repart de zéro quand il change. */}
      {accountId && <Preview key={accountId} accountId={accountId} {...props} />}
    </Modal>
  );
}

function Preview({
  fileName,
  result,
  accounts,
  savings,
  accountId,
  existing,
  onImport,
  onClose,
}: Props & { accountId: string }) {
  const [rows, setRows] = useState(() => {
    const duplicates = findDuplicates(
      result.rows,
      existing.filter((t) => t.accountId === accountId),
    );
    const isNew = result.rows.map((_, i) => !duplicates[i]);
    const matches = findTransfers(
      result.rows.filter((_, i) => isNew[i]),
      accountId,
      existing,
    );
    return result.rows.map((row, i) => {
      const match = isNew[i] ? matches.shift() : undefined;
      const kind: Kind = match ? "transfer" : row.kind;
      const savingsId = guessSavings(row.label, savings);
      return { ...row, kind, match, savingsId, duplicate: !isNew[i], selected: isNew[i]! };
    });
  });
  const selected = rows.filter((r) => r.selected);
  const duplicateCount = rows.filter((r) => r.duplicate).length;
  const patch = (index: number, change: { selected?: boolean; kind?: Kind; savingsId?: string }) =>
    setRows((all) => all.map((r, i) => (i === index ? { ...r, ...change } : r)));
  const accountNames = new Map(accounts.map((a) => [a.id, a.name]));
  const kindsFor = (r: CsvRow): Kind[] => [
    r.amount > 0 ? "income" : "expense",
    "savings",
    ...(accounts.length > 1 ? (["transfer"] as const) : []),
  ];

  function submit() {
    onImport(
      selected.map(({ date, label, amount, kind, savingsId }) => ({
        accountId,
        date,
        label,
        amount,
        kind,
        savingsId: kind === "savings" ? savingsId : undefined,
      })),
      selected.flatMap((r) => (r.kind === "transfer" && r.match ? [r.match.id] : [])),
    );
  }

  return (
    <>
      <p className="text-sm break-words text-muted">
        {fileName} : {plural(rows.length, "opération lue", "opérations lues")}. Le type est déduit du signe et du
        libellé, corrigez-le si besoin.
      </p>
      {result.check && (
        <div className={`mt-3 rounded-lg p-3 text-sm ${result.check.ok ? "bg-page" : "bg-notice"}`}>
          <p>{result.check.message}</p>
          {result.check.structure && <StructureHelp structure={result.check.structure} />}
        </div>
      )}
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
                    {r.kind === "transfer" && r.match && (
                      <span className="block text-muted">
                        Correspond à « {r.match.label} », {accountNames.get(r.match.accountId)}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-1.5">
                    <select
                      aria-label={`Type de ${r.label}`}
                      className="field min-w-40"
                      value={r.kind}
                      onChange={(e) => patch(i, { kind: e.target.value as Kind })}
                    >
                      {kindsFor(r).map((k) => (
                        <option key={k} value={k}>
                          {KIND_LABELS[k]}
                        </option>
                      ))}
                    </select>
                    {r.kind === "savings" && savings.length > 0 && (
                      <select
                        aria-label={`Livret de ${r.label}`}
                        className="field mt-1 min-w-40"
                        value={r.savingsId ?? ""}
                        onChange={(e) => patch(i, { savingsId: e.target.value || undefined })}
                      >
                        <option value="">Livret non précisé</option>
                        {savings.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    )}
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
        <button type="button" className="btn btn-primary" disabled={selected.length === 0} onClick={submit}>
          {selected.length ? `Importer ${plural(selected.length, "opération", "opérations")}` : "Rien à importer"}
        </button>
      </div>
    </>
  );
}
