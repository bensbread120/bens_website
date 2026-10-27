import Link from "next/link"
import BalanceForm from "@/components/budget/BalanceForm"
import StatusPill from "@/components/budget/StatusPill"
import { Card, StatTile } from "@/components/Card"
import { db } from "@/lib/db"
import { fmtMoney } from "@/lib/budget/money"
import { KIND_LABELS, findDips, summarisePlan, type BalanceEntry } from "@/lib/budget/plan"
import { estimateChecks, loadBudget, type PlannedBucket } from "@/lib/budget/service"
import type { EstimateCheck } from "@/lib/budget/spending"
import { requireAdminPage } from "@/lib/session"
import { addDays, daysBetween, toISODate } from "@/lib/training/dates"
import { shortDate } from "@/lib/training/format"

// Manual balances older than this are flagged
const STALE_DAYS = 14

export default async function BudgetPage() {
  await requireAdminPage()
  const { today, settings, planned } = await loadBudget()
  const pay = settings.weeklyPayCents
  const { committedCents, leftCents } = summarisePlan(pay, planned.map((p) => p.plan))
  const buffers = planned.filter((p) => p.bucket.kind === "buffer")
  const manual = planned.filter((p) => !p.bucket.upAccountId)
  const [dips, checks] = await Promise.all([bufferDips(buffers.map((p) => p.bucket.id), addDays(today, -365)), estimateChecks(planned, today)])
  // Linked Up categories show more spending than the bucket budgets for
  const overspent = new Map(checks.filter((c) => c.status === "over" && c.confident).map((c) => [c.bucketId, c]))

  if (planned.length === 0) {
    return (
      <Card title="Get started">
        <ol className="list-decimal space-y-2 pl-5 text-sm text-gray-700">
          <li>
            Set your weekly take-home pay, and sync Up if you&apos;ve set <code>UP_API_TOKEN</code>, on the{" "}
            <Link href="/budget/settings" className="underline">settings page</Link>.
          </li>
          <li>
            Add a <Link href="/budget/buckets" className="underline">bucket</Link> for each saver: bills for things like car and
            gifts, goals for the wedding and house deposit, a buffer for your Mojo, and weekly spending for groceries and fun money.
          </li>
          <li>Come back here for how much to transfer into each one every payday.</li>
        </ol>
      </Card>
    )
  }

  const attention = planned.filter(
    (p) =>
      ["behind", "incomplete", "no-balance"].includes(p.plan.status) ||
      p.plan.catchUpCents > 0 ||
      overspent.has(p.bucket.id) ||
      (!p.bucket.upAccountId && p.balance && daysBetween(p.balance.date, today) > STALE_DAYS)
  )
  const coverOptions = planned.filter((p) => p.bucket.kind !== "buffer").map((p) => ({ id: p.bucket.id, name: p.bucket.name }))

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label="Weekly pay"
          value={fmtMoney(pay)}
          detail={pay === 0 ? <Link href="/budget/settings" className="underline">Set your pay</Link> : "take-home"}
        />
        <StatTile label="Into buckets" value={fmtMoney(committedCents)} detail={pay ? `${percent(committedCents, pay)} of pay` : undefined} />
        <StatTile
          label="Left for everyday"
          value={fmtMoney(leftCents)}
          detail={leftCents < 0 ? <span className="text-red-600">Transfers are more than your pay</span> : "stays in your spending account"}
        />
        {buffers[0] ? (
          <StatTile
            label={buffers[0].bucket.name}
            value={buffers[0].balance ? fmtMoney(buffers[0].balance.balanceCents) : "?"}
            detail={buffers[0].input.targetCents ? `of ${fmtMoney(buffers[0].input.targetCents)} target` : undefined}
          />
        ) : (
          <StatTile label="Buffer" value="None" detail="Add a buffer bucket for your Mojo" />
        )}
      </div>

      <Card title="Payday transfers">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 text-left text-gray-500">
                <th className="py-2 pr-4 font-medium">Bucket</th>
                <th className="py-2 pr-4 font-medium">Balance</th>
                <th className="py-2 pr-4 font-medium">Status</th>
                <th className="py-2 pr-4 text-right font-medium">Transfer</th>
                <th className="py-2 text-right font-medium">Of pay</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {planned.map((p) => (
                <TransferRow key={p.bucket.id} planned={p} pay={pay} />
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-gray-200 font-medium text-gray-900">
                <td className="py-2 pr-4" colSpan={3}>Total into buckets</td>
                <td className="py-2 pr-4 text-right">{fmtMoney(committedCents)}</td>
                <td className="py-2 text-right">{pay ? percent(committedCents, pay) : ""}</td>
              </tr>
              <tr className={leftCents < 0 ? "text-red-600" : "text-gray-600"}>
                <td className="py-1 pr-4" colSpan={3}>Left in your everyday account</td>
                <td className="py-1 pr-4 text-right">{fmtMoney(leftCents)}</td>
                <td className="py-1 text-right">{pay ? percent(leftCents, pay) : ""}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="mt-4 text-xs text-gray-500">
          Set these as automatic payday transfers in Up. Amounts are rounded up to whole dollars, and for shared accounts they&apos;re
          your part only. Bills buckets that are behind include a catch-up, which drops back to the steady amount once they&apos;re caught up.
        </p>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        {attention.length > 0 && (
          <Card title="Needs attention">
            <ul className="space-y-3 text-sm">
              {attention.map((p) => (
                <li key={p.bucket.id}>
                  <Link href={`/budget/buckets/${p.bucket.id}`} className="font-medium text-gray-900 hover:underline">
                    {p.bucket.name}
                  </Link>
                  <span className="ml-2 text-gray-600">{attentionReason(p, today, overspent.get(p.bucket.id))}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}

        {manual.length > 0 && (
          <Card title="Update balances">
            <p className="mb-3 text-sm text-gray-600">For accounts outside Up. Update them weekly, or whenever you take money out.</p>
            <ul className="space-y-4">
              {manual.map((p) => (
                <li key={p.bucket.id}>
                  <div className="mb-1 flex justify-between text-sm">
                    <span className="font-medium text-gray-900">{p.bucket.name}</span>
                    <span className="text-gray-500">
                      {p.balance ? `${fmtMoney(p.balance.balanceCents, { exact: true })} on ${shortDate(p.balance.date)}` : "No balance yet"}
                    </span>
                  </div>
                  <BalanceForm bucketId={p.bucket.id} today={today} askWhy={p.bucket.kind === "buffer"} coverOptions={coverOptions} />
                </li>
              ))}
            </ul>
          </Card>
        )}

        {buffers.length > 0 && <DipsCard dips={dips} names={new Map(planned.map((p) => [p.bucket.id, p.bucket.name]))} />}
      </div>
    </div>
  )
}

function TransferRow({ planned: { bucket, plan, balance }, pay }: { planned: PlannedBucket; pay: number }) {
  const details = [
    KIND_LABELS[bucket.kind as keyof typeof KIND_LABELS],
    bucket.sharePercent < 100 ? `shared, your ${bucket.sharePercent}% of ${fmtMoney(Math.ceil(plan.accountWeeklyCents))}` : null,
    plan.nextBill ? `next: ${plan.nextBill.name} ${fmtMoney(plan.nextBill.amountCents)} on ${shortDate(plan.nextBill.due)}` : null,
    plan.reachedOn && bucket.kind === "goal" ? `reached ${shortDate(plan.reachedOn)} ${plan.reachedOn.slice(0, 4)}` : null,
    plan.note,
  ].filter(Boolean)

  return (
    <tr className="align-top">
      <td className="py-3 pr-4">
        <Link href={`/budget/buckets/${bucket.id}`} className="font-medium text-gray-900 hover:underline">{bucket.name}</Link>
        <div className="text-xs text-gray-500">{details.join(" · ")}</div>
      </td>
      <td className="py-3 pr-4 whitespace-nowrap">
        {balance ? (
          <>
            <div className="text-gray-900">{fmtMoney(balance.balanceCents)}</div>
            <div className="text-xs text-gray-500">
              {balance.source === "up" ? "Up" : "manual"}, {shortDate(balance.date)}
            </div>
          </>
        ) : (
          <span className="text-gray-400">—</span>
        )}
        {plan.requiredCents !== null && (
          <div className="text-xs text-gray-500">should be {fmtMoney(plan.requiredCents)}</div>
        )}
      </td>
      <td className="py-3 pr-4"><StatusPill status={plan.status} /></td>
      <td className="py-3 pr-4 text-right whitespace-nowrap">
        <div className="font-medium text-gray-900">{fmtMoney(plan.weeklyCents)}</div>
        {plan.catchUpCents > 0 && plan.catchUpUntil && (
          <div className="text-xs text-amber-700">incl. {fmtMoney(plan.catchUpCents)} catch-up to {shortDate(plan.catchUpUntil)}</div>
        )}
      </td>
      <td className="py-3 text-right text-gray-600">{pay ? percent(plan.weeklyCents, pay) : ""}</td>
    </tr>
  )
}

function attentionReason({ bucket, plan, balance }: PlannedBucket, today: string, overspent?: EstimateCheck): string {
  if (plan.status === "incomplete") return plan.note ?? "Needs setting up"
  if (plan.status === "no-balance") return "No balance recorded yet"
  if (plan.catchUpCents > 0 && plan.catchUpUntil) {
    return `${fmtMoney(plan.shortfallCents)} short of where it should be. Transfer an extra ${fmtMoney(plan.catchUpCents)} a week until ${shortDate(plan.catchUpUntil)}, or top it up once.`
  }
  if (plan.status === "behind") return plan.note ?? `${fmtMoney(plan.shortfallCents)} short`
  if (overspent?.estimateCents) {
    return `Spending in its Up categories is running at ${fmtMoney(overspent.annualisedCents)} a year, against ${fmtMoney(overspent.estimateCents)} budgeted.`
  }
  if (!bucket.upAccountId && balance) return `Balance last updated ${daysBetween(balance.date, today)} days ago`
  return ""
}

type Dip = ReturnType<typeof findDips>[number] & { bucketId: string }

async function bufferDips(bucketIds: string[], since: string): Promise<Dip[]> {
  if (bucketIds.length === 0) return []
  const rows = await db.budgetBalance.findMany({
    where: { bucketId: { in: bucketIds } },
    orderBy: [{ date: "asc" }, { createdAt: "asc" }],
  })
  return bucketIds
    .flatMap((bucketId) => {
      const entries: BalanceEntry[] = rows
        .filter((r) => r.bucketId === bucketId)
        .map((r) => ({ id: r.id, date: toISODate(r.date), balanceCents: r.balanceCents, note: r.note, coverBucketId: r.coverBucketId }))
      return findDips(entries).map((dip) => ({ ...dip, bucketId }))
    })
    .filter((dip) => dip.entry.date >= since)
    .sort((a, b) => (a.entry.date < b.entry.date ? 1 : -1))
}

function DipsCard({ dips, names }: { dips: Dip[]; names: Map<string, string> }) {
  const covered = new Map<string, { count: number; cents: number }>()
  for (const dip of dips) {
    if (!dip.entry.coverBucketId) continue
    const total = covered.get(dip.entry.coverBucketId) ?? { count: 0, cents: 0 }
    covered.set(dip.entry.coverBucketId, { count: total.count + 1, cents: total.cents + dip.amountCents })
  }
  const total = dips.reduce((sum, dip) => sum + dip.amountCents, 0)

  return (
    <Card title="Buffer withdrawals (last 12 months)">
      {dips.length === 0 ? (
        <p className="text-sm text-gray-600">None recorded. When the balance drops, note what it was for and which bucket should have paid.</p>
      ) : (
        <>
          <p className="mb-3 text-sm text-gray-700">
            {dips.length} withdrawal{dips.length === 1 ? "" : "s"}, {fmtMoney(total)} in total.
          </p>
          {covered.size > 0 && (
            <div className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
              Should have come from other buckets:{" "}
              {[...covered].map(([id, c]) => `${names.get(id) ?? "an archived bucket"} (${c.count}, ${fmtMoney(c.cents)})`).join(", ")}.
              If one keeps appearing, raise its weekly amount or add the bill to it.
            </div>
          )}
          <ul className="divide-y divide-gray-100 text-sm">
            {dips.slice(0, 12).map((dip) => (
              <li key={dip.entry.id} className="flex justify-between gap-4 py-2">
                <span>
                  <span className="text-gray-900">{dip.entry.note ?? "No reason given"}</span>
                  {dip.entry.coverBucketId && (
                    <span className="ml-2 text-xs text-gray-500">→ {names.get(dip.entry.coverBucketId) ?? "archived bucket"}</span>
                  )}
                </span>
                <span className="whitespace-nowrap text-gray-600">
                  {fmtMoney(dip.amountCents)} · {shortDate(dip.entry.date)}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  )
}

function percent(part: number, whole: number): string {
  return `${Math.round((part / whole) * 100)}%`
}
