import { describe, expect, it } from "vitest";
import { overdueCards, settleCards } from "./cards";
import { defaultData, isFinanceData } from "./data";
import { applyImport, guessDestination, guessDestinations, planImport, type ImportFile } from "./import";
import type { Statement } from "./statement";
import { balances, monthStats } from "./stats";
import type { FinanceData, Transaction } from "./types";

type Row = [date: string, label: string, amount: number];
let n = 0;
const file = (rows: Row[], more: Partial<Statement> = {}): ImportFile => ({
  name: `f${n++}`,
  statement: {
    type: "account",
    bank: "Crédit Agricole",
    errors: [],
    rows: rows.map(([date, label, amount]) => ({ date, label, amount, kind: amount > 0 ? "income" : "expense" })),
    ...more,
  },
});
function run(data: FinanceData, ...files: ImportFile[]) {
  const ids = files.map((f) => f.statement.rows.map(() => `id${n++}`));
  const to = guessDestinations(files, data);
  const plan = planImport(data, files, to, new Map(), ids);
  const after = applyImport(data, plan);
  expect(isFinanceData(after)).toBe(true);
  expect(applyImport(after, plan)).toEqual(after); // Réexécution après une coupure.
  return { plan, after };
}
const expenses = (d: FinanceData, month: string) => monthStats(settleCards(d.transactions).effective, month).expenses;

const account = () =>
  file(
    [
      ["2026-11-02", "SALAIRE", 200_000],
      ["2026-11-30", "PRELEVEMENT CARTE DEBIT DIFFERE", -8_000],
      ["2026-12-31", "PRELEVEMENT CARTE DEBIT DIFFERE", -5_000],
    ],
    { opening: 10_000, closing: 197_000 },
  );
const november = () =>
  file(
    [
      ["2026-11-05", "COURSES", -5_000],
      ["2026-11-10", "ESSENCE", -3_000],
    ],
    { type: "card" },
  );

describe("import de plusieurs relevés", () => {
  it("remplace le compte vide, règle le solde et vérifie celui de la banque", () => {
    const { plan, after } = run(defaultData(), account());
    expect(after.accounts).toEqual([{ id: "compte-principal", name: "Crédit Agricole", initial: 10_000 }]);
    expect(plan.accounts).toMatchObject([{ computed: 197_000, expected: 197_000 }]);
  });

  it("compte les achats par carte une seule fois, quel que soit l'ordre d'import", () => {
    const together = run(defaultData(), november(), account()).after;
    const cardFirst = run(run(defaultData(), november()).after, account()).after;
    const accountFirst = run(run(defaultData(), account()).after, november()).after;
    for (const d of [together, cardFirst, accountFirst]) {
      expect(expenses(d, "2026-11")).toBe(8_000);
      // Sans relevé de carte pour décembre, le prélèvement reste une dépense.
      expect(expenses(d, "2026-12")).toBe(5_000);
      expect(balances(d).total).toBe(197_000);
      expect(d.accounts).toHaveLength(1);
    }
  });

  it("déduit du solde les achats pas encore prélevés", () => {
    const december = file([["2026-12-20", "CADEAUX", -7_000]], { type: "card" });
    const { after } = run(defaultData(), file([["2026-12-01", "SALAIRE", 100_000]], { opening: 0 }), december);
    expect(balances(after).total).toBe(93_000);
    expect(balances(after).cards.get("compte-principal")).toBe(7_000);
  });

  it("reconnaît le prélèvement grâce au total du relevé, même avec un libellé inconnu", () => {
    const { after } = run(defaultData(), file([["2026-12-01", "OPERATION XYZ", -8_000]]), november());
    expect(after.transactions.find((t) => t.label === "OPERATION XYZ")!.kind).toBe("card");
  });

  it("ignore un relevé de carte dont les achats sont déjà détaillés dans le compte", () => {
    const rows: Row[] = [
      ["2026-11-05", "A", -100],
      ["2026-11-06", "B", -200],
      ["2026-11-07", "C", -300],
    ];
    const { plan, after } = run(defaultData(), file(rows), file(rows, { type: "card" }));
    expect(plan.files[1]!.note).toMatch(/déjà un par un/);
    expect(after.transactions).toHaveLength(3);
  });

  it("n'importe rien deux fois, même si deux fichiers se chevauchent", () => {
    const first = run(defaultData(), account(), account(), november()).after;
    expect(first.transactions).toHaveLength(5);
    expect(run(first, account(), november()).after).toEqual(first);
  });

  it("relie les virements entre deux banques importées ensemble", () => {
    const { after } = run(
      defaultData(),
      file([["2026-12-01", "VIR VERS BOURSO", -500]]),
      file([["2026-12-02", "VIR RECU", 500]], { bank: "Boursorama" }),
    );
    expect(after.accounts.map((a) => a.name)).toEqual(["Crédit Agricole", "Boursorama"]);
    expect(after.transactions.map((t) => t.kind)).toEqual(["transfer", "transfer"]);
  });

  it("recule le solde de départ quand on ajoute un relevé plus ancien", () => {
    const { after } = run(defaultData(), account());
    const older = run(after, file([["2026-10-05", "GAZ", -1_000]], { opening: 11_000, closing: 10_000 })).after;
    expect(older.accounts[0]!.initial).toBe(11_000);
    expect(balances(older).total).toBe(197_000);
  });

  it("ne mélange pas deux comptes de la même banque", () => {
    const a = () => file([["2026-12-01", "A", -100]], { ref: "0011", opening: 600, closing: 500 });
    const b = () => file([["2026-12-02", "B", -50]], { ref: "0022", opening: 950, closing: 900 });
    const { after } = run(defaultData(), a(), b());
    expect(after.accounts.map((x) => [x.name, x.initial])).toEqual([
      ["Crédit Agricole …0011", 600],
      ["Crédit Agricole …0022", 950],
    ]);
    // Un compte nommé par l'utilisateur : impossible de deviner lequel des deux c'est.
    const named = defaultData();
    named.accounts[0]!.name = "Compte courant CA";
    expect(guessDestinations([a(), b()], named)).toEqual(["", ""]);
    const main = "account:compte-principal" as const;
    const plan = planImport(named, [a(), b()], [main, main], new Map(), [["x"], ["y"]]);
    expect(plan.accounts[0]!.reasons[0]).toMatch(/2 comptes différents/);
  });

  it("explique un écart dû à d'anciennes opérations", () => {
    const old = run(defaultData(), file([["2026-01-05", "ESSAI", -1_000]])).after;
    expect(run(old, account()).plan.accounts[0]!.reasons[0]).toMatch(/déjà 1 opération.*Tout effacer/);
  });

  it("signale un relevé manquant", () => {
    const gap = file([["2027-02-05", "GAZ", -1_000]], { opening: 50_000, closing: 49_000 });
    const { plan } = run(defaultData(), account(), gap);
    expect(plan.accounts[0]).toMatchObject({ computed: 196_000, expected: 49_000 });
    expect(plan.accounts[0]!.reasons).toEqual([expect.stringMatching(/manque un relevé entre/)]);
  });

  it("met à jour le solde d'un livret sans importer ses opérations", () => {
    const livret = (closing: number, closingDate: string) =>
      file([["2026-12-01", "VIR", 100]], { type: "savings", savingsType: "livret-a", closing, closingDate });
    const { after } = run(defaultData(), livret(500_000, "2026-12-22"));
    expect(after.savings).toMatchObject([{ name: "Livret A", balance: 500_000, balanceDate: "2026-12-22" }]);
    expect(after.transactions).toEqual([]);
    expect(run(after, livret(1, "2026-11-01")).after.savings).toEqual(after.savings);
  });

  it("demande le compte quand rien ne permet de le reconnaître", () => {
    const { after } = run(defaultData(), account(), file([["2026-12-01", "X", -1]], { bank: "Boursorama" }));
    expect(guessDestination(file([["2026-12-05", "Y", -9]], { bank: undefined }), after)).toBe("");
  });
});

it("alerte si des achats par carte n'ont jamais de prélèvement", () => {
  const tx = (date: string, amount: number, more: Partial<Transaction> = {}): Transaction => ({
    ...{ id: date + amount, accountId: "a", date, label: "x", amount, kind: "expense" },
    ...more,
  });
  const old = tx("2026-06-01", -100, { card: true });
  expect(overdueCards([old, tx("2026-06-20", -5)], "a")).toBe(0);
  expect(overdueCards([old, tx("2026-12-01", -5)], "a")).toBe(100);
  expect(overdueCards([old, tx("2026-06-30", -100, { kind: "card" }), tx("2026-12-01", -5)], "a")).toBe(0);
});
