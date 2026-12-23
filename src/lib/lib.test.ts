import { describe, expect, it } from "vitest";
import { decodeCsv, findDuplicates, findTransfers, guessKind, parseCsv } from "./csv";
import { parseAmount, parseDate } from "./format";
import { attachTransfers, ceilingStatus, guessSavings, savingsBalances } from "./savings";
import { balances, goalSaved, monthRange, monthStats, shiftMonth } from "./stats";
import { defaultData, isFinanceData, parseBackup, readFinanceData } from "./data";
import type { FinanceData } from "./types";

describe("parseAmount", () => {
  it.each([
    ["1 234,56", 123456],
    ["1\u202f234,56 €", 123456],
    ["1.234,56", 123456],
    ["1,234.56", 123456],
    ["1.234.567,8", 123456780],
    ["1,234", 123400],
    ["-12,5", -1250],
    ["−12.50", -1250],
    ["12,50-", -1250],
    ["+0,07", 7],
    ["0", 0],
  ])("%s", (raw, cents) => expect(parseAmount(raw)).toBe(cents));

  it.each(["", "abc", "1,2,3", "--5", "12,3456", "1.23,45"])("refuse « %s »", (raw) =>
    expect(parseAmount(raw)).toBeNull(),
  );
});

describe("parseDate", () => {
  it.each([
    ["05/02/2026", "2026-02-05"],
    ["5-2-26", "2026-02-05"],
    ["2026-02-05T10:00", "2026-02-05"],
    ["31/02/2026", null],
    ["02/25/2026", null],
    ["", null],
  ])("%s", (raw, iso) => expect(parseDate(raw)).toBe(iso));
});

const parseOne = (text: string) => parseCsv(text)[0]!;

describe("parseCsv", () => {
  it("lit un export français avec préambule et BOM", () => {
    const { rows, errors } = parseOne(
      '\uFEFFCompte n° 123\r\n\r\nDate;Libellé;Montant\r\n01/02/2026;"CB; CAFÉ";-3,50\r\n02/02/2026;SALAIRE;2 000,00\r\n',
    );
    expect(errors).toEqual([]);
    expect(rows).toEqual([
      { date: "2026-02-01", label: "CB; CAFÉ", amount: -350, kind: "expense" },
      { date: "2026-02-02", label: "SALAIRE", amount: 200000, kind: "income" },
    ]);
  });

  it("accepte la virgule comme séparateur et un autre ordre de colonnes", () => {
    expect(parseOne('Montant,Date,Libelle\n"-12,50",2026-01-03,Pain').rows[0]).toMatchObject({ amount: -1250 });
  });

  it("signale les lignes fautives au lieu de les tronquer", () => {
    const { rows, errors } = parseOne("Date,Libellé,Montant\n01/02/2026,Courses,-12,50\nhier,X,-1\n01/02/2026,Y,-1");
    expect(rows).toHaveLength(1);
    expect(errors.map((e) => e.line)).toEqual([2, 3]);
  });

  it("lit les colonnes Débit et Crédit, avec ou sans signe", () => {
    const { rows, errors } = parseOne(
      'Solde au 05/12/2026;1 000,00 €\n\nDate;Libellé;Débit euros;Crédit euros;\n01/12/2026;"CB\n  PAIN";3,50;;\n02/12/2026;VIR;;20,00;\n03/12/2026;GAZ;-40,00;;\n04/12/2026;X;1,00;2,00;\n',
    );
    expect(rows.map((r) => [r.label, r.amount])).toEqual([
      ["CB PAIN", -350],
      ["VIR", 2000],
      ["GAZ", -4000],
    ]);
    expect(errors).toHaveLength(1);
  });

  it("lit les titres de colonnes en anglais", () => {
    const text =
      'dateOp;dateVal;label;category;amount;accountbalance\n2026-12-01;2026-12-02;"CARTE";Courses;-12,50;99.10';
    expect(parseOne(text).rows).toMatchObject([{ date: "2026-12-01", label: "CARTE", amount: -1250 }]);
  });

  it("calcule le solde de départ malgré une ligne à zéro ou un total", () => {
    const read = (row: string) =>
      parseOne(`Solde au 05/12/2026 100,00 €\nDate;Libellé;Débit;Crédit\n01/12/2026;A;500,00;\n${row}\n`).opening;
    expect(read("02/12/2026;INFO;0,00;")).toBe(60_000);
    expect(read(";Total;500,00;")).toBe(60_000);
    expect(read("02/12/2026;B;illisible;")).toBeUndefined();
  });

  it("sépare les comptes placés à la suite dans un même fichier, avec leur solde", () => {
    const one = (name: string, solde: string) =>
      `${name}\nSolde au 05/12/2026 ${solde} €\n\nDate;Libellé;Débit euros;Crédit euros\n01/12/2026;A;1,00;\n`;
    const results = parseCsv(one("Compte de Dépôt", "1 234,56") + "\n" + one("Livret A", "-10,00"));
    expect(results).toMatchObject([
      { closing: 123_456, opening: 123_556, closingDate: "2026-12-05", errors: [], layout: "Crédit Agricole" },
      { closing: -1000, errors: [] },
    ]);
    expect(results[1]!.title).toContain("livret a");
  });

  it("refuse un fichier sans les colonnes attendues", () => {
    expect(() => parseCsv("a;b;c\n1;2;3")).toThrow(/Date, Libellé et Montant/);
  });

  it("décode le Windows-1252", () => {
    const bytes = new Uint8Array([0x4c, 0x69, 0x62, 0x65, 0x6c, 0x6c, 0xe9]);
    expect(decodeCsv(bytes.buffer)).toBe("Libellé");
  });

  it("reconnaît les virements d'épargne", () => {
    expect(guessKind("VIR LIVRET A", -5000)).toBe("savings");
    expect(guessKind("Virement épargne", -5000)).toBe("savings");
    expect(guessKind("INTERETS LIVRET A", 5000)).toBe("income");
    expect(guessKind("PELOUSE & CO", -5000)).toBe("expense");
  });

  it("ne marque comme doublons que les occurrences déjà connues", () => {
    const row = { date: "2026-02-01", label: "Café", amount: -350, kind: "expense" as const };
    expect(findDuplicates([row, row], [{ ...row, id: "1", accountId: "a" }])).toEqual([true, false]);
  });
});

describe("findTransfers", () => {
  const tx = (id: string, change: object) => ({
    ...{ id, accountId: "a", date: "2026-02-01", label: "VIR COMPTE JOINT", amount: -500, kind: "expense" as const },
    ...change,
  });
  const row = { date: "2026-02-03", label: "Virement de M. X", amount: 500, kind: "income" as const };
  const ids = (rows: (typeof row)[], list: ReturnType<typeof tx>[]) => findTransfers(rows, "b", list).map((t) => t?.id);

  it("associe chaque virement une seule fois, au plus proche", () => {
    expect(ids([row, row, row], [tx("1", {}), tx("2", { date: "2026-02-03" })])).toEqual(["2", "1", undefined]);
  });

  it("ignore un autre montant, une date éloignée, le même compte ou un libellé sans virement", () => {
    const others = [
      tx("1", { amount: -501 }),
      tx("2", { date: "2026-02-10" }),
      tx("3", { accountId: "b" }),
      tx("4", { label: "CB MAGASIN" }),
      tx("5", { kind: "savings" }),
    ];
    expect(ids([row], others)).toEqual([undefined]);
    expect(ids([{ ...row, label: "Remboursement" }], [tx("1", {})])).toEqual([undefined]);
  });
});

describe("statistiques", () => {
  const data: FinanceData = {
    version: 3,
    accounts: [
      { id: "a", name: "Perso", initial: 10_000 },
      { id: "b", name: "Joint", initial: 0 },
    ],
    savings: [{ id: "s", name: "Livret A", type: "livret-a", balance: 5_000, balanceDate: "2026-02-02" }],
    goals: [{ id: "g", name: "Vacances", target: 100_000, initial: 5_000 }],
    transactions: [
      { id: "1", accountId: "a", date: "2026-02-01", label: "Salaire", amount: 200_000, kind: "income" },
      { id: "2", accountId: "a", date: "2026-02-02", label: "Loyer", amount: -80_000, kind: "expense" },
      {
        id: "3",
        accountId: "a",
        date: "2026-02-03",
        label: "Épargne",
        amount: -50_000,
        kind: "savings",
        goalId: "g",
        savingsId: "s",
      },
      {
        id: "4",
        accountId: "a",
        date: "2026-02-04",
        label: "Retrait",
        amount: 10_000,
        kind: "savings",
        goalId: "g",
        savingsId: "s",
      },
    ],
  };

  it("un virement d'épargne ne change pas le solde total", () => {
    expect(balances(data)).toMatchObject({ savings: { total: 45_000 }, total: 135_000, unmatchedTransfers: 0 });
    expect(balances(data).byAccount.get("a")).toBe(90_000);
    expect(goalSaved(data.goals[0]!, data.transactions, new Map())).toBe(45_000);
  });

  it("calcule le taux d'épargne net du mois", () => {
    expect(monthStats(data.transactions, "2026-02")).toMatchObject({ expenses: 80_000, savingsRate: 0.2 });
    expect(monthStats(data.transactions, "2026-03").savingsRate).toBeNull();
  });

  it("un virement entre comptes ne change ni le total, ni les revenus, ni les dépenses", () => {
    const base = { date: "2026-02-05", label: "Virement", kind: "transfer" as const };
    const out = { ...base, id: "5", accountId: "a", amount: -20_000 };
    const both = {
      ...data,
      transactions: [...data.transactions, out, { ...out, id: "6", accountId: "b", amount: 20_000 }],
    };
    expect(balances(both)).toMatchObject({ total: 135_000, unmatchedTransfers: 0 });
    expect(balances(both).byAccount.get("b")).toBe(20_000);
    expect(monthStats(both.transactions, "2026-02")).toEqual(monthStats(data.transactions, "2026-02"));
    expect(balances({ ...data, transactions: [...data.transactions, out] }).unmatchedTransfers).toBe(-20_000);
  });

  it("refuse une opération rattachée à un compte inconnu", () => {
    expect(isFinanceData({ ...data, accounts: [data.accounts[1]!] })).toBe(false);
  });

  it("n'ajoute au livret que les virements postérieurs au solde saisi", () => {
    const at = (balanceDate: string) =>
      savingsBalances({ ...data, savings: [{ ...data.savings[0]!, balanceDate }] }).byId.get("s");
    expect(at("2026-02-02")).toBe(45_000);
    expect(at("2026-02-03")).toBe(-5_000);
    expect(at("2026-02-04")).toBe(5_000);
  });

  it("sépare l'épargne disponible, bloquée et sans livret", () => {
    const pel = { id: "p", name: "PEL", type: "pel" as const, balance: 700, balanceDate: "2026-01-01" };
    const orphan = { ...data.transactions[2]!, id: "9", savingsId: undefined, amount: -30 };
    const result = savingsBalances({
      savings: [...data.savings, pel],
      transactions: [...data.transactions, orphan],
    });
    expect(result).toMatchObject({ available: 45_000, locked: 700, unassigned: 30, total: 45_730 });
  });

  it("un objectif relié à un livret suit son solde", () => {
    const goal = { ...data.goals[0]!, savingsId: "s" };
    expect(goalSaved(goal, data.transactions, new Map([["s", 777]]))).toBe(777);
    expect(goalSaved(goal, data.transactions, new Map())).toBe(45_000);
  });

  it("reconnaît le livret d'après le libellé, sans deviner en cas de doute", () => {
    const livret = (id: string, type: "livret-a" | "ldds", name: string) => ({
      ...{ id, type, name, balance: 0, balanceDate: "2026-01-01" },
    });
    const list = [livret("1", "livret-a", "Livret A"), livret("2", "ldds", "Écolo")];
    expect(guessSavings("VIR LIVRET A", list)).toBe("1");
    expect(guessSavings("VIR LDD", list)).toBe("2");
    expect(guessSavings("virement ecolo", list)).toBe("2");
    expect(guessSavings("VIR EPARGNE", list)).toBeUndefined();
    expect(guessSavings("VIR EPARGNE", list.slice(0, 1))).toBe("1");
    expect(guessSavings("VIR PEL", list)).toBeUndefined();
    expect(guessSavings("VIR LIVRET A", [...list, livret("3", "livret-a", "Livret de Zoé")])).toBe("1");
  });

  it("rattache les virements existants à un nouveau livret", () => {
    const loose = { ...data, transactions: data.transactions.map((t) => ({ ...t, savingsId: undefined })) };
    expect(attachTransfers(loose).transactions.map((t) => t.savingsId)).toEqual([undefined, undefined, "s", "s"]);
  });

  it("signale l'approche du plafond", () => {
    expect(ceilingStatus("ldds", 1_079_999)).toBeNull();
    expect(ceilingStatus("ldds", 1_080_000)).toBe("near");
    expect(ceilingStatus("ldds", 1_200_000)).toBe("reached");
    expect(ceilingStatus("livret", 9_999_999)).toBeNull();
  });

  it("convertit la version 2 sans changer le solde total", () => {
    const { savings: _, ...rest } = data;
    const old = { ...rest, version: 2, transactions: data.transactions.map(({ savingsId: _s, ...t }) => t) };
    const migrated = readFinanceData(old)!;
    expect(migrated.savings).toMatchObject([{ balance: 5_000, balanceDate: "2026-02-02" }]);
    expect(balances(migrated).total).toBe(135_000);
  });

  it("passe les années", () => {
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(monthRange("2025-11", "2026-02")).toHaveLength(4);
  });

  it("lit les deux formats de sauvegarde", () => {
    expect(parseBackup(JSON.stringify(data))).toEqual(data);
    expect(parseBackup(JSON.stringify({ revision: 4, data }))).toEqual(data);
    expect(parseBackup("{oops")).toBeNull();
  });

  it("valide les données stockées", () => {
    expect(isFinanceData(data)).toBe(true);
    expect(isFinanceData(defaultData())).toBe(true);
    expect(isFinanceData({ ...data, transactions: [{ id: 1 }] })).toBe(false);
  });
});
