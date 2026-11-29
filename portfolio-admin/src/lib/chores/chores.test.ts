import { describe, expect, it } from "vitest"
import {
  completionDate,
  describeRepeat,
  nextDue,
  occurrencesBetween,
  scheduledDates,
  type ChoreSchedule,
  type Completion,
} from "./schedule"

// Thursday; its chore week runs Sunday 29 Nov to Saturday 5 Dec
const TODAY = "2026-12-03"
const WEEK = ["2026-11-29", "2026-12-05"] as const

const chore = (overrides: Partial<ChoreSchedule>): ChoreSchedule => ({
  repeatUnit: "week",
  repeatEvery: 1,
  repeatFrom: "schedule",
  startDate: "2026-11-03",
  createdOn: "2026-11-01",
  active: true,
  completions: [],
  ...overrides,
})

const done = (...dates: string[]): Completion[] => dates.map((date) => ({ date, skipped: false }))
const summary = (c: ChoreSchedule, from: string, to: string, today = TODAY) =>
  occurrencesBetween(c, from, to, today).map((o) => `${o.date} ${o.status}${o.expected ? " (expected)" : ""}`)

describe("scheduledDates", () => {
  it("repeats weekly and fortnightly on the start date's weekday", () => {
    expect(scheduledDates(chore({}), ...WEEK)).toEqual(["2026-12-01"])
    expect(scheduledDates(chore({ repeatEvery: 2 }), ...WEEK)).toEqual(["2026-12-01"])
    expect(scheduledDates(chore({ repeatEvery: 2, startDate: "2026-11-10" }), ...WEEK)).toEqual([])
  })

  it("repeats every few days", () => {
    expect(scheduledDates(chore({ repeatUnit: "day", repeatEvery: 3, startDate: "2026-12-01" }), "2026-11-29", "2026-12-10")).toEqual([
      "2026-12-01",
      "2026-12-04",
      "2026-12-07",
      "2026-12-10",
    ])
  })

  it("keeps monthly chores on the same day, clamping to month end without drifting", () => {
    expect(scheduledDates(chore({ repeatUnit: "month", startDate: "2027-01-31" }), "2027-01-01", "2027-05-31")).toEqual([
      "2027-01-31",
      "2027-02-28",
      "2027-03-31",
      "2027-04-30",
      "2027-05-31",
    ])
    expect(scheduledDates(chore({ repeatUnit: "month", repeatEvery: 3, startDate: "2026-01-15" }), "2026-11-01", "2027-04-30")).toEqual([
      "2027-01-15",
      "2027-04-15",
    ])
  })

  it("has nothing before the start date", () => {
    expect(scheduledDates(chore({ startDate: "2026-12-08" }), ...WEEK)).toEqual([])
  })

  it("puts a one-off on its date", () => {
    expect(scheduledDates(chore({ repeatUnit: "once", startDate: "2026-12-04" }), ...WEEK)).toEqual(["2026-12-04"])
    expect(scheduledDates(chore({ repeatUnit: "once", startDate: null }), ...WEEK)).toEqual([])
  })
})

describe("nextDue", () => {
  it("is the latest fixed date while it's undone", () => {
    expect(nextDue(chore({}), TODAY)).toBe("2026-12-01")
  })

  it("moves on once that date is done, skipping any done early", () => {
    expect(nextDue(chore({ completions: done("2026-12-01") }), TODAY)).toBe("2026-12-08")
    expect(nextDue(chore({ completions: done("2026-12-01", "2026-12-08") }), TODAY)).toBe("2026-12-15")
  })

  it("lets an undone date go once the next one comes round", () => {
    expect(nextDue(chore({}), "2026-12-08")).toBe("2026-12-08")
  })

  it("doesn't count fixed dates from before the chore was added", () => {
    expect(nextDue(chore({ createdOn: "2026-12-02" }), TODAY)).toBe("2026-12-08")
  })

  it("counts from the last time when repeating from when it's done", () => {
    const fortnightly = chore({ repeatFrom: "done", repeatEvery: 2, startDate: "2026-12-01" })
    expect(nextDue(fortnightly, TODAY)).toBe("2026-12-01")
    expect(nextDue({ ...fortnightly, completions: done("2026-11-25") }, TODAY)).toBe("2026-12-09")
    expect(nextDue({ ...fortnightly, completions: [{ date: "2026-12-02", skipped: true }] }, TODAY)).toBe("2026-12-16")
  })

  it("handles one-offs and archived chores", () => {
    expect(nextDue(chore({ repeatUnit: "once", startDate: "2026-12-10" }), TODAY)).toBe("2026-12-10")
    expect(nextDue(chore({ repeatUnit: "once", startDate: "2026-12-10", completions: done("2026-12-10") }), TODAY)).toBeNull()
    expect(nextDue(chore({ repeatUnit: "once", startDate: null }), TODAY)).toBeNull()
    expect(nextDue(chore({ active: false }), TODAY)).toBeNull()
  })
})

describe("occurrencesBetween", () => {
  it("marks each day of a fixed schedule", () => {
    const daily = chore({
      repeatUnit: "day",
      startDate: "2026-11-29",
      createdOn: "2026-11-29",
      completions: [...done("2026-11-29"), { date: "2026-11-30", skipped: true }],
    })
    expect(summary(daily, ...WEEK)).toEqual([
      "2026-11-29 done",
      "2026-11-30 skipped",
      "2026-12-01 missed",
      "2026-12-02 missed",
      "2026-12-03 due",
      "2026-12-04 upcoming",
      "2026-12-05 upcoming",
    ])
  })

  it("shows the latest undone date as overdue", () => {
    expect(summary(chore({}), ...WEEK)).toEqual(["2026-12-01 overdue"])
  })

  it("still shows a completion that's off the schedule, e.g. after the schedule changed", () => {
    expect(summary(chore({ completions: done("2026-12-02") }), ...WEEK)).toEqual(["2026-12-01 overdue", "2026-12-02 done"])
  })

  it("projects chores counted from when they're done, assuming a late one is done today", () => {
    const everyThreeDays = chore({ repeatUnit: "day", repeatEvery: 3, repeatFrom: "done", startDate: "2026-11-20", completions: done("2026-11-28") })
    expect(summary(everyThreeDays, ...WEEK)).toEqual(["2026-12-01 overdue"])
    expect(summary(everyThreeDays, "2026-12-06", "2026-12-12")).toEqual([
      "2026-12-06 upcoming (expected)",
      "2026-12-09 upcoming (expected)",
      "2026-12-12 upcoming (expected)",
    ])

    const weekly = chore({ repeatFrom: "done", startDate: "2026-11-01", completions: done("2026-12-02") })
    expect(summary(weekly, ...WEEK)).toEqual(["2026-12-02 done"])
    expect(summary(weekly, "2026-12-06", "2026-12-12")).toEqual(["2026-12-09 upcoming"])
    expect(summary(weekly, "2026-12-13", "2026-12-19")).toEqual(["2026-12-16 upcoming (expected)"])
  })

  it("shows one-offs on their date until done", () => {
    expect(summary(chore({ repeatUnit: "once", startDate: "2026-12-01" }), ...WEEK)).toEqual(["2026-12-01 overdue"])
    expect(summary(chore({ repeatUnit: "once", startDate: "2026-12-01", completions: done("2026-12-01") }), ...WEEK)).toEqual([
      "2026-12-01 done",
    ])
  })

  it("only shows what was done for archived chores", () => {
    expect(summary(chore({ active: false, completions: done("2026-11-24") }), "2026-11-22", "2026-11-28")).toEqual(["2026-11-24 done"])
    expect(summary(chore({ active: false }), ...WEEK)).toEqual([])
  })
})

describe("completionDate", () => {
  it("records the due date on a fixed schedule, even when done late", () => {
    expect(completionDate(chore({}), "2026-12-01", TODAY)).toBe("2026-12-01")
    expect(() => completionDate(chore({}), "2026-12-02", TODAY)).toThrow("isn't on this chore's schedule")
  })

  it("records today for chores counted from when they're done", () => {
    expect(completionDate(chore({ repeatFrom: "done" }), "2026-12-01", TODAY)).toBe(TODAY)
  })

  it("records a one-off against its date, or today when it has none", () => {
    expect(completionDate(chore({ repeatUnit: "once", startDate: "2026-12-10" }), "2026-12-10", TODAY)).toBe("2026-12-10")
    expect(completionDate(chore({ repeatUnit: "once", startDate: null }), null, TODAY)).toBe(TODAY)
  })
})

describe("describeRepeat", () => {
  it("reads naturally", () => {
    expect(describeRepeat(chore({ repeatUnit: "once" }))).toBe("One-off")
    expect(describeRepeat(chore({ startDate: "2026-12-01" }))).toBe("Every week on Tuesday")
    expect(describeRepeat(chore({ repeatEvery: 2, startDate: "2026-12-01" }))).toBe("Every 2 weeks on Tuesday")
    expect(describeRepeat(chore({ repeatUnit: "day" }))).toBe("Every day")
    expect(describeRepeat(chore({ repeatUnit: "month", repeatEvery: 3 }))).toBe("Every 3 months")
    expect(describeRepeat(chore({ repeatUnit: "day", repeatFrom: "done" }))).toBe("A day after it's done")
    expect(describeRepeat(chore({ repeatUnit: "month", repeatEvery: 3, repeatFrom: "done" }))).toBe("3 months after it's done")
  })
})
