// Splits weekly pay across savings buckets (one per Up saver or 2Up account) and checks each
// bucket is on schedule. Money is integer cents; dates are "YYYY-MM-DD" in the household timezone.
// Weekly amounts are for the whole account; a shared account's sharePercent is your part of it.

import { addDays, daysBetween, fromISODate, toISODate, type ISODate } from "../training/dates"

export const BUCKET_KINDS = ["spending", "bills", "goal", "buffer"] as const
export type BucketKind = (typeof BUCKET_KINDS)[number]

export const KIND_LABELS: Record<BucketKind, string> = {
  spending: "Weekly spending",
  bills: "Bills",
  goal: "Goal",
  buffer: "Buffer",
}

export const KIND_HELP: Record<BucketKind, string> = {
  spending: "A set amount each week that gets spent, like groceries or fun money.",
  bills: "Saves for bills that arrive monthly, yearly or less often, like rego, insurance, gifts or the vet.",
  goal: "Saves towards a target, like a wedding or house deposit, by a date or at a set weekly rate.",
  buffer: "Holds a balance for emergencies (your Mojo). Topped up while it's below target, left alone once full.",
}

const WEEKS_PER_YEAR = 52

export type Expense = {
  name: string
  amountCents: number
  // 1 = monthly, 3 = quarterly, 12 = yearly, 24 = every two years
  intervalMonths: number
  nextDue: ISODate
}

export type BucketInput = {
  id: string
  name: string
  kind: BucketKind
  // spending: the weekly budget; buffer: refill rate while below target; goal without a date: contribution
  weeklyCents: number | null
  // goal and buffer
  targetCents: number | null
  targetDate: ISODate | null
  // Your share of a shared account's contributions; 100 = yours alone
  sharePercent: number
  // Latest known balance; null = never recorded
  balanceCents: number | null
  expenses: Expense[]
}

export type BucketStatus = "on-track" | "behind" | "ahead" | "funded" | "refilling" | "no-balance" | "incomplete"

export type BucketPlan = {
  id: string
  // Whole account's weekly need, before splitting a shared account
  accountWeeklyCents: number
  // Your weekly transfer, rounded up to whole dollars
  weeklyCents: number
  // Bills: yearly cost / 52, what the transfer settles back to once caught up
  steadyWeeklyCents: number | null
  // Bills: what the bucket should hold today if it had been saving steadily
  requiredCents: number | null
  // Positive when the balance is short of where it should be
  shortfallCents: number
  status: BucketStatus
  // Bills: how much of your transfer is catch-up above the steady rate
  catchUpCents: number
  // Bills: the soonest underfunded bill; the catch-up shrinks once it's paid
  catchUpUntil: ISODate | null
  // Goal: when the target is reached at this rate
  reachedOn: ISODate | null
  nextBill: { name: string; due: ISODate; amountCents: number } | null
  note: string | null
}

// Calendar months, clamping to month end: 31 Jan + 1 month = 28/29 Feb
export function addMonths(iso: ISODate, months: number): ISODate {
  const date = fromISODate(iso)
  const year = date.getUTCFullYear()
  const month = date.getUTCMonth() + months
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  return toISODate(new Date(Date.UTC(year, month, Math.min(date.getUTCDate(), lastDay))))
}

/**
 * The bill's current saving window: from the previous due date to the next one on or after
 * `today`. Past due dates roll forward by the interval, so nextDue never needs updating.
 * Each step is measured from nextDue, so month-end dates don't drift (31st → 28th → 28th).
 */
export function expenseCycle(expense: Expense, today: ISODate): { start: ISODate; due: ISODate } {
  let cycles = 0
  let due = expense.nextDue
  while (due < today && cycles < 1200) {
    cycles++
    due = addMonths(expense.nextDue, cycles * expense.intervalMonths)
  }
  return { start: addMonths(expense.nextDue, (cycles - 1) * expense.intervalMonths), due }
}

// Unrounded cents per week to cover the bill every time it comes around
export function expenseWeeklyRate(expense: Expense): number {
  return (expense.amountCents * 12) / expense.intervalMonths / WEEKS_PER_YEAR
}

// What a bucket saving steadily since the last due date would hold for this bill today
export function expenseRequired(expense: Expense, today: ISODate): number {
  const { start, due } = expenseCycle(expense, today)
  const length = daysBetween(start, due)
  const fraction = length > 0 ? Math.min(1, Math.max(0, daysBetween(start, today) / length)) : 1
  return expense.amountCents * fraction
}

function weeksUntil(today: ISODate, date: ISODate): number {
  return Math.max(1, daysBetween(today, date) / 7)
}

// Transfers are set by hand in Up, so round up to whole dollars rather than ask for $17.31
function yourShare(accountWeekly: number, sharePercent: number): number {
  const dollars = (accountWeekly * sharePercent) / 100 / 100
  // The epsilon stops float error turning an exact $10 into $11
  return dollars <= 0 ? 0 : Math.ceil(dollars - 1e-9) * 100
}

// Within a few dollars counts as on schedule
function slack(amount: number): number {
  return Math.max(1000, amount * 0.02)
}

export function planBucket(bucket: BucketInput, today: ISODate): BucketPlan {
  const partial = planAccount(bucket, today)
  const accountWeeklyCents = Math.max(0, partial.accountWeeklyCents)
  const weeklyCents = yourShare(accountWeeklyCents, bucket.sharePercent)
  const steady = partial.steadyWeeklyCents
  return {
    id: bucket.id,
    steadyWeeklyCents: null,
    requiredCents: null,
    shortfallCents: 0,
    catchUpUntil: null,
    reachedOn: null,
    nextBill: null,
    note: null,
    ...partial,
    accountWeeklyCents,
    weeklyCents,
    catchUpCents: partial.catchUpUntil && steady ? Math.max(0, weeklyCents - yourShare(steady, bucket.sharePercent)) : 0,
  }
}

type AccountPlan = Partial<BucketPlan> & Pick<BucketPlan, "accountWeeklyCents" | "status">

function planAccount(bucket: BucketInput, today: ISODate): AccountPlan {
  switch (bucket.kind) {
    case "spending":
      return planSpending(bucket)
    case "bills":
      return planBills(bucket, today)
    case "goal":
      return planGoal(bucket, today)
    case "buffer":
      return planBuffer(bucket)
  }
}

function planSpending(bucket: BucketInput): AccountPlan {
  if (!bucket.weeklyCents) return { accountWeeklyCents: 0, status: "incomplete", note: "Set a weekly amount" }
  return {
    accountWeeklyCents: bucket.weeklyCents,
    status: "on-track",
    note: bucket.balanceCents !== null && bucket.balanceCents < 0 ? "Overdrawn" : null,
  }
}

/**
 * Bills are funded soonest-due first from the current balance. Whatever each bill is still
 * missing is spread over the weeks until it's due. When that totals more than the steady
 * rate (yearly cost / 52) the difference is a catch-up, which stops once those bills are paid.
 * A bucket that's ahead keeps the steady rate, so transfers don't need changing every week.
 */
function planBills(bucket: BucketInput, today: ISODate): AccountPlan {
  if (bucket.expenses.length === 0) {
    return { accountWeeklyCents: 0, status: "incomplete", note: "Add the bills this bucket pays for" }
  }

  const bills = bucket.expenses
    .map((expense) => ({
      expense,
      due: expenseCycle(expense, today).due,
      required: expenseRequired(expense, today),
      steady: expenseWeeklyRate(expense),
    }))
    .sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0))

  const steady = bills.reduce((sum, bill) => sum + bill.steady, 0)
  const required = Math.round(bills.reduce((sum, bill) => sum + bill.required, 0))
  const next = bills[0]
  const nextBill = { name: next.expense.name, due: next.due, amountCents: next.expense.amountCents }
  const steadyWeeklyCents = Math.ceil(steady)

  if (bucket.balanceCents === null) {
    return {
      accountWeeklyCents: steady,
      steadyWeeklyCents,
      requiredCents: required,
      status: "no-balance",
      nextBill,
      note: "Record a balance to check it's on track",
    }
  }

  let unallocated = Math.max(0, bucket.balanceCents)
  let needed = 0
  let catchUpUntil: ISODate | null = null
  for (const bill of bills) {
    const setAside = Math.min(unallocated, bill.expense.amountCents)
    unallocated -= setAside
    const need = (bill.expense.amountCents - setAside) / weeksUntil(today, bill.due)
    needed += need
    // Sorted by due date, so the first one found is the soonest
    if (need > bill.steady + 50) catchUpUntil ??= bill.due
  }

  const shortfall = required - bucket.balanceCents
  const catchingUp = needed - steady >= 100
  return {
    accountWeeklyCents: Math.max(steady, needed),
    steadyWeeklyCents,
    requiredCents: required,
    shortfallCents: shortfall,
    status: shortfall > slack(required) ? "behind" : shortfall < -slack(required) ? "ahead" : "on-track",
    catchUpUntil: catchingUp ? catchUpUntil : null,
    nextBill,
  }
}

function planGoal(bucket: BucketInput, today: ISODate): AccountPlan {
  if (!bucket.targetCents) return { accountWeeklyCents: 0, status: "incomplete", note: "Set a target amount" }
  const remaining = Math.max(0, bucket.targetCents - (bucket.balanceCents ?? 0))
  const known = bucket.balanceCents !== null
  if (known && remaining === 0) return { accountWeeklyCents: 0, status: "funded", note: "Target reached" }

  if (bucket.targetDate) {
    if (bucket.targetDate <= today) {
      return {
        accountWeeklyCents: bucket.weeklyCents ?? 0,
        status: "behind",
        shortfallCents: remaining,
        note: "The target date has passed; set a new one",
      }
    }
    return {
      accountWeeklyCents: remaining / weeksUntil(today, bucket.targetDate),
      status: known ? "on-track" : "no-balance",
      reachedOn: bucket.targetDate,
      note: known ? null : "Record a balance; this assumes it's empty",
    }
  }

  if (!bucket.weeklyCents) {
    return { accountWeeklyCents: 0, status: "incomplete", note: "Set a target date or a weekly amount" }
  }
  return {
    accountWeeklyCents: bucket.weeklyCents,
    status: known ? "on-track" : "no-balance",
    reachedOn: addDays(today, Math.ceil(remaining / bucket.weeklyCents) * 7),
    note: known ? null : "Record a balance; this assumes it's empty",
  }
}

function planBuffer(bucket: BucketInput): AccountPlan {
  if (!bucket.targetCents) return { accountWeeklyCents: 0, status: "incomplete", note: "Set a target balance" }
  const refill = bucket.weeklyCents ?? 0
  if (bucket.balanceCents === null) {
    return { accountWeeklyCents: refill, status: "no-balance", note: "Record a balance" }
  }
  const shortfall = bucket.targetCents - bucket.balanceCents
  if (shortfall <= 0) return { accountWeeklyCents: 0, status: "funded", note: "Full; nothing to transfer" }
  return {
    accountWeeklyCents: Math.min(refill, shortfall),
    status: "refilling",
    shortfallCents: shortfall,
    note: refill ? `${Math.ceil(shortfall / refill)} weeks to refill` : "Set a refill amount",
  }
}

export function summarisePlan(weeklyPayCents: number, plans: BucketPlan[]) {
  const committedCents = plans.reduce((sum, plan) => sum + plan.weeklyCents, 0)
  return { committedCents, leftCents: weeklyPayCents - committedCents }
}

export type BalanceEntry = {
  id: string
  date: ISODate
  balanceCents: number
  note: string | null
  coverBucketId: string | null
}

// Each fall in balance from one entry to the next, newest first. For spotting Mojo dips.
export function findDips(entries: BalanceEntry[]): { entry: BalanceEntry; amountCents: number }[] {
  const dips: { entry: BalanceEntry; amountCents: number }[] = []
  for (let i = 1; i < entries.length; i++) {
    const change = entries[i].balanceCents - entries[i - 1].balanceCents
    if (change < 0) dips.push({ entry: entries[i], amountCents: -change })
  }
  return dips.reverse()
}

/**
 * Daily balance from `from` to `to`, carried forward between entries (oldest first), and where
 * the bucket should have been: bills' steady-saving balance, or a buffer's target.
 * Starts at the first entry so the chart doesn't invent a history.
 */
export function balanceHistory(bucket: BucketInput, entries: BalanceEntry[], from: ISODate, to: ISODate) {
  if (entries.length === 0) return []
  const start = entries[0].date > from ? entries[0].date : from
  const points: { date: ISODate; balanceCents: number; expectedCents: number | null }[] = []
  let index = 0
  let balance = entries[0].balanceCents
  for (let date = start; date <= to; date = addDays(date, 1)) {
    while (index < entries.length && entries[index].date <= date) balance = entries[index++].balanceCents
    points.push({ date, balanceCents: balance, expectedCents: expectedOn(bucket, date) })
  }
  return points
}

function expectedOn(bucket: BucketInput, date: ISODate): number | null {
  if (bucket.kind === "bills" && bucket.expenses.length > 0) {
    return Math.round(bucket.expenses.reduce((sum, expense) => sum + expenseRequired(expense, date), 0))
  }
  if (bucket.kind === "buffer") return bucket.targetCents
  return null
}
