import Link from "next/link"
import { notFound } from "next/navigation"
import { deleteBalance, deleteExpense, saveExpense, setBucketActive } from "@/actions/budget"
import ActionButton from "@/components/ActionButton"
import ActionForm from "@/components/ActionForm"
import BalanceForm from "@/components/budget/BalanceForm"
import BucketForm from "@/components/budget/BucketForm"
import { Card, StatTile } from "@/components/Card"
import LineChart from "@/components/charts/LineChart"
import { CHART } from "@/components/charts/scale"
import { db } from "@/lib/db"
import { INTERVALS, STATUS_LABELS, intervalLabel } from "@/lib/budget/format"
import { centsToInput, fmtMoney } from "@/lib/budget/money"
import { KIND_LABELS, balanceHistory, expenseCycle, expenseWeeklyRate, planBucket, type BucketKind } from "@/lib/budget/plan"
import { annualEstimateCents } from "@/lib/budget/spending"
import { budgetToday, estimateChecks, latestBalances, toBucketInput, upAccountOptions } from "@/lib/budget/service"
import { requireAdminPage } from "@/lib/session"
import { addDays, toISODate } from "@/lib/training/dates"
import { shortDate } from "@/lib/training/format"

type Props = {
  params: Promise<{ id: string }>
}

const input = "w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm"

export default async function BucketPage({ params }: Props) {
  await requireAdminPage()
  const { id } = await params
  const bucket = await db.budgetBucket.findUnique({
    where: { id },
    include: { expenses: { orderBy: { nextDue: "asc" } }, upAccount: true },
  })
  if (!bucket) notFound()

  const [today, balances, entries, upAccounts, otherBuckets] = await Promise.all([
    budgetToday(),
    latestBalances([bucket.id]),
    db.budgetBalance.findMany({
      where: { bucketId: bucket.id },
      include: { coverBucket: { select: { name: true } } },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
    }),
    upAccountOptions(),
    db.budgetBucket.findMany({ where: { active: true, NOT: { id: bucket.id } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ])
  const balance = balances.get(bucket.id)
  const bucketInput = toBucketInput(bucket, balance)
  const plan = planBucket(bucketInput, today)
  const kind = bucket.kind as BucketKind
  const [check] = await estimateChecks([{ bucket, input: bucketInput, plan, balance }], today)
  const linked = await db.upCategory.findMany({ where: { bucketId: bucket.id }, select: { name: true } })

  const history = balanceHistory(
    bucketInput,
    entries.map((e) => ({ id: e.id, date: toISODate(e.date), balanceCents: e.balanceCents, note: e.note, coverBucketId: e.coverBucketId })),
    addDays(today, -180),
    today
  )
  const showExpected = history.some((p) => p.expectedCents !== null)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold text-white">{bucket.name}</h1>
        <span className="rounded-full bg-black/30 px-3 py-1 text-sm text-gray-100">{KIND_LABELS[kind]}</span>
        {!bucket.active && <span className="rounded-full bg-black/30 px-3 py-1 text-sm text-gray-100">Archived</span>}
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatTile
          label="Balance"
          value={balance ? fmtMoney(balance.balanceCents, { exact: true }) : "—"}
          detail={balance ? `${balance.source === "up" ? "From Up" : "Entered"} ${shortDate(balance.date)}` : "Not recorded yet"}
        />
        <StatTile label="Your weekly transfer" value={fmtMoney(plan.weeklyCents)} detail={transferDetail(plan, bucket.sharePercent)} />
        <StatTile label="Status" value={STATUS_LABELS[plan.status]} detail={statusDetail(plan, kind)} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_24rem]">
        <div className="space-y-6">
          {kind === "bills" && (
            <Card title="Bills">
              {bucket.expenses.length === 0 ? (
                <p className="mb-4 text-sm text-gray-600">
                  Add each bill this bucket pays for. Think about what you&apos;ve had to take from your buffer for: rego, insurance,
                  servicing and tyres; birthdays and Christmas; vet and dental; race entries and travel.
                </p>
              ) : (
                <ul className="mb-4 divide-y divide-gray-100">
                  {bucket.expenses.map((expense) => {
                    const values = { name: expense.name, amountCents: expense.amountCents, intervalMonths: expense.intervalMonths, nextDue: toISODate(expense.nextDue) }
                    const { due } = expenseCycle(values, today)
                    return (
                      <li key={expense.id} className="py-2">
                        <details>
                          <summary className="flex cursor-pointer flex-wrap justify-between gap-2 text-sm">
                            <span>
                              <span className="font-medium text-gray-900">{expense.name}</span>
                              <span className="ml-2 text-gray-500">
                                {fmtMoney(expense.amountCents)} {intervalLabel(expense.intervalMonths).toLowerCase()}
                              </span>
                            </span>
                            <span className="text-gray-500">
                              next {shortDate(due)} {due.slice(0, 4)} · {fmtMoney(Math.ceil(expenseWeeklyRate(values)), { exact: true })}/wk
                            </span>
                          </summary>
                          <div className="mt-3 space-y-2 rounded-lg bg-gray-50 p-3">
                            <ExpenseForm bucketId={bucket.id} expense={{ id: expense.id, ...values }} />
                            <ActionButton action={deleteExpense} args={[expense.id]} className="text-red-600 hover:text-red-800">
                              Remove
                            </ActionButton>
                          </div>
                        </details>
                      </li>
                    )
                  })}
                </ul>
              )}
              <h3 className="mb-2 text-sm font-medium text-gray-900">Add a bill</h3>
              <ExpenseForm bucketId={bucket.id} today={today} />
            </Card>
          )}

          {(linked.length > 0 || kind === "bills" || kind === "spending") && (
            <Card title="Actual spending">
              {linked.length === 0 ? (
                <p className="text-sm text-gray-600">
                  Link Up categories to this bucket on the <Link href="/budget/spending" className="underline">spending page</Link> to check
                  its estimate against what you really spend.
                </p>
              ) : (
                <div className="space-y-1 text-sm text-gray-700">
                  <p className="text-xs text-gray-500">{linked.map((c) => c.name).join(", ")}</p>
                  {check ? (
                    <p>
                      {fmtMoney(check.annualisedCents)} over the last year{check.annualisedCents !== check.actualCents && " (projected from a shorter history)"}
                      {annualEstimateCents(bucketInput) !== null && `, against ${fmtMoney(annualEstimateCents(bucketInput)!)} budgeted`}.
                      {check.status === "over" && <span className="text-red-700"> Spending more than budgeted.</span>}
                    </p>
                  ) : (
                    <p>No transactions imported yet.</p>
                  )}
                </div>
              )}
            </Card>
          )}

          <Card title="Balance history">
            {history.length > 1 ? (
              <LineChart
                title={`${bucket.name} balance`}
                labels={history.map((p) => shortDate(p.date))}
                unit="dollars"
                series={[
                  { name: "Balance", color: CHART.series[0], values: history.map((p) => p.balanceCents / 100) },
                  ...(showExpected
                    ? [{ name: kind === "buffer" ? "Target" : "Should hold", color: CHART.series[1], values: history.map((p) => (p.expectedCents ?? 0) / 100) }]
                    : []),
                ]}
              />
            ) : (
              <p className="text-sm text-gray-600">Record a couple of balances to see a chart.</p>
            )}

            {entries.length > 0 && (
              <ul className="mt-4 divide-y divide-gray-100 text-sm">
                {[...entries].reverse().slice(0, 20).map((entry) => (
                  <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      <span className="text-gray-900">{fmtMoney(entry.balanceCents, { exact: true })}</span>
                      <span className="ml-2 text-gray-500">
                        {shortDate(toISODate(entry.date))} · {entry.source === "up" ? "Up" : "manual"}
                      </span>
                      {entry.note && <span className="ml-2 text-gray-700">{entry.note}</span>}
                      {entry.coverBucket && <span className="ml-2 text-xs text-gray-500">→ {entry.coverBucket.name}</span>}
                    </span>
                    {entry.source === "manual" && (
                      <ActionButton action={deleteBalance} args={[entry.id]} className="text-red-600 hover:text-red-800">
                        Remove
                      </ActionButton>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Record a balance">
            {bucket.upAccount && (
              <p className="mb-3 text-sm text-gray-600">Synced daily from Up ({bucket.upAccount.name}). Only needed to correct a balance.</p>
            )}
            <BalanceForm bucketId={bucket.id} today={today} withDate askWhy={kind === "buffer"} coverOptions={otherBuckets} />
          </Card>

          <Card title="Edit">
            <BucketForm
              upAccounts={upAccounts}
              bucket={{
                id: bucket.id,
                name: bucket.name,
                kind,
                weeklyCents: bucket.weeklyCents,
                targetCents: bucket.targetCents,
                targetDate: bucket.targetDate ? toISODate(bucket.targetDate) : null,
                sharePercent: bucket.sharePercent,
                upAccountId: bucket.upAccountId,
                notes: bucket.notes,
              }}
            />
          </Card>

          <div>
            <ActionButton action={setBucketActive} args={[bucket.id, !bucket.active]}>
              {bucket.active ? "Archive bucket" : "Restore bucket"}
            </ActionButton>
            {bucket.active && <p className="mt-1 text-xs text-gray-500">Archiving drops it from the plan and unlinks its Up account; history is kept.</p>}
          </div>
        </div>
      </div>
    </div>
  )
}

function transferDetail(plan: ReturnType<typeof planBucket>, sharePercent: number): string {
  const parts = []
  if (sharePercent < 100) parts.push(`your ${sharePercent}% of ${fmtMoney(Math.ceil(plan.accountWeeklyCents))}`)
  if (plan.catchUpCents > 0 && plan.catchUpUntil) parts.push(`incl. ${fmtMoney(plan.catchUpCents)} catch-up to ${shortDate(plan.catchUpUntil)}`)
  else if (plan.steadyWeeklyCents !== null) parts.push("steady rate")
  return parts.join(" · ")
}

function statusDetail(plan: ReturnType<typeof planBucket>, kind: BucketKind): string {
  if (plan.note) return plan.note
  if (kind === "bills" && plan.requiredCents !== null) {
    const diff = -plan.shortfallCents
    return `Should hold ${fmtMoney(plan.requiredCents)} today${diff ? `; ${fmtMoney(Math.abs(diff))} ${diff > 0 ? "ahead" : "short"}` : ""}`
  }
  if (kind === "goal" && plan.reachedOn) return `Target reached ${shortDate(plan.reachedOn)} ${plan.reachedOn.slice(0, 4)}`
  return ""
}

type ExpenseValues = { id: string; name: string; amountCents: number; intervalMonths: number; nextDue: string }

function ExpenseForm({ bucketId, expense, today }: { bucketId: string; expense?: ExpenseValues; today?: string }) {
  return (
    <ActionForm
      action={saveExpense}
      submitLabel={expense ? "Save" : "Add"}
      pendingLabel="Saving…"
      variant={expense ? "secondary" : "primary"}
      className="grid items-end gap-2 sm:grid-cols-[1fr_7rem_9rem_9rem_auto]"
    >
      <input type="hidden" name="bucketId" value={bucketId} />
      {expense && <input type="hidden" name="id" value={expense.id} />}
      <label className="text-sm">
        <span className="text-gray-700">Bill</span>
        <input name="name" required defaultValue={expense?.name} placeholder="Rego" className={input} />
      </label>
      <label className="text-sm">
        <span className="text-gray-700">Amount</span>
        <input name="amount" inputMode="decimal" required defaultValue={centsToInput(expense?.amountCents)} placeholder="$" className={input} />
      </label>
      <label className="text-sm">
        <span className="text-gray-700">How often</span>
        <select name="intervalMonths" defaultValue={expense?.intervalMonths ?? 12} className={input}>
          {INTERVALS.map((i) => (
            <option key={i.months} value={i.months}>{i.label}</option>
          ))}
        </select>
      </label>
      <label className="text-sm">
        <span className="text-gray-700">Next due</span>
        <input name="nextDue" type="date" required min={expense ? undefined : today} defaultValue={expense?.nextDue} className={input} />
      </label>
    </ActionForm>
  )
}
