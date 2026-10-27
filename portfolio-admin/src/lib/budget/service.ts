// Server-side glue between the database, Up, and the pure budget modules.

import type { BudgetBucket, BudgetExpense, Prisma } from "@prisma/client"
import { db } from "@/lib/db"
import { addDays, daysBetween, fromISODate, toISODate, todayInZone, type ISODate } from "@/lib/training/dates"
import { getAthleteTimezone } from "@/lib/training/profile"
import { getUpAccounts, getUpCategories, getUpTransactions } from "@/lib/up"
import { planBucket, type BucketInput, type BucketKind, type BucketPlan } from "./plan"
import { annualEstimateCents, checkEstimates, type CategoryTotal } from "./spending"

export async function budgetToday(): Promise<ISODate> {
  return todayInZone(await getAthleteTimezone())
}

export async function getBudgetSettings() {
  return (await db.budgetSettings.findUnique({ where: { id: 1 } })) ?? { id: 1, weeklyPayCents: 0, updatedAt: new Date(0) }
}

export type LatestBalance = { balanceCents: number; date: ISODate; source: string }

// Latest balance for each bucket
export async function latestBalances(bucketIds: string[]): Promise<Map<string, LatestBalance>> {
  const rows = await db.budgetBalance.findMany({
    where: { bucketId: { in: bucketIds } },
    distinct: ["bucketId"],
    orderBy: [{ bucketId: "asc" }, { date: "desc" }, { createdAt: "desc" }],
  })
  return new Map(rows.map((row) => [row.bucketId, { balanceCents: row.balanceCents, date: toISODate(row.date), source: row.source }]))
}

export function toBucketInput(bucket: BudgetBucket & { expenses: BudgetExpense[] }, balance: LatestBalance | undefined): BucketInput {
  return {
    id: bucket.id,
    name: bucket.name,
    kind: bucket.kind as BucketKind,
    weeklyCents: bucket.weeklyCents,
    targetCents: bucket.targetCents,
    targetDate: bucket.targetDate ? toISODate(bucket.targetDate) : null,
    sharePercent: bucket.sharePercent,
    balanceCents: balance?.balanceCents ?? null,
    expenses: bucket.expenses.map((e) => ({
      name: e.name,
      amountCents: e.amountCents,
      intervalMonths: e.intervalMonths,
      nextDue: toISODate(e.nextDue),
    })),
  }
}

export type PlannedBucket = {
  bucket: BudgetBucket & { expenses: BudgetExpense[]; upAccount: { name: string; ownership: string } | null }
  input: BucketInput
  plan: BucketPlan
  balance: LatestBalance | undefined
}

// Everything the plan page needs: active buckets with their latest balance and this week's plan
export async function loadBudget() {
  const [today, settings, buckets] = await Promise.all([
    budgetToday(),
    getBudgetSettings(),
    db.budgetBucket.findMany({
      where: { active: true },
      include: { expenses: { orderBy: { nextDue: "asc" } }, upAccount: { select: { name: true, ownership: true } } },
      orderBy: { createdAt: "asc" },
    }),
  ])
  const balances = await latestBalances(buckets.map((b) => b.id))
  const planned: PlannedBucket[] = buckets.map((bucket) => {
    const balance = balances.get(bucket.id)
    const input = toBucketInput(bucket, balance)
    return { bucket, input, plan: planBucket(input, today), balance }
  })
  return { today, settings, planned }
}

// Up accounts for the bucket form's link picker, with which bucket (if any) already uses each
export async function upAccountOptions() {
  const accounts = await db.upAccount.findMany({
    include: { bucket: { select: { name: true } } },
    orderBy: [{ accountType: "asc" }, { name: "asc" }],
  })
  return accounts.map((a) => ({
    id: a.id,
    name: a.name,
    joint: a.ownership === "JOINT",
    balanceCents: a.balanceCents,
    linkedTo: a.bucket?.name ?? null,
  }))
}

/**
 * Pulls every Up account's balance, then records today's balance for each linked bucket.
 * One "up" entry per bucket per day, updated in place, so the daily cron and "Sync now" don't pile up rows.
 */
export async function syncUpBalances() {
  const today = await budgetToday()
  const accounts = await getUpAccounts()
  const syncedAt = new Date()

  for (const account of accounts) {
    const data = {
      name: account.attributes.displayName,
      accountType: account.attributes.accountType,
      ownership: account.attributes.ownershipType,
      balanceCents: account.attributes.balance.valueInBaseUnits,
      syncedAt,
    }
    await db.upAccount.upsert({ where: { id: account.id }, create: { id: account.id, ...data }, update: data })
  }

  const linked = await db.budgetBucket.findMany({
    where: { upAccountId: { in: accounts.map((a) => a.id) } },
    include: { upAccount: true },
  })
  for (const bucket of linked) {
    await recordUpBalance(bucket.id, today, bucket.upAccount!.balanceCents)
  }
  return { accounts: accounts.length, buckets: linked.length }
}

export async function recordUpBalance(bucketId: string, date: ISODate, balanceCents: number) {
  const existing = await db.budgetBalance.findFirst({ where: { bucketId, date: fromISODate(date), source: "up" } })
  if (existing) {
    await db.budgetBalance.update({ where: { id: existing.id }, data: { balanceCents } })
  } else {
    await db.budgetBalance.create({ data: { bucketId, date: fromISODate(date), balanceCents, source: "up" } })
  }
}

// ---- Transactions ----

// isSpending() from spending.ts, as a query filter
export const SPENDING_WHERE = {
  categorizable: true,
  isTransfer: false,
  OR: [{ amountCents: { lt: 0 } }, { categoryId: { not: null } }],
} satisfies Prisma.UpTransactionWhereInput

/**
 * Replaces stored transactions created since `since` with Up's current view of them, so newly
 * settled purchases, re-categorised ones and deletions are all picked up in one swap.
 */
export async function syncUpTransactions(since: Date) {
  const [timezone, categories, transactions] = await Promise.all([
    getAthleteTimezone(),
    getUpCategories(),
    getUpTransactions(since),
  ])

  // Categories keep their bucket links; only Up's names and hierarchy are refreshed
  await db.$transaction(
    categories.map((c) => {
      const data = { name: c.attributes.name, parentId: c.relationships.parent.data?.id ?? null }
      return db.upCategory.upsert({ where: { id: c.id }, create: { id: c.id, ...data }, update: data })
    })
  )

  const rows = transactions.map((t) => {
    const createdAt = new Date(t.attributes.createdAt)
    return {
      id: t.id,
      accountId: t.relationships.account.data.id,
      date: fromISODate(todayInZone(timezone, createdAt)),
      description: t.attributes.description,
      amountCents: t.attributes.amount.valueInBaseUnits,
      categoryId: t.relationships.category.data?.id ?? null,
      parentCategoryId: t.relationships.parentCategory.data?.id ?? null,
      categorizable: t.attributes.isCategorizable,
      isTransfer: t.relationships.transferAccount.data !== null,
      status: t.attributes.status,
      createdAt,
    }
  })
  const chunks: (typeof rows)[] = []
  for (let i = 0; i < rows.length; i += 1000) chunks.push(rows.slice(i, i + 1000))
  await db.$transaction([
    db.upTransaction.deleteMany({ where: { createdAt: { gte: since } } }),
    ...chunks.map((data) => db.upTransaction.createMany({ data })),
  ])
  return { transactions: rows.length }
}

// Daily top-up: re-reads the last fortnight (held purchases settle, categories get changed),
// or the last year on the first run
export async function syncRecentUpTransactions() {
  const latest = await db.upTransaction.aggregate({ _max: { createdAt: true } })
  const since = latest._max.createdAt
    ? new Date(latest._max.createdAt.getTime() - 14 * 86_400_000)
    : new Date(Date.now() - 365 * 86_400_000)
  return syncUpTransactions(since)
}

// Spending (net of refunds) per category between two local dates, inclusive
export async function spendingByCategory(from: ISODate, to: ISODate): Promise<CategoryTotal[]> {
  const rows = await db.upTransaction.groupBy({
    by: ["categoryId"],
    where: { ...SPENDING_WHERE, date: { gte: fromISODate(from), lte: fromISODate(to) } },
    _sum: { amountCents: true },
  })
  return rows.map((r) => ({ categoryId: r.categoryId, spentCents: -(r._sum.amountCents ?? 0) }))
}

// Days of transaction history behind a window ending today: less than asked for if the import is recent
export async function coverageDays(from: ISODate, today: ISODate): Promise<number> {
  const earliest = await db.upTransaction.aggregate({ _min: { date: true } })
  if (!earliest._min.date) return 0
  const start = toISODate(earliest._min.date) > from ? toISODate(earliest._min.date) : from
  return daysBetween(start, today) + 1
}

// Each bucket with linked Up categories: last year's spending against its yearly estimate
export async function estimateChecks(planned: PlannedBucket[], today: ISODate) {
  const from = addDays(today, -364)
  const [links, totals, days] = await Promise.all([
    db.upCategory.findMany({ where: { bucketId: { not: null } }, select: { id: true, bucketId: true } }),
    spendingByCategory(from, today),
    coverageDays(from, today),
  ])
  if (links.length === 0 || days === 0) return []
  return checkEstimates(
    planned.map((p) => ({ id: p.bucket.id, estimateCents: annualEstimateCents(p.input) })),
    totals,
    new Map(links.map((l) => [l.id, l.bucketId!])),
    days
  )
}
