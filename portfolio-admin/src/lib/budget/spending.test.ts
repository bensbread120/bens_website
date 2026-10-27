import { describe, expect, it } from "vitest"
import type { BucketInput } from "./plan"
import { annualEstimateCents, checkEstimates, isOtherPayment, isSpending, monthKeys, monthlyTotals } from "./spending"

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

describe("classifying transactions", () => {
  const t = (amountCents: number, categorizable: boolean, isTransfer: boolean, categoryId: string | null = null) => ({
    amountCents,
    categorizable,
    isTransfer,
    categoryId,
  })

  it("counts purchases and refunds, never internal transfers", () => {
    expect(isSpending(t(-4_500, true, false, "groceries"))).toBe(true)
    expect(isSpending(t(-4_500, true, false))).toBe(true)
    expect(isSpending(t(1_200, true, false, "groceries"))).toBe(true)
    expect(isSpending(t(-10_000, false, true))).toBe(false)
  })

  it("doesn't mistake uncategorised money in, like pay, for a refund", () => {
    expect(isSpending(t(250_000, true, false))).toBe(false)
  })

  it("keeps uncategorisable money out separate", () => {
    expect(isOtherPayment(t(-50_000, false, false))).toBe(true)
    expect(isOtherPayment(t(150_000, false, false))).toBe(false)
    expect(isOtherPayment(t(-50_000, false, true))).toBe(false)
  })
})

describe("annualEstimateCents", () => {
  it("adds up a bills bucket's yearly cost", () => {
    const car = bucket({
      kind: "bills",
      expenses: [
        { name: "Rego", amountCents: 85_000, intervalMonths: 12, nextDue: "2027-03-01" },
        { name: "Service", amountCents: 40_000, intervalMonths: 6, nextDue: "2027-01-10" },
      ],
    })
    expect(annualEstimateCents(car)).toBe(165_000)
  })

  it("uses 52 weeks of a spending budget, and nothing for savings", () => {
    expect(annualEstimateCents(bucket({ kind: "spending", weeklyCents: 20_000 }))).toBe(1_040_000)
    expect(annualEstimateCents(bucket({ kind: "goal", targetCents: 100_000, weeklyCents: 1_000 }))).toBeNull()
  })
})

describe("checkEstimates", () => {
  const links = new Map([
    ["groceries", "food"],
    ["fuel", "car"],
    ["car-insurance-and-maintenance", "car"],
  ])
  const totals = [
    { categoryId: "groceries", spentCents: 1_200_000 },
    { categoryId: "fuel", spentCents: 150_000 },
    { categoryId: "car-insurance-and-maintenance", spentCents: 100_000 },
    { categoryId: null, spentCents: 99_999 },
  ]

  it("flags buckets spending more than they budget for", () => {
    const [food, car] = checkEstimates(
      [
        { id: "food", estimateCents: 1_040_000 },
        { id: "car", estimateCents: 260_000 },
        { id: "unlinked", estimateCents: 50_000 },
      ],
      totals,
      links,
      365
    )
    expect(food).toMatchObject({ status: "over", actualCents: 1_200_000, actualWeeklyCents: 23_100, confident: true })
    expect(car).toMatchObject({ status: "close", actualCents: 250_000, categoryIds: ["fuel", "car-insurance-and-maintenance"] })
  })

  it("scales short histories up to a year, but doesn't trust them", () => {
    const [food] = checkEstimates([{ id: "food", estimateCents: 1_040_000 }], [{ categoryId: "groceries", spentCents: 150_000 }], links, 73)
    expect(food).toMatchObject({ annualisedCents: 750_000, status: "under", confident: false })
  })

  it("reports spending without a verdict for buckets with no estimate", () => {
    const [car] = checkEstimates([{ id: "car", estimateCents: null }], totals, links, 365)
    expect(car).toMatchObject({ status: null, actualCents: 250_000 })
  })
})

describe("monthly totals", () => {
  it("lists the months ending this month", () => {
    expect(monthKeys("2026-10-28", 3)).toEqual(["2026-08", "2026-09", "2026-10"])
    expect(monthKeys("2027-01-31", 2)).toEqual(["2026-12", "2027-01"])
  })

  it("rolls days into months, ignoring days outside them", () => {
    const daily = [
      { date: "2026-07-31", spentCents: 999 },
      { date: "2026-08-02", spentCents: 1_000 },
      { date: "2026-08-20", spentCents: 500 },
      { date: "2026-10-01", spentCents: 250 },
    ]
    expect(monthlyTotals(daily, ["2026-08", "2026-09", "2026-10"])).toEqual([1_500, 0, 250])
  })
})
