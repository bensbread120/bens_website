// Turns chores and their due dates into what the chore pages show.

import { MEAL_DAY_NAMES } from "../meals/week"
import { fromISODate, todayInZone, type ISODate } from "../training/dates"
import { shortDate } from "../training/format"
import { describeRepeat, nextDue, type Occurrence, type OccurrenceStatus } from "./schedule"
import type { ChoreWithSchedule, CompletionRow, Person } from "./service"

// One colour per person, in household order; shared chores are green
const PERSON_STYLES = ["bg-sky-100 text-sky-900", "bg-violet-100 text-violet-900", "bg-amber-100 text-amber-900", "bg-rose-100 text-rose-900"]
const SHARED_STYLE = "bg-emerald-100 text-emerald-900"

export type Badge = { name: string; style: string }

export function sharedLabel(people: Person[]) {
  return people.length > 2 ? "Everyone" : "Both"
}

export function badgeFor(people: Person[], assigneeId: string | null): Badge {
  if (assigneeId === null) return { name: sharedLabel(people), style: SHARED_STYLE }
  const index = people.findIndex((p) => p.id === assigneeId)
  if (index === -1) return { name: "Someone", style: "bg-gray-100 text-gray-700" }
  return { name: people[index].name, style: PERSON_STYLES[index % PERSON_STYLES.length] }
}

// "Tue 1 Dec"
export function dayDate(iso: ISODate) {
  return `${MEAL_DAY_NAMES[fromISODate(iso).getUTCDay()].slice(0, 3)} ${shortDate(iso)}`
}

// One row on the calendar, serialisable for the client
export type ChoreItemView = {
  key: string
  choreId: string
  title: string
  notes: string | null
  // The due date (or, once done, the completion's date); null for a one-off with no date
  date: ISODate | null
  // "open": a one-off with no date, still to do
  status: OccurrenceStatus | "open"
  expected: boolean
  badge: Badge
  detail: string
  canSkip: boolean
}

type Context = { people: Person[]; timezone: string }

export function itemView(
  chore: ChoreWithSchedule,
  occurrence: Occurrence<CompletionRow> | null,
  { people, timezone }: Context,
  { showDue = false } = {}
): ChoreItemView {
  const schedule = chore.schedule
  const completion = occurrence?.completion
  const parts = [describeRepeat(schedule)]
  if (showDue && occurrence) parts.push(`due ${dayDate(occurrence.date)}`)
  if (completion) {
    const who = people.find((p) => p.id === completion.doneById)?.name
    const doneOn = todayInZone(timezone, completion.doneAt)
    parts.push(
      [completion.skipped ? "Skipped" : "Done", who && `by ${who}`, doneOn !== completion.date && `on ${dayDate(doneOn)}`]
        .filter(Boolean)
        .join(" ")
    )
  }
  const status = occurrence?.status ?? "open"
  return {
    key: `${chore.id}:${occurrence?.date ?? "anytime"}`,
    choreId: chore.id,
    title: chore.title,
    notes: chore.notes,
    date: occurrence?.date ?? null,
    status,
    expected: occurrence?.expected ?? false,
    badge: badgeFor(people, chore.assigneeId),
    detail: parts.join(" · "),
    canSkip:
      chore.active &&
      schedule.repeatUnit !== "once" &&
      !completion &&
      !occurrence?.expected &&
      // Skipping ahead only makes sense on a fixed schedule; the others count from the skip
      (status === "overdue" || status === "due" || (status === "upcoming" && schedule.repeatFrom === "schedule")),
  }
}

// For the list of all chores: "Next Tue 1 Dec", "Overdue since Mon 23 Nov", "Done Thu 3 Dec"
export function nextText(chore: ChoreWithSchedule, today: ISODate, timezone: string): { text: string; overdue: boolean } {
  const schedule = chore.schedule
  if (schedule.repeatUnit === "once") {
    const done = schedule.completions[0]
    if (done) return { text: `Done ${dayDate(todayInZone(timezone, done.doneAt))}`, overdue: false }
    if (!schedule.startDate) return { text: "Whenever", overdue: false }
  }
  const due = nextDue(schedule, today)
  if (!due) return { text: "", overdue: false }
  if (due < today) return { text: `Overdue since ${dayDate(due)}`, overdue: true }
  if (due === today) return { text: "Due today", overdue: false }
  return { text: `${schedule.repeatUnit === "once" ? "Due" : "Next"} ${dayDate(due)}`, overdue: false }
}
