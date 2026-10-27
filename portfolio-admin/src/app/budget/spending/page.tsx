import Link from "next/link"
import CategoryBucketSelect from "@/components/budget/CategoryBucketSelect"
import ImportTransactionsForm from "@/components/budget/ImportTransactionsForm"
import { Card, StatTile } from "@/components/Card"
import ColumnChart from "@/components/charts/ColumnChart"
import { db } from "@/lib/db"
import { fmtMoney } from "@/lib/budget/money"
import { addMonths } from "@/lib/budget/plan"
import { SPENDING_WHERE, coverageDays, estimateChecks, loadBudget, spendingByCategory } from "@/lib/budget/service"
import { monthKeys, monthlyTotals, type EstimateCheck } from "@/lib/budget/spending"
import { requireAdminPage } from "@/lib/session"
import { addDays, daysBetween, fromISODate, toISODate } from "@/lib/training/dates"
import { shortDate } from "@/lib/training/format"
import { upEnabled } from "@/lib/up"

// Importing a year of transactions can take a while
export const maxDuration = 120

const PERIODS = [
  { months: 1, label: "Last month" },
  { months: 3, label: "3 months" },
  { months: 12, label: "12 months" },
]

const UNCATEGORISED = "uncategorised"

type Props = {
  searchParams: Promise<{ months?: string; category?: string }>
}

export default async function SpendingPage({ searchParams }: Props) {
  await requireAdminPage()
  const params = await searchParams
  const months = PERIODS.find((p) => String(p.months) === params.months)?.months ?? 3
  const category = params.category ?? null

  const { today, planned } = await loadBudget()
  const from = addDays(addMonths(today, -months), 1)
  const range = { gte: fromISODate(from), lte: fromISODate(today) }
  const yearAgo = addDays(today, -364)

  const [stored, categories, totals, otherOut, daily, days, checks, accounts, transactions] = await Promise.all([
    db.upTransaction.count(),
    db.upCategory.findMany({ orderBy: { name: "asc" } }),
    spendingByCategory(from, today),
    db.upTransaction.aggregate({ where: { categorizable: false, isTransfer: false, amountCents: { lt: 0 }, date: range }, _sum: { amountCents: true }, _count: true }),
    db.upTransaction.groupBy({ by: ["date"], where: { ...SPENDING_WHERE, date: { gte: fromISODate(yearAgo) } }, _sum: { amountCents: true } }),
    coverageDays(from, today),
    estimateChecks(planned, today),
    db.upAccount.findMany({ select: { id: true, name: true } }),
    db.upTransaction.findMany({
      where: {
        ...SPENDING_WHERE,
        date: range,
        ...(category ? { categoryId: category === UNCATEGORISED ? null : category } : {}),
      },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      take: 50,
    }),
  ])

  if (stored === 0) {
    return (
      <Card title="Spending">
        {upEnabled() ? (
          <>
            <p className="mb-4 text-sm text-gray-600">
              Import your Up transactions to see spending by category and check your bucket estimates against what you actually spend.
              After this they sync daily.
            </p>
            <ImportTransactionsForm />
          </>
        ) : (
          <p className="text-sm text-gray-600">
            Connect Up on the <Link href="/budget/settings" className="underline">settings page</Link> to see your spending.
          </p>
        )}
      </Card>
    )
  }

  const spentBy = new Map(totals.map((t) => [t.categoryId, t.spentCents]))
  const spent = totals.reduce((sum, t) => sum + t.spentCents, 0)
  const weeks = Math.max(1, days / 7)
  const names = new Map(categories.map((c) => [c.id, c.name]))
  const accountNames = new Map(accounts.map((a) => [a.id, a.name]))
  const buckets = planned.map((p) => ({ id: p.bucket.id, name: p.bucket.name }))
  const bucketNames = new Map(buckets.map((b) => [b.id, b.name]))

  const parents = categories
    .filter((c) => !c.parentId)
    .map((parent) => {
      const children = categories.filter((c) => c.parentId === parent.id)
      const total = children.reduce((sum, c) => sum + (spentBy.get(c.id) ?? 0), 0)
      return { parent, children: children.sort((a, b) => (spentBy.get(b.id) ?? 0) - (spentBy.get(a.id) ?? 0)), total }
    })
    .sort((a, b) => b.total - a.total)

  const monthList = monthKeys(today, 12)
  const monthly = monthlyTotals(
    daily.map((d) => ({ date: toISODate(d.date), spentCents: -(d._sum.amountCents ?? 0) })),
    monthList
  )
  const href = (overrides: { months?: number; category?: string | null }) => {
    const query = new URLSearchParams({ months: String(overrides.months ?? months) })
    const cat = overrides.category === undefined ? category : overrides.category
    if (cat) query.set("category", cat)
    return `/budget/spending?${query}`
  }
  const pct = (cents: number) => (spent > 0 ? `${Math.round((cents / spent) * 100)}%` : "")

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        {PERIODS.map((p) => (
          <Link
            key={p.months}
            href={href({ months: p.months })}
            className={`rounded-full px-3 py-1 text-sm ${p.months === months ? "bg-white text-gray-900" : "bg-black/30 text-gray-100 hover:bg-black/50"}`}
          >
            {p.label}
          </Link>
        ))}
        {days <= daysBetween(from, today) && (
          <span className="text-sm text-gray-200">Only {days} days of history imported so far</span>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Spent" value={fmtMoney(spent)} detail={`since ${shortDate(from)}, net of refunds`} />
        <StatTile label="Per week" value={fmtMoney(Math.round(spent / weeks))} detail="average" />
        <StatTile
          label="Uncategorised"
          value={fmtMoney(spentBy.get(null) ?? 0)}
          detail={<Link href={href({ category: UNCATEGORISED })} className="underline">Categorise in the Up app</Link>}
        />
        <StatTile
          label="Other money out"
          value={fmtMoney(-(otherOut._sum.amountCents ?? 0))}
          detail={`${otherOut._count} payments Up doesn't categorise (BPAY, other banks); not counted above`}
        />
      </div>

      <Card title="Spending by month">
        <ColumnChart
          title="Spending by month"
          unit="dollars"
          data={monthList.map((month, i) => ({
            label: fromISODate(`${month}-01`).toLocaleDateString("en-AU", { month: "short", timeZone: "UTC" }),
            value: Math.max(0, monthly[i]) / 100,
            partial: i === monthList.length - 1,
          }))}
        />
      </Card>

      <div className="grid gap-6 lg:grid-cols-[1fr_28rem]">
        <Card title="By category">
          <p className="mb-4 text-sm text-gray-600">
            Link categories to the bucket that pays for them, like Fuel and Car Insurance, Rego &amp; Maintenance to your car bucket, to
            check its estimate against what you really spend.
          </p>
          <div className="space-y-2">
            {parents.map(({ parent, children, total }) => (
              <details key={parent.id} open={total > 0} className="rounded-lg border border-gray-100">
                <summary className="flex cursor-pointer justify-between gap-4 px-3 py-2 text-sm">
                  <span className="font-medium text-gray-900">{parent.name}</span>
                  <span className="text-gray-700">
                    {fmtMoney(total)} <span className="text-gray-400">{pct(total)}</span>
                  </span>
                </summary>
                <ul className="divide-y divide-gray-50 px-3 pb-2">
                  {children.map((c) => {
                    const cents = spentBy.get(c.id) ?? 0
                    return (
                      <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-sm">
                        <Link
                          href={href({ category: c.id })}
                          className={`hover:underline ${cents ? "text-gray-900" : "text-gray-400"} ${category === c.id ? "font-semibold" : ""}`}
                        >
                          {c.name}
                        </Link>
                        <span className="flex items-center gap-3">
                          <span className={cents ? "text-gray-700" : "text-gray-400"}>
                            {fmtMoney(cents)}
                            {cents > 0 && <span className="ml-1 text-xs text-gray-500">{fmtMoney(Math.round(cents / weeks))}/wk</span>}
                          </span>
                          <CategoryBucketSelect categoryId={c.id} bucketId={c.bucketId} buckets={buckets} />
                        </span>
                      </li>
                    )
                  })}
                </ul>
              </details>
            ))}
          </div>
        </Card>

        <div className="space-y-6">
          <Card title="Estimates vs actual">
            {checks.length === 0 ? (
              <p className="text-sm text-gray-600">Link categories to a bucket to compare its estimate with the last 12 months of spending.</p>
            ) : (
              <ul className="space-y-4 text-sm">
                {checks.map((check) => (
                  <EstimateRow
                    key={check.bucketId}
                    check={check}
                    bucketName={bucketNames.get(check.bucketId) ?? "Bucket"}
                    kind={planned.find((p) => p.bucket.id === check.bucketId)?.bucket.kind}
                    categoryNames={check.categoryIds.map((id) => names.get(id) ?? id)}
                  />
                ))}
              </ul>
            )}
          </Card>

          <Card
            title={category ? (category === UNCATEGORISED ? "Uncategorised" : (names.get(category) ?? "Transactions")) : "Recent spending"}
            action={category ? <Link href={href({ category: null })} className="text-sm text-gray-600 hover:underline">Show all</Link> : undefined}
          >
            {transactions.length === 0 ? (
              <p className="text-sm text-gray-600">Nothing in this period.</p>
            ) : (
              <ul className="divide-y divide-gray-100 text-sm">
                {transactions.map((t) => (
                  <li key={t.id} className="flex justify-between gap-3 py-2">
                    <span className="min-w-0">
                      <span className="block truncate text-gray-900">{t.description}</span>
                      <span className="text-xs text-gray-500">
                        {shortDate(toISODate(t.date))} · {t.categoryId ? names.get(t.categoryId) : "Uncategorised"} ·{" "}
                        {accountNames.get(t.accountId) ?? "Up"}
                        {t.status === "HELD" && " · pending"}
                      </span>
                    </span>
                    <span className={`whitespace-nowrap ${t.amountCents > 0 ? "text-green-700" : "text-gray-900"}`}>
                      {fmtMoney(-t.amountCents, { exact: true })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  )
}

function EstimateRow({ check, bucketName, kind, categoryNames }: { check: EstimateCheck; bucketName: string; kind?: string; categoryNames: string[] }) {
  const style = { over: "text-red-700", under: "text-blue-700", close: "text-green-700" }
  const label = { over: "Spending more than budgeted", under: "Spending less than budgeted", close: "About right" }
  let advice: string | null = null
  if (check.status === "over" && check.confident) {
    advice =
      kind === "spending"
        ? `It would take about ${fmtMoney(check.actualWeeklyCents)}/wk to cover it. Raise the weekly amount, or rein the spending in.`
        : "Raise or add bills so the bucket saves for what you're really spending."
  } else if (check.status === "under" && check.confident && kind === "bills") {
    advice = "Fine if a yearly bill just hasn't come due in this window."
  }

  return (
    <li>
      <Link href={`/budget/buckets/${check.bucketId}`} className="font-medium text-gray-900 hover:underline">{bucketName}</Link>
      <div className="text-xs text-gray-500">{categoryNames.join(", ")}</div>
      <div className="mt-1 text-gray-700">
        {fmtMoney(check.annualisedCents)} a year{check.annualisedCents !== check.actualCents && " (projected)"}
        {check.estimateCents !== null && ` vs ${fmtMoney(check.estimateCents)} budgeted`}
      </div>
      {check.status && (
        <div className={style[check.status]}>
          {label[check.status]}
          {!check.confident && <span className="text-gray-500"> (under 3 months of history, so a rough guide)</span>}
        </div>
      )}
      {advice && <div className="text-xs text-gray-600">{advice}</div>}
    </li>
  )
}
