import { ChevronLeft, ChevronRight, Database, Pencil, Plus, Upload } from "lucide-react";
import { useRef, useState, type ChangeEvent } from "react";
import { AccountForm } from "./AccountForm";
import { GoalForm } from "./GoalForm";
import { Goals } from "./Goals";
import { ImportDialog } from "./ImportDialog";
import { IncomeExpenseChart } from "./IncomeExpenseChart";
import { TransactionForm } from "./TransactionForm";
import { TransactionList } from "./TransactionList";
import type { CsvResult } from "../lib/csv";
import { readStatement } from "../lib/statement";
import { StatementError, type Structure } from "../lib/statementError";
import { formatMoney, formatMonth, formatPercent, formatSigned, today } from "../lib/format";
import { balances, monthOf, monthRange, monthStats, shiftMonth } from "../lib/stats";
import type { Account, Goal, SavingsAccount, Transaction } from "../lib/types";
import type { Finance } from "../useFinance";
import { Savings } from "./Savings";
import { SavingsForm } from "./SavingsForm";
import { StructureHelp } from "./StructureHelp";
import { DataDialog } from "./DataDialog";

type Dialog =
  | { type: "transaction"; transaction?: Transaction }
  | { type: "goal"; goal?: Goal }
  | { type: "account"; account?: Account }
  | { type: "savings"; account?: SavingsAccount }
  | { type: "data" }
  | { type: "import"; fileName: string; result: CsvResult };

export function Dashboard({ finance }: { finance: Finance }) {
  const { transactions, goals, accounts, savings } = finance.data;
  const [filter, setFilter] = useState("");
  // Le compte filtré a pu être supprimé, y compris depuis un autre appareil.
  const accountFilter = accounts.length > 1 && accounts.some((a) => a.id === filter) ? filter : "";
  const visible = accountFilter ? transactions.filter((t) => t.accountId === accountFilter) : transactions;
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [importError, setImportError] = useState<{ message: string; structure?: Structure } | null>(null);
  const [reading, setReading] = useState(false);
  const currentMonth = today().slice(0, 7);
  // À l'ouverture, on affiche le dernier mois qui contient des données.
  const [month, setMonth] = useState(
    () =>
      transactions
        .map(monthOf)
        .filter((m) => m <= currentMonth)
        .sort()
        .at(-1) ?? currentMonth,
  );
  const fileInput = useRef<HTMLInputElement>(null);

  const total = balances(finance.data);
  const stats = monthStats(visible, month);
  const known = [...transactions.map(monthOf), currentMonth, month].sort();
  const months = monthRange(known[0]!, known.at(-1)!);
  const chartMonths = monthRange(shiftMonth(month, -5), month).map((m) => monthStats(visible, m));
  const close = () => setDialog(null);

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // Permet de choisir à nouveau le même fichier.
    if (!file) return;
    setImportError(null);
    setReading(true);
    try {
      const result = await readStatement(await file.arrayBuffer());
      if (!result.rows.length && !result.errors.length) throw new Error("Le fichier ne contient aucune opération.");
      setDialog({ type: "import", fileName: file.name, result });
    } catch (error) {
      setImportError({
        message: `${file.name} : ${error instanceof Error ? error.message : "lecture impossible."}`,
        structure: error instanceof StatementError ? error.structure : undefined,
      });
    } finally {
      setReading(false);
    }
  }

  function deleteTransaction(t: Transaction) {
    if (confirm(`Supprimer l'opération « ${t.label} » ?`)) finance.deleteTransaction(t.id);
  }

  function deleteAccount(a: Account) {
    const count = transactions.filter((t) => t.accountId === a.id).length;
    if (!confirm(`Supprimer le compte « ${a.name} » et toutes ses opérations (${count}) ?`)) return;
    finance.deleteAccount(a.id);
    close();
  }

  function deleteSavings(s: SavingsAccount) {
    if (!confirm(`Supprimer « ${s.name} » ? Son solde ne comptera plus. Ses virements sont conservés, sans livret.`))
      return;
    finance.deleteSavings(s.id);
    close();
  }

  function deleteGoal(g: Goal) {
    if (confirm(`Supprimer l'objectif « ${g.name} » ? Votre épargne et vos virements sont conservés.`))
      finance.deleteGoal(g.id);
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-xl font-semibold">Suivi financier</h1>
        <div className="flex flex-wrap gap-2">
          <input
            ref={fileInput}
            type="file"
            accept=".csv,.xlsx,.pdf"
            className="hidden"
            aria-label="Relevé bancaire"
            onChange={onFile}
          />
          <button type="button" className="btn" onClick={() => setDialog({ type: "data" })}>
            <Database size={16} /> Mes données
          </button>
          <button type="button" className="btn" disabled={reading} onClick={() => fileInput.current?.click()}>
            <Upload size={16} /> {reading ? "Lecture du relevé…" : "Importer un relevé"}
          </button>
          <button type="button" className="btn btn-primary" onClick={() => setDialog({ type: "transaction" })}>
            <Plus size={16} /> Ajouter
          </button>
        </div>
      </header>

      {[
        finance.offline &&
          "Le serveur ne répond pas. Vos derniers changements ne sont pas encore enregistrés : gardez cette page ouverte, l'envoi reprendra tout seul.",
        finance.backupFailed &&
          "La copie de sauvegarde quotidienne a échoué sur le serveur. Vérifiez le dossier de sauvegarde et l'espace disque.",
      ].map(
        (message, i) =>
          message && (
            <p key={i} role="alert" className="mb-4 rounded-lg bg-notice p-4 text-sm break-words">
              {message}
            </p>
          ),
      )}

      {importError && (
        <div role="alert" className="mb-4 rounded-lg bg-notice p-4 text-sm break-words">
          <p>{importError.message}</p>
          {importError.structure && <StructureHelp structure={importError.structure} />}
        </div>
      )}

      <main className="grid items-start gap-5 lg:grid-cols-3">
        <div className="grid min-w-0 gap-5 lg:col-span-2">
          <section className="card" aria-labelledby="balance-title">
            <h2 id="balance-title" className="text-sm text-muted">
              Solde total
            </h2>
            <p className="mt-1 text-4xl font-semibold tracking-tight sm:text-5xl">{formatMoney(total.total)}</p>
            <ul className="mt-4 divide-y divide-line text-sm">
              {accounts.map((account) => (
                <li key={account.id} className="flex min-h-11 items-center gap-2">
                  <span className="min-w-0 flex-1 break-words">{account.name}</span>
                  <span className="font-medium whitespace-nowrap">
                    {formatMoney(total.byAccount.get(account.id) ?? 0)}
                  </span>
                  <button
                    type="button"
                    className="icon-btn -mr-2"
                    onClick={() => setDialog({ type: "account", account })}
                    aria-label={`Modifier le compte ${account.name}`}
                  >
                    <Pencil size={15} />
                  </button>
                </li>
              ))}
              <li className="flex min-h-11 items-center gap-2 pr-10">
                <span className="flex-1">Épargne</span>
                <span className="font-medium whitespace-nowrap">{formatMoney(total.savings.total)}</span>
              </li>
            </ul>
            {total.unmatchedTransfers !== 0 && (
              <p className="mt-2 rounded-lg bg-notice p-3 text-sm">
                Des virements entre comptes n'ont qu'un seul côté enregistré (écart de{" "}
                {formatSigned(total.unmatchedTransfers)}). Importez le relevé de l'autre compte, ou corrigez le type de
                ces opérations.
              </p>
            )}
            <button type="button" className="btn mt-3" onClick={() => setDialog({ type: "account" })}>
              <Plus size={16} /> Ajouter un compte
            </button>
          </section>

          {transactions.length === 0 && (
            <p className="text-sm text-muted">
              Aucune opération pour l'instant. Importez le relevé de votre banque (CSV, Excel ou PDF), ajoutez une
              opération à la main, ou téléchargez un{" "}
              <a className="text-ink underline underline-offset-4" href="/exemple-releve.csv" download>
                relevé d'exemple
              </a>{" "}
              pour essayer.
            </p>
          )}

          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              className="icon-btn"
              aria-label="Mois précédent"
              onClick={() => setMonth(shiftMonth(month, -1))}
            >
              <ChevronLeft size={18} />
            </button>
            <select
              aria-label="Mois affiché"
              className="field w-auto font-medium"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
            >
              {months.toReversed().map((m) => (
                <option key={m} value={m}>
                  {formatMonth(m)}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="icon-btn"
              aria-label="Mois suivant"
              disabled={month === months.at(-1)}
              onClick={() => setMonth(shiftMonth(month, 1))}
            >
              <ChevronRight size={18} />
            </button>
            {accounts.length > 1 && (
              <select
                aria-label="Compte affiché"
                className="field w-auto max-w-full"
                value={accountFilter}
                onChange={(e) => setFilter(e.target.value)}
              >
                <option value="">Tous les comptes</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <dl className="card grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-4">
            <Stat
              label="Taux d'épargne"
              value={stats.savingsRate === null ? "Non calculable" : formatPercent(stats.savingsRate)}
              note={stats.savingsRate === null ? "Aucun revenu ce mois-ci" : "Épargne ÷ revenus"}
            />
            <Stat label="Épargné" value={formatMoney(stats.savings)} />
            <Stat label="Revenus" value={formatMoney(stats.income)} />
            <Stat label="Dépenses" value={formatMoney(stats.expenses)} />
          </dl>

          <IncomeExpenseChart months={chartMonths} />
          <TransactionList
            month={month}
            transactions={visible.filter((t) => monthOf(t) === month)}
            accounts={accounts}
            savings={savings}
            goals={goals}
            onEdit={(transaction) => setDialog({ type: "transaction", transaction })}
            onDelete={deleteTransaction}
          />
        </div>

        <div className="grid min-w-0 gap-5">
          <Savings
            accounts={savings}
            balances={total.savings}
            onAdd={() => setDialog({ type: "savings" })}
            onEdit={(account) => setDialog({ type: "savings", account })}
          />
          <Goals
            goals={goals}
            transactions={transactions}
            savings={savings}
            savingsBalances={total.savings.byId}
            onAdd={() => setDialog({ type: "goal" })}
            onEdit={(goal) => setDialog({ type: "goal", goal })}
            onDelete={deleteGoal}
          />
        </div>
      </main>

      {dialog?.type === "transaction" && (
        <TransactionForm
          transaction={dialog.transaction}
          accounts={accounts}
          defaultAccountId={accountFilter || accounts[0]!.id}
          goals={goals}
          savings={savings}
          onClose={close}
          onSave={(items) => {
            if (dialog.transaction) finance.updateTransaction(dialog.transaction.id, items[0]!);
            else finance.addTransactions(items);
            setMonth(monthOf(items[0]!));
            close();
          }}
        />
      )}
      {dialog?.type === "goal" && (
        <GoalForm
          goal={dialog.goal}
          savings={savings.filter((s) => !goals.some((g) => g.id !== dialog.goal?.id && g.savingsId === s.id))}
          onClose={close}
          onSave={(g) => {
            finance.saveGoal(g, dialog.goal?.id);
            close();
          }}
        />
      )}
      {dialog?.type === "account" && (
        <AccountForm
          account={dialog.account}
          onClose={close}
          onSave={(a) => {
            finance.saveAccount(a, dialog.account?.id);
            close();
          }}
          onDelete={dialog.account && accounts.length > 1 ? () => deleteAccount(dialog.account!) : undefined}
        />
      )}
      {dialog?.type === "savings" && (
        <SavingsForm
          account={dialog.account}
          currentBalance={dialog.account && total.savings.byId.get(dialog.account.id)}
          onClose={close}
          onSave={(s) => {
            finance.saveSavings(s, dialog.account?.id);
            close();
          }}
          onDelete={dialog.account && (() => deleteSavings(dialog.account!))}
        />
      )}
      {dialog?.type === "data" && <DataDialog finance={finance} onClose={close} />}
      {dialog?.type === "import" && (
        <ImportDialog
          fileName={dialog.fileName}
          result={dialog.result}
          accounts={accounts}
          savings={savings}
          defaultAccountId={accounts.length === 1 ? accounts[0]!.id : accountFilter}
          existing={transactions}
          onClose={close}
          onImport={(rows, counterparts) => {
            finance.addTransactions(rows, counterparts);
            setMonth(rows.map(monthOf).sort().at(-1)!);
            close();
          }}
        />
      )}
    </div>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div>
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="mt-1 text-lg font-semibold sm:text-xl">{value}</dd>
      {note && <dd className="text-sm text-muted">{note}</dd>}
    </div>
  );
}
