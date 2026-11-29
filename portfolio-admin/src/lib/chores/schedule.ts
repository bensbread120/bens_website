// When chores fall due, and the state of each due date. Pure: no DB access.
// Dates are "YYYY-MM-DD" in the household timezone. Like budget bills, due dates are worked out from
// the schedule and never stored; only completions are. Chore weeks run Sunday to Saturday, the same
// as meal weeks (src/lib/meals/week.ts), so the household plans both on the same day.

import { addDays, addMonths, daysBetween, fromISODate, type ISODate } from "../training/dates"
import { MEAL_DAY_NAMES } from "../meals/week"

export const REPEAT_UNITS = ["once", "day", "week", "month"] as const
export type RepeatUnit = (typeof REPEAT_UNITS)[number]
type Unit = Exclude<RepeatUnit, "once">

// schedule: fixed dates counted from the start date, done or not (bins go out every Tuesday)
// done: each one is counted from when the last was done (descale the kettle 3 months after last time)
export const REPEAT_FROM = ["schedule", "done"] as const
export type RepeatFrom = (typeof REPEAT_FROM)[number]

export type Completion = { date: ISODate; skipped: boolean }

export type ChoreSchedule<C extends Completion = Completion> = {
  repeatUnit: RepeatUnit
  repeatEvery: number
  repeatFrom: RepeatFrom
  // First due date when repeating, the due date when one-off; null = a one-off for whenever
  startDate: ISODate | null
  // The day the chore was added: earlier dates on a fixed schedule are never missed or overdue
  createdOn: ISODate
  active: boolean
  completions: C[]
}

// done, skipped: has a completion
// missed: a fixed-schedule date that passed undone and has been replaced by a later one
// overdue: passed and still to do
// due: today
// upcoming: later
export type OccurrenceStatus = "done" | "skipped" | "missed" | "overdue" | "due" | "upcoming"

export type Occurrence<C extends Completion = Completion> = {
  date: ISODate
  status: OccurrenceStatus
  completion: C | null
  // Counted from when it's done: a later date that assumes the one before is done on time
  expected: boolean
}

const UNIT_NAMES: Record<Unit, [string, string]> = {
  day: ["day", "days"],
  week: ["week", "weeks"],
  month: ["month", "months"],
}

// The k-th due date of a repeating schedule; k = 0 is the start. Months are measured from the
// start each time, so the 31st becomes the 28th in February and goes back to the 31st in March.
function nth(start: ISODate, unit: Unit, every: number, k: number): ISODate {
  if (unit === "month") return addMonths(start, k * every)
  return addDays(start, k * every * (unit === "week" ? 7 : 1))
}

export function addInterval(date: ISODate, unit: Unit, every: number): ISODate {
  return nth(date, unit, every, 1)
}

// Index of the last due date on or before `date`, or -1 before the schedule starts
function indexOnOrBefore(start: ISODate, unit: Unit, every: number, date: ISODate): number {
  if (date < start) return -1
  const a = fromISODate(start)
  const b = fromISODate(date)
  const months = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth()
  let k = unit === "month" ? Math.floor(months / every) : Math.floor(daysBetween(start, date) / (every * (unit === "week" ? 7 : 1)))
  while (k > 0 && nth(start, unit, every, k) > date) k--
  while (nth(start, unit, every, k + 1) <= date) k++
  return k
}

function repeating<C extends Completion>(chore: ChoreSchedule<C>): chore is ChoreSchedule<C> & { repeatUnit: Unit; startDate: ISODate } {
  return chore.repeatUnit !== "once" && chore.startDate !== null
}

// The dates a chore is scheduled for between two dates, inclusive (ignoring completions)
export function scheduledDates(chore: ChoreSchedule, from: ISODate, to: ISODate): ISODate[] {
  if (!repeating(chore)) {
    return chore.startDate && chore.startDate >= from && chore.startDate <= to ? [chore.startDate] : []
  }
  const { startDate, repeatUnit, repeatEvery } = chore
  if (to < startDate) return []
  const dates: ISODate[] = []
  let k = indexOnOrBefore(startDate, repeatUnit, repeatEvery, addDays(from, -1)) + 1
  for (let date = nth(startDate, repeatUnit, repeatEvery, k); date <= to; date = nth(startDate, repeatUnit, repeatEvery, ++k)) {
    dates.push(date)
  }
  return dates
}

export function isScheduled(chore: ChoreSchedule, date: ISODate): boolean {
  return scheduledDates(chore, date, date).length > 0
}

/**
 * The due date that needs doing next: today or earlier means it's due or overdue. Null when there's
 * nothing left to do (a finished one-off, an archived chore) or for a one-off with no date.
 * On a fixed schedule only the latest date counts: once the next one comes round, an undone one is missed.
 */
export function nextDue(chore: ChoreSchedule, today: ISODate): ISODate | null {
  if (!chore.active) return null
  if (!repeating(chore)) return chore.completions.length > 0 ? null : chore.startDate
  const { startDate, repeatUnit, repeatEvery } = chore

  if (chore.repeatFrom === "done") {
    const last = chore.completions.reduce<ISODate | null>((max, c) => (max === null || c.date > max ? c.date : max), null)
    return last ? addInterval(last, repeatUnit, repeatEvery) : startDate
  }

  const closed = new Set(chore.completions.map((c) => c.date))
  const k = indexOnOrBefore(startDate, repeatUnit, repeatEvery, today)
  if (k >= 0) {
    const current = nth(startDate, repeatUnit, repeatEvery, k)
    if (!closed.has(current) && current >= chore.createdOn) return current
  }
  // The next date that hasn't already been done early (one more try than there are completions always finds one)
  for (let j = k + 1; ; j++) {
    const date = nth(startDate, repeatUnit, repeatEvery, j)
    if (!closed.has(date)) return date
  }
}

function timing(date: ISODate, today: ISODate): OccurrenceStatus {
  return date < today ? "overdue" : date === today ? "due" : "upcoming"
}

/**
 * Everything to show for a chore between two dates (a week, usually): its completions, plus the dates
 * still to do. Archived chores only show what was done.
 */
export function occurrencesBetween<C extends Completion>(
  chore: ChoreSchedule<C>,
  from: ISODate,
  to: ISODate,
  today: ISODate
): Occurrence<C>[] {
  const inRange = (date: ISODate) => date >= from && date <= to
  const closed = new Set(chore.completions.map((c) => c.date))
  const result: Occurrence<C>[] = chore.completions
    .filter((c) => inRange(c.date))
    .map((c) => ({ date: c.date, status: c.skipped ? "skipped" : "done", completion: c, expected: false }))
  const open = (date: ISODate, status: OccurrenceStatus, expected = false) =>
    result.push({ date, status, completion: null, expected })

  const due = nextDue(chore, today)
  if (!repeating(chore)) {
    if (due && inRange(due)) open(due, timing(due, today))
  } else if (chore.repeatFrom === "done") {
    if (due) {
      if (inRange(due)) open(due, timing(due, today))
      // Later ones assume this is done on its due date, or today if it's late
      const { repeatUnit, repeatEvery } = chore
      for (let date = addInterval(due > today ? due : today, repeatUnit, repeatEvery); date <= to; date = addInterval(date, repeatUnit, repeatEvery)) {
        if (date >= from) open(date, "upcoming", true)
      }
    }
  } else if (chore.active) {
    for (const date of scheduledDates(chore, from, to)) {
      if (closed.has(date) || date < chore.createdOn) continue
      open(date, date < today && date !== due ? "missed" : timing(date, today))
    }
  }
  return result.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
}

/**
 * The date a tick is recorded against. Fixed schedules record the due date it closes (so doing Tuesday's
 * chore on Thursday still ticks off Tuesday); chores counted from when they're done record today,
 * which is what the next due date is counted from.
 */
export function completionDate(chore: ChoreSchedule, occurrence: ISODate | null, today: ISODate): ISODate {
  if (chore.repeatUnit === "once") return chore.startDate ?? today
  if (chore.repeatFrom === "done") return today
  if (!occurrence || !isScheduled(chore, occurrence)) throw new Error("That date isn't on this chore's schedule")
  return occurrence
}

// "One-off", "Every week on Tuesday", "Every 3 months", "A month after it's done"
export function describeRepeat(chore: Pick<ChoreSchedule, "repeatUnit" | "repeatEvery" | "repeatFrom" | "startDate">): string {
  if (chore.repeatUnit === "once") return "One-off"
  const [one, many] = UNIT_NAMES[chore.repeatUnit]
  if (chore.repeatFrom === "done") {
    return chore.repeatEvery === 1 ? `A ${one} after it's done` : `${chore.repeatEvery} ${many} after it's done`
  }
  const every = chore.repeatEvery === 1 ? `Every ${one}` : `Every ${chore.repeatEvery} ${many}`
  if (chore.repeatUnit === "week" && chore.startDate) return `${every} on ${MEAL_DAY_NAMES[fromISODate(chore.startDate).getUTCDay()]}`
  return every
}
