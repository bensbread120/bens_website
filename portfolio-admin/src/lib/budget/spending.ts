// Spending from Up transactions, and how it compares with what each bucket budgets for.
// Spending is net of refunds: positive = money spent. Amounts are integer cents.

import { addMonths, expenseWeeklyRate, type BucketInput } from "./plan"
import type { ISODate } from "../training/dates"

const WEEKS_PER_YEAR = 52

export type TransactionFlags = { amountCents: number; categorizable: boolean; isTransfer: boolean; categoryId: string | null }

/**
 * Purchases, and refunds of them, count as spending. Moves between your own accounts never do.
 * Up also marks incoming money like pay as categorisable but leaves it uncategorised, so money
 * in only counts (as a refund) when it has a category.
 */
export function isSpending(t: TransactionFlags): boolean {
  return t.categorizable && !t.isTransfer && (t.amountCents < 0 || t.categoryId !== null)
}

// Money leaving for somewhere Up can't categorise: BPAY, transfers to other banks (e.g. your Mojo)
export function isOtherPayment(t: TransactionFlags): boolean {
  return !t.categorizable && !t.isTransfer && t.amountCents < 0
}

// What a bucket expects to spend in a year; null for goals and buffers, which save rather than spend
export function annualEstimateCents(bucket: BucketInput): number | null {
  if (bucket.kind === "bills") {
    return Math.round(bucket.expenses.reduce((sum, e) => sum + expenseWeeklyRate(e), 0) * WEEKS_PER_YEAR)
  }
  if (bucket.kind === "spending") return bucket.weeklyCents === null ? null : bucket.weeklyCents * WEEKS_PER_YEAR
  return null
}

export type CategoryTotal = { categoryId: string | null; spentCents: number }

export type EstimateCheck = {
  bucketId: string
  categoryIds: string[]
  // Spent in the categories linked to the bucket over the window
  actualCents: number
  // Scaled to a year, when there's less than a year of history
  annualisedCents: number
  estimateCents: number | null
  // Under 90 days of history is too little to judge yearly bills by
  confident: boolean
  status: "over" | "under" | "close" | null
  // Weekly amount (whole account) that would have covered the actual spending
  actualWeeklyCents: number
}

/**
 * Compares each bucket's yearly estimate with what was actually spent in the Up categories
 * linked to it. Over by more than 10% is "over"; under by more than 20% is "under", since
 * yearly bills can simply not have come due yet.
 */
export function checkEstimates(
  buckets: { id: string; estimateCents: number | null }[],
  totals: CategoryTotal[],
  categoryBucket: Map<string, string>,
  coverageDays: number
): EstimateCheck[] {
  const days = Math.min(365, Math.max(1, coverageDays))
  return buckets.flatMap((bucket) => {
    const categoryIds = [...categoryBucket].filter(([, bucketId]) => bucketId === bucket.id).map(([categoryId]) => categoryId)
    if (categoryIds.length === 0) return []

    const actualCents = totals
      .filter((t) => t.categoryId !== null && categoryIds.includes(t.categoryId))
      .reduce((sum, t) => sum + t.spentCents, 0)
    const annualisedCents = Math.round((actualCents * 365) / days)
    const estimate = bucket.estimateCents

    let status: EstimateCheck["status"] = null
    if (estimate !== null) {
      if (annualisedCents > estimate * 1.1 + 1000) status = "over"
      else if (annualisedCents < estimate * 0.8 - 1000) status = "under"
      else status = "close"
    }

    return [
      {
        bucketId: bucket.id,
        categoryIds,
        actualCents,
        annualisedCents,
        estimateCents: estimate,
        confident: coverageDays >= 90,
        status,
        actualWeeklyCents: Math.ceil(Math.max(0, annualisedCents) / WEEKS_PER_YEAR / 100) * 100,
      },
    ]
  })
}

// "YYYY-MM" for the `count` months ending with today's, oldest first
export function monthKeys(today: ISODate, count: number): string[] {
  const first = `${today.slice(0, 7)}-01`
  return Array.from({ length: count }, (_, i) => addMonths(first, i - count + 1).slice(0, 7))
}

// Daily spending rolled up into the given months; missing months are zero
export function monthlyTotals(daily: { date: ISODate; spentCents: number }[], months: string[]): number[] {
  const totals = new Map(months.map((m) => [m, 0]))
  for (const day of daily) {
    const month = day.date.slice(0, 7)
    if (totals.has(month)) totals.set(month, totals.get(month)! + day.spentCents)
  }
  return months.map((m) => totals.get(m)!)
}
