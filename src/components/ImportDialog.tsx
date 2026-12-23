import { useMemo, useState } from "react";
import { formatDay, formatMoney, formatSigned } from "../lib/format";
import {
  accountOf,
  guessDestinations,
  newAccountId,
  newAccountName,
  owedAfter,
  planImport,
  type Destination,
  type ImportFile,
  type ImportPlan,
  type PlannedRow,
  type RowChange,
} from "../lib/import";
import type { Bank } from "../lib/statement";
import { KIND_LABELS, SAVINGS_TYPES, type FinanceData, type Kind, type SavingsAccount } from "../lib/types";
import { newId } from "../useFinance";
import { Modal } from "./Modal";
import { StructureHelp } from "./StructureHelp";

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;
const BANKS: Bank[] = ["Crédit Agricole", "Boursorama"];

export function ImportDialog({
  files,
  data,
  onImport,
  onClose,
}: {
  files: ImportFile[];
  data: FinanceData;
  onImport: (plan: ImportPlan) => void;
  onClose: () => void;
}) {
  const [ids] = useState(() => files.map((f) => f.statement.rows.map(newId)));
  const [destinations, setDestinations] = useState(() => guessDestinations(files, data));
  const [changes, setChanges] = useState(() => new Map<string, RowChange>());
  const plan = useMemo(
    () => planImport(data, files, destinations, changes, ids),
    [data, files, destinations, changes, ids],
  );
  const owed = useMemo(() => owedAfter(data, plan), [data, plan]);

  const patch = (id: string, change: RowChange) =>
    setChanges((all) => new Map(all).set(id, { ...all.get(id), ...change }));
  const newIds = new Set([
    ...BANKS.filter((b) => !hasBank(data, b)).map((b) => newAccountId(b)),
    ...files.flatMap(({ statement: { bank, ref, type } }) =>
      bank && ref && type === "account" ? newAccountId(bank, ref) : [],
    ),
    ...destinations.flatMap((d) => accountOf(d) ?? []),
  ]);
  for (const a of data.accounts) newIds.delete(a.id);
  const accounts = [
    ...data.accounts.map((a) => ({ id: a.id, name: a.name })),
    ...[...newIds].map((id) => ({ id, name: `${newAccountName(id)} (nouveau compte)` })),
  ];
  const undecided = destinations.includes("");
  const count = plan.added.length;
  const nothing = count === 0 && plan.savings.length === 0;

  return (
    <Modal title="Vérifier l'import" onClose={onClose} wide>
      <ul className="space-y-3">
        {files.map(({ name, statement }, f) => {
          const { rows, note } = plan.files[f]!;
          const dates = statement.rows.map((r) => r.date).sort();
          const duplicates = rows.filter((r) => r.duplicate).length;
          const saved =
            destinations[f] === "savings" && plan.savings.find((s) => s.type === (statement.savingsType ?? "livret"));
          return (
            <li key={f} className="rounded-lg border border-line p-3 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 basis-60">
                  <p className="font-medium break-words">{name}</p>
                  {statement.ref && <p className="text-muted">Compte n° …{statement.ref}</p>}
                  <p className="text-muted">
                    {plural(statement.rows.length, "opération lue", "opérations lues")}
                    {dates.length > 0 && `, du ${formatDay(dates[0]!)} au ${formatDay(dates.at(-1)!)}`}
                    {duplicates > 0 && `, dont ${plural(duplicates, "déjà enregistrée", "déjà enregistrées")}`}
                  </p>
                </div>
                <select
                  aria-label={`Destination de ${name}`}
                  className="field w-full sm:w-72"
                  value={destinations[f]}
                  onChange={(e) =>
                    setDestinations((all) => all.map((d, i) => (i === f ? (e.target.value as Destination) : d)))
                  }
                >
                  {!destinations[f] && <option value="">Choisissez un compte</option>}
                  <optgroup label="Compte courant">
                    {accounts.map((a) => (
                      <option key={a.id} value={`account:${a.id}`}>
                        {a.name}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Carte à débit différé">
                    {accounts.map((a) => (
                      <option key={a.id} value={`card:${a.id}`}>
                        Carte de {a.name}
                      </option>
                    ))}
                  </optgroup>
                  {statement.type === "savings" && statement.closing !== undefined && (
                    <option value="savings">
                      Mon épargne : {SAVINGS_TYPES[statement.savingsType ?? "livret"].label}
                    </option>
                  )}
                  <option value="skip">Ne pas importer</option>
                </select>
              </div>
              {note && <p className="mt-2">{note}</p>}
              {saved && !note && (
                <p className="mt-2">
                  Solde enregistré : {formatMoney(saved.balance)} au {formatDay(saved.balanceDate)}. Les opérations du
                  livret ne sont pas importées.
                </p>
              )}
              {statement.check && destinations[f] !== "skip" && (
                <div className={`mt-2 rounded-lg p-3 ${statement.check.ok ? "bg-page" : "bg-notice"}`}>
                  <p>{statement.check.message}</p>
                  {statement.check.structure && <StructureHelp structure={statement.check.structure} />}
                </div>
              )}
              {statement.errors.length > 0 && destinations[f] !== "savings" && (
                <details className="mt-2 rounded-lg bg-notice p-3">
                  <summary>{plural(statement.errors.length, "ligne ignorée", "lignes ignorées")}</summary>
                  <ul className="mt-2 max-h-32 space-y-1 overflow-y-auto">
                    {statement.errors.map((e) => (
                      <li key={e.line}>
                        Ligne {e.line} : {e.reason}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {rows.length > 0 && (
                <Rows
                  key={destinations[f]}
                  rows={rows}
                  open={files.length === 1}
                  card={destinations[f]!.startsWith("card:")}
                  data={data}
                  onChange={patch}
                />
              )}
            </li>
          );
        })}
      </ul>

      {plan.accounts.length > 0 && (
        <div className="mt-4 space-y-2 text-sm">
          <h3 className="font-medium">Après l'import</h3>
          {plan.accounts.map((a) => {
            const gap = a.expected === undefined ? 0 : a.computed - a.expected;
            const left = owed.get(a.id) ?? 0;
            return (
              <div key={a.id} className={`rounded-lg p-3 ${gap ? "bg-notice" : "bg-page"}`}>
                {a.name} : {formatMoney(a.computed)}
                {a.expected !== undefined && !gap && ", identique au solde de la banque"}
                {gap !== 0 && `, alors que la banque indique ${formatMoney(a.expected!)}`}.
                {left > 0 && ` Achats par carte restant à prélever : ${formatMoney(left)}.`}
                {gap !== 0 && (
                  <ul className="mt-2 list-disc space-y-1 pl-5">
                    {a.reasons.map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                    {a.reasons.length === 0 && (
                      <li>Il manque sans doute un relevé, ou des opérations sont en double.</li>
                    )}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}

      {undecided && (
        <p className="mt-4 text-sm">Je n'ai pas reconnu tous les fichiers : choisissez un compte pour ceux-là.</p>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" className="btn" onClick={onClose}>
          Annuler
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={undecided || nothing}
          onClick={() => onImport(plan)}
        >
          {nothing ? "Rien à importer" : count ? `Importer ${plural(count, "opération", "opérations")}` : "Importer"}
        </button>
      </div>
    </Modal>
  );
}

const hasBank = (data: FinanceData, bank: Bank) => data.accounts.some((a) => a.name === bank);

function Rows({
  rows,
  open: initiallyOpen,
  card,
  data,
  onChange,
}: {
  rows: PlannedRow[];
  open: boolean;
  card: boolean;
  data: FinanceData;
  onChange: (id: string, change: RowChange) => void;
}) {
  // Un an de relevés fait des milliers de lignes : on ne les affiche qu'à la demande.
  const [open, setOpen] = useState(initiallyOpen);
  const accountNames = new Map(data.accounts.map((a) => [a.id, a.name]));
  const kindsFor = (r: PlannedRow): Kind[] => [
    ...new Set<Kind>([
      r.amount > 0 ? "income" : "expense",
      "savings",
      ...(data.accounts.length > 1 ? (["transfer"] as const) : []),
      ...(r.amount < 0 ? (["card"] as const) : []),
      r.kind,
    ]),
  ];
  return (
    <details className="mt-2" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Voir les opérations</summary>
      {open && (
        <div className="mt-2 max-h-[45dvh] overflow-auto rounded-lg border border-line">
          <table className="w-full">
            <thead className="sticky top-0 bg-surface text-left text-muted shadow-[0_1px_0_var(--line)]">
              <tr>
                <th className="w-10 p-3">
                  <input
                    type="checkbox"
                    aria-label="Tout sélectionner"
                    className="size-4 align-middle"
                    checked={rows.every((r) => r.selected)}
                    onChange={(e) => rows.forEach((r) => onChange(r.id, { selected: e.target.checked }))}
                  />
                </th>
                <th className="p-3 font-medium">Date</th>
                <th className="p-3 font-medium">Libellé</th>
                {!card && <th className="p-3 font-medium">Type</th>}
                <th className="p-3 text-right font-medium">Montant</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.id} className={r.selected ? "" : "text-muted"}>
                  <td className="px-3 py-1.5">
                    <input
                      type="checkbox"
                      aria-label={`Importer ${r.label}`}
                      className="size-4 align-middle"
                      checked={r.selected}
                      onChange={(e) => onChange(r.id, { selected: e.target.checked })}
                    />
                  </td>
                  <td className="px-3 py-1.5 whitespace-nowrap">{formatDay(r.date)}</td>
                  <td className="min-w-40 px-3 py-1.5">
                    {r.label}
                    {r.duplicate && <span className="text-muted"> (déjà enregistrée)</span>}
                    {r.kind === "transfer" && r.match && (
                      <span className="block text-muted">
                        Correspond à « {r.match.label} »
                        {accountNames.has(r.match.accountId) && `, ${accountNames.get(r.match.accountId)}`}
                      </span>
                    )}
                  </td>
                  {!card && (
                    <td className="px-3 py-1.5">
                      <select
                        aria-label={`Type de ${r.label}`}
                        className="field min-w-40"
                        value={r.kind}
                        onChange={(e) => onChange(r.id, { kind: e.target.value as Kind })}
                      >
                        {kindsFor(r).map((k) => (
                          <option key={k} value={k}>
                            {KIND_LABELS[k]}
                          </option>
                        ))}
                      </select>
                      {r.kind === "savings" && data.savings.length > 0 && (
                        <SavingsSelect
                          row={r}
                          savings={data.savings}
                          onChange={(savingsId) => onChange(r.id, { savingsId })}
                        />
                      )}
                    </td>
                  )}
                  <td className="px-3 py-1.5 text-right whitespace-nowrap">{formatSigned(r.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </details>
  );
}

function SavingsSelect({
  row,
  savings,
  onChange,
}: {
  row: PlannedRow;
  savings: SavingsAccount[];
  onChange: (id: string | undefined) => void;
}) {
  return (
    <select
      aria-label={`Livret de ${row.label}`}
      className="field mt-1 min-w-40"
      value={row.savingsId ?? ""}
      onChange={(e) => onChange(e.target.value || undefined)}
    >
      <option value="">Livret non précisé</option>
      {savings.map((s) => (
        <option key={s.id} value={s.id}>
          {s.name}
        </option>
      ))}
    </select>
  );
}
