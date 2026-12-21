import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatMoney, formatMonth, formatMonthShort, wideSpaces } from "../lib/format";
import type { MonthStats } from "../lib/stats";

const SERIES = [
  { key: "income", label: "Revenus", color: "var(--income)" },
  { key: "expenses", label: "Dépenses", color: "var(--expense)" },
] as const;

const number = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat("fr-FR", { notation: "compact" });

export function IncomeExpenseChart({ months }: { months: MonthStats[] }) {
  const max = Math.max(...months.flatMap((m) => [m.income, m.expenses]));
  const tick = (cents: number) => wideSpaces(`${(max >= 1_000_000 ? compact : number).format(cents / 100)}\u00a0€`);

  return (
    <section className="card" aria-labelledby="chart-title">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <h2 id="chart-title" className="font-semibold">
          Revenus et dépenses sur 6 mois
        </h2>
        <ul className="flex gap-4 text-sm text-muted">
          {SERIES.map((s) => (
            <li key={s.key} className="flex items-center gap-2">
              <span className="size-3 rounded-sm" style={{ background: s.color }} />
              {s.label}
            </li>
          ))}
        </ul>
      </div>
      {max === 0 ? (
        <p className="grid h-64 place-items-center text-center text-sm text-muted">
          Aucun revenu ni dépense sur cette période.
        </p>
      ) : (
        <>
          <div className="h-64">
            <ResponsiveContainer>
              <BarChart data={months} barGap={2} maxBarSize={24} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--line)" />
                <XAxis
                  dataKey="month"
                  tickFormatter={formatMonthShort}
                  tick={{ fill: "var(--muted)", fontSize: 12 }}
                  tickLine={false}
                  axisLine={{ stroke: "var(--line)" }}
                />
                <YAxis
                  width="auto"
                  tickFormatter={tick}
                  tick={{ fill: "var(--muted)", fontSize: 12 }}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip cursor={{ fill: "var(--page)" }} content={<ChartTooltip />} isAnimationActive={false} />
                {SERIES.map((s) => (
                  <Bar
                    key={s.key}
                    dataKey={s.key}
                    name={s.label}
                    fill={s.color}
                    radius={[4, 4, 0, 0]}
                    isAnimationActive={false}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
          <details className="mt-4 text-sm">
            <summary className="w-fit text-muted hover:text-ink">Voir les chiffres</summary>
            <div className="overflow-x-auto">
              <table className="mt-2 w-full">
                <thead className="text-muted">
                  <tr>
                    <th className="py-1.5 text-left font-medium">Mois</th>
                    <th className="py-1.5 text-right font-medium">Revenus</th>
                    <th className="py-1.5 text-right font-medium">Dépenses</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {months.map((m) => (
                    <tr key={m.month}>
                      <td className="py-1.5">{formatMonth(m.month)}</td>
                      <td className="py-1.5 text-right">{formatMoney(m.income)}</td>
                      <td className="py-1.5 text-right">{formatMoney(m.expenses)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </section>
  );
}

function ChartTooltip({ active, payload }: { active?: boolean; payload?: readonly { payload?: MonthStats }[] }) {
  const stats = payload?.[0]?.payload;
  if (!active || !stats) return null;
  return (
    <div className="rounded-lg border border-line bg-surface p-3 text-sm shadow-lg">
      <p className="mb-1 text-muted">{formatMonth(stats.month)}</p>
      {SERIES.map((s) => (
        <p key={s.key} className="flex items-center gap-2">
          <span className="h-0.5 w-3" style={{ background: s.color }} />
          <strong className="font-semibold">{formatMoney(stats[s.key])}</strong>
          <span className="text-muted">{s.label}</span>
        </p>
      ))}
    </div>
  );
}
