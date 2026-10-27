import { describe, expect, it } from "vitest"
import { fmtMoney, parseMoney } from "./money"
import {
  addMonths,
  balanceHistory,
  expenseCycle,
  expenseRequired,
  findDips,
  planBucket,
  summarisePlan,
  type BucketInput,
  type Expense,
} from "./plan"

const TODAY = "2026-10-28"

const bucket = (overrides: Partial<BucketInput>): BucketInput => ({
  id: "b",
  name: "Bucket",
  kind: "spending",
  weeklyCents: null,
  targetCents: null,
  targetDate: null,
  sharePercent: 100,
  balanceCents: null,
  expenses: [],
  ...overrides,
})

const rego: Expense = { name: "Rego", amountCents: 52_000, intervalMonths: 12, nextDue: "2027-03-01" }

describe("money", () => {
  it("parses what people type", () => {
    expect(parseMoney("$1,234.50")).toBe(123_450)
    expect(parseMoney("80")).toBe(8_000)
    expect(parseMoney("0.1")).toBe(10)
    expect(parseMoney("  ")).toBeNull()
    expect(parseMoney("twelve")).toBeNaN()
    expect(parseMoney("1.234")).toBeNaN()
  })

  it("formats dollars", () => {
    expect(fmtMoney(123_450)).toBe("$1,235")
    expect(fmtMoney(123_450, { exact: true })).toBe("$1,234.50")
    expect(fmtMoney(-5_000)).toBe("−$50")
  })
})

describe("dates", () => {
  it("adds calendar months, clamping to month end", () => {
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28")
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29")
    expect(addMonths("2026-12-15", 1)).toBe("2027-01-15")
    expect(addMonths("2026-03-31", -1)).toBe("2026-02-28")
  })

  it("rolls past due dates forward without month-end drift", () => {
    const monthly: Expense = { name: "Phone", amountCents: 3_000, intervalMonths: 1, nextDue: "2026-01-31" }
    expect(expenseCycle(monthly, TODAY)).toEqual({ start: "2026-09-30", due: "2026-10-31" })
    expect(expenseCycle(rego, TODAY)).toEqual({ start: "2026-03-01", due: "2027-03-01" })
  })

  it("expects a steady saver to be part way to the next bill", () => {
    // 1 Mar to 28 Oct is 241 of 365 days
    expect(expenseRequired(rego, TODAY)).toBeCloseTo((52_000 * 241) / 365)
    expect(expenseRequired(rego, "2027-03-01")).toBe(52_000)
    // The next cycle runs to 1 March 2028, a leap year
    expect(expenseRequired(rego, "2027-03-02")).toBeCloseTo(52_000 / 366)
  })
})

describe("planBucket", () => {
  it("passes a spending budget straight through, split for shared accounts", () => {
    const groceries = bucket({ kind: "spending", weeklyCents: 25_000, sharePercent: 50 })
    expect(planBucket(groceries, TODAY)).toMatchObject({ accountWeeklyCents: 25_000, weeklyCents: 12_500, status: "on-track" })
  })

  it("rounds your share up to whole dollars", () => {
    const pets = bucket({ kind: "spending", weeklyCents: 3_333, sharePercent: 50 })
    expect(planBucket(pets, TODAY).weeklyCents).toBe(1_700)
  })

  it("keeps bills on the steady rate when the balance is on schedule", () => {
    const car = bucket({ kind: "bills", expenses: [rego], balanceCents: Math.round(expenseRequired(rego, TODAY)) })
    const plan = planBucket(car, TODAY)
    expect(plan.status).toBe("on-track")
    expect(plan.steadyWeeklyCents).toBe(1_000) // $520 / 52
    expect(plan.weeklyCents).toBe(1_000)
    expect(plan.catchUpUntil).toBeNull()
    expect(plan.nextBill).toEqual({ name: "Rego", due: "2027-03-01", amountCents: 52_000 })
  })

  it("adds a catch-up when bills are underfunded, until the bill is paid", () => {
    const car = bucket({ kind: "bills", expenses: [rego], balanceCents: 0 })
    const plan = planBucket(car, TODAY)
    expect(plan.status).toBe("behind")
    // $520 over the 17.6 weeks to 1 March
    expect(plan.weeklyCents).toBe(3_000)
    expect(plan.shortfallCents).toBeGreaterThan(30_000)
    expect(plan.catchUpUntil).toBe("2027-03-01")
    expect(plan.catchUpCents).toBe(2_000)
  })

  it("funds the soonest bill first", () => {
    const tyres: Expense = { name: "Tyres", amountCents: 80_000, intervalMonths: 24, nextDue: "2026-11-25" }
    const insurance: Expense = { name: "Insurance", amountCents: 90_000, intervalMonths: 12, nextDue: "2027-10-01" }
    const car = bucket({ kind: "bills", expenses: [insurance, tyres] })

    // Enough for the tyres in four weeks: the steady rate covers insurance from nothing
    const covered = planBucket({ ...car, balanceCents: 80_000 }, TODAY)
    expect(covered.nextBill?.name).toBe("Tyres")
    expect(covered.steadyWeeklyCents).toBe(2_500)
    expect(covered.weeklyCents).toBe(2_500)
    expect(covered.catchUpUntil).toBeNull()

    // Empty: the tyres need $200 a week for four weeks, on top of insurance
    const empty = planBucket({ ...car, balanceCents: 0 }, TODAY)
    expect(empty.weeklyCents).toBe(Math.ceil((80_000 / 4 + 90_000 / (338 / 7)) / 100) * 100)
    expect(empty.catchUpUntil).toBe("2026-11-25")
  })

  it("keeps the steady rate when ahead", () => {
    const plan = planBucket(bucket({ kind: "bills", expenses: [rego], balanceCents: 52_000 }), TODAY)
    expect(plan.status).toBe("ahead")
    expect(plan.weeklyCents).toBe(1_000)
  })

  it("asks for bills and balances it can't plan without", () => {
    expect(planBucket(bucket({ kind: "bills" }), TODAY)).toMatchObject({ status: "incomplete", weeklyCents: 0 })
    expect(planBucket(bucket({ kind: "bills", expenses: [rego] }), TODAY)).toMatchObject({ status: "no-balance", weeklyCents: 1_000 })
  })

  it("spreads a goal over the weeks to its date", () => {
    const wedding = bucket({ kind: "goal", targetCents: 2_000_000, targetDate: "2027-10-27", balanceCents: 500_000, sharePercent: 50 })
    const plan = planBucket(wedding, TODAY)
    // $15,000 over 52 weeks, half each
    expect(plan.accountWeeklyCents).toBeCloseTo(1_500_000 / 52)
    expect(plan.weeklyCents).toBe(14_500)
    expect(plan.reachedOn).toBe("2027-10-27")
  })

  it("projects when a goal without a date is reached", () => {
    const deposit = bucket({ kind: "goal", targetCents: 1_000_000, weeklyCents: 20_000, balanceCents: 900_000 })
    expect(planBucket(deposit, TODAY)).toMatchObject({ weeklyCents: 20_000, reachedOn: "2026-12-02" })
    expect(planBucket({ ...deposit, balanceCents: 1_000_000 }, TODAY)).toMatchObject({ status: "funded", weeklyCents: 0 })
    expect(planBucket({ ...deposit, weeklyCents: null }, TODAY).status).toBe("incomplete")
  })

  it("flags a goal whose date has passed", () => {
    const late = bucket({ kind: "goal", targetCents: 100_000, targetDate: "2026-10-01", balanceCents: 0 })
    expect(planBucket(late, TODAY)).toMatchObject({ status: "behind", shortfallCents: 100_000 })
  })

  it("refills a buffer below target and stops when full", () => {
    const mojo = bucket({ kind: "buffer", targetCents: 1_000_000, weeklyCents: 10_000 })
    expect(planBucket({ ...mojo, balanceCents: 970_000 }, TODAY)).toMatchObject({ status: "refilling", weeklyCents: 10_000, shortfallCents: 30_000 })
    expect(planBucket({ ...mojo, balanceCents: 995_000 }, TODAY)).toMatchObject({ weeklyCents: 5_000 })
    expect(planBucket({ ...mojo, balanceCents: 1_000_000 }, TODAY)).toMatchObject({ status: "funded", weeklyCents: 0 })
  })
})

describe("summarisePlan", () => {
  it("works out what's left of pay", () => {
    const plans = [
      planBucket(bucket({ id: "a", kind: "spending", weeklyCents: 20_000 }), TODAY),
      planBucket(bucket({ id: "b", kind: "spending", weeklyCents: 10_000, sharePercent: 50 }), TODAY),
    ]
    expect(summarisePlan(150_000, plans)).toEqual({ committedCents: 25_000, leftCents: 125_000 })
  })
})

describe("balance history", () => {
  const entry = (id: string, date: string, balanceCents: number) => ({ id, date, balanceCents, note: null, coverBucketId: null })

  it("lists falls in balance, newest first", () => {
    const entries = [entry("1", "2026-09-01", 1_000_000), entry("2", "2026-09-10", 920_000), entry("3", "2026-09-20", 950_000), entry("4", "2026-10-01", 900_000)]
    expect(findDips(entries).map((d) => [d.entry.id, d.amountCents])).toEqual([["4", 50_000], ["2", 80_000]])
  })

  it("carries balances forward day by day from the first entry", () => {
    const mojo = bucket({ kind: "buffer", targetCents: 1_000_000 })
    const points = balanceHistory(mojo, [entry("1", "2026-10-25", 500), entry("2", "2026-10-27", 700)], "2026-10-01", TODAY)
    expect(points.map((p) => [p.date, p.balanceCents])).toEqual([
      ["2026-10-25", 500],
      ["2026-10-26", 500],
      ["2026-10-27", 700],
      ["2026-10-28", 700],
    ])
    expect(points[0].expectedCents).toBe(1_000_000)
  })
})
