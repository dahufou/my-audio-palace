import { ChevronLeft, ChevronRight, Database, Plus, Upload } from "lucide-react";
import { useRef, useState, type ChangeEvent } from "react";
import { BalanceForm } from "./BalanceForm";
import { GoalForm } from "./GoalForm";
import { Goals } from "./Goals";
import { ImportDialog } from "./ImportDialog";
import { IncomeExpenseChart } from "./IncomeExpenseChart";
import { TransactionForm } from "./TransactionForm";
import { TransactionList } from "./TransactionList";
import { decodeCsv, parseCsv, type CsvResult } from "../lib/csv";
import { formatMoney, formatMonth, formatPercent, today } from "../lib/format";
import { balances, monthOf, monthRange, monthStats, shiftMonth } from "../lib/stats";
import type { Goal, Transaction } from "../lib/types";
import type { Finance } from "../useFinance";
import { DataDialog } from "./DataDialog";

type Dialog =
  | { type: "transaction"; transaction?: Transaction }
  | { type: "goal"; goal?: Goal }
  | { type: "balance" }
  | { type: "data" }
  | { type: "import"; fileName: string; result: CsvResult };

export function Dashboard({ finance }: { finance: Finance }) {
  const { transactions, goals, initialBalance } = finance.data;
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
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
  const stats = monthStats(transactions, month);
  const known = [...transactions.map(monthOf), currentMonth, month].sort();
  const months = monthRange(known[0]!, known.at(-1)!);
  const chartMonths = monthRange(shiftMonth(month, -5), month).map((m) => monthStats(transactions, m));
  const close = () => setDialog(null);

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // Permet de choisir à nouveau le même fichier.
    if (!file) return;
    setImportError(null);
    try {
      const result = parseCsv(decodeCsv(await file.arrayBuffer()));
      if (!result.rows.length && !result.errors.length) throw new Error("Le fichier ne contient aucune opération.");
      setDialog({ type: "import", fileName: file.name, result });
    } catch (error) {
      setImportError(`${file.name} : ${error instanceof Error ? error.message : "lecture impossible."}`);
    }
  }

  function deleteTransaction(t: Transaction) {
    if (confirm(`Supprimer l'opération « ${t.label} » ?`)) finance.deleteTransaction(t.id);
  }

  function deleteGoal(g: Goal) {
    const initial = g.initial
      ? ` Les ${formatMoney(g.initial)} déjà épargnés avant le suivi seront retirés du solde.`
      : "";
    if (confirm(`Supprimer l'objectif « ${g.name} » ? Ses virements sont conservés, sans objectif.${initial}`))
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
            accept=".csv,text/csv"
            className="hidden"
            aria-label="Fichier CSV"
            onChange={onFile}
          />
          <button type="button" className="btn" onClick={() => setDialog({ type: "data" })}>
            <Database size={16} /> Mes données
          </button>
          <button type="button" className="btn" onClick={() => fileInput.current?.click()}>
            <Upload size={16} /> Importer un CSV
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
        importError,
      ].map(
        (message, i) =>
          message && (
            <p key={i} role="alert" className="mb-4 rounded-lg bg-notice p-4 text-sm break-words">
              {message}
            </p>
          ),
      )}

      <main className="grid items-start gap-5 lg:grid-cols-3">
        <div className="grid min-w-0 gap-5 lg:col-span-2">
          <section className="card" aria-labelledby="balance-title">
            <h2 id="balance-title" className="text-sm text-muted">
              Solde total
            </h2>
            <p className="mt-1 text-4xl font-semibold tracking-tight sm:text-5xl">{formatMoney(total.total)}</p>
            <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
              <span>
                <span className="text-muted">Compte courant</span> {formatMoney(total.checking)}
              </span>
              <span>
                <span className="text-muted">Épargne</span> {formatMoney(total.savings)}
              </span>
              <button
                type="button"
                className="min-h-10 text-muted underline underline-offset-4 hover:text-ink"
                onClick={() => setDialog({ type: "balance" })}
              >
                Solde de départ : {formatMoney(initialBalance)}
              </button>
            </div>
          </section>

          {transactions.length === 0 && (
            <p className="text-sm text-muted">
              Aucune opération pour l'instant. Importez le relevé CSV de votre banque (colonnes Date, Libellé, Montant),
              ajoutez une opération à la main, ou téléchargez un{" "}
              <a className="text-ink underline underline-offset-4" href="/exemple-releve.csv" download>
                relevé d'exemple
              </a>{" "}
              pour essayer.
            </p>
          )}

          <div className="flex items-center gap-1">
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
            transactions={transactions.filter((t) => monthOf(t) === month)}
            goals={goals}
            onEdit={(transaction) => setDialog({ type: "transaction", transaction })}
            onDelete={deleteTransaction}
          />
        </div>

        <Goals
          goals={goals}
          transactions={transactions}
          totalSavings={total.savings}
          onAdd={() => setDialog({ type: "goal" })}
          onEdit={(goal) => setDialog({ type: "goal", goal })}
          onDelete={deleteGoal}
        />
      </main>

      {dialog?.type === "transaction" && (
        <TransactionForm
          transaction={dialog.transaction}
          goals={goals}
          onClose={close}
          onSave={(t) => {
            if (dialog.transaction) finance.updateTransaction(dialog.transaction.id, t);
            else finance.addTransactions([t]);
            setMonth(monthOf(t));
            close();
          }}
        />
      )}
      {dialog?.type === "goal" && (
        <GoalForm
          goal={dialog.goal}
          onClose={close}
          onSave={(g) => {
            finance.saveGoal(g, dialog.goal?.id);
            close();
          }}
        />
      )}
      {dialog?.type === "balance" && (
        <BalanceForm
          value={initialBalance}
          onClose={close}
          onSave={(cents) => {
            finance.setInitialBalance(cents);
            close();
          }}
        />
      )}
      {dialog?.type === "data" && <DataDialog finance={finance} onClose={close} />}
      {dialog?.type === "import" && (
        <ImportDialog
          fileName={dialog.fileName}
          result={dialog.result}
          existing={transactions}
          onClose={close}
          onImport={(rows) => {
            finance.addTransactions(rows);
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
