// Server-side glue between the database and the pure chore schedule module.

import type { Chore, ChoreCompletion } from "@prisma/client"
import { db } from "@/lib/db"
import { fromISODate, toISODate, todayInZone, type ISODate } from "@/lib/training/dates"
import { getAthleteTimezone } from "@/lib/training/profile"
import { REPEAT_FROM, REPEAT_UNITS, type ChoreSchedule, type Completion } from "./schedule"

export type Person = { id: string; name: string }

export type CompletionRow = Completion & { doneById: string | null; doneAt: Date }
export type ChoreWithSchedule = Chore & { schedule: ChoreSchedule<CompletionRow> }

export async function householdToday(): Promise<ISODate> {
  return todayInZone(await getAthleteTimezone())
}

// Everyone with a login: you (admin) first, then household members
export async function getHousehold(): Promise<Person[]> {
  const users = await db.user.findMany({ select: { id: true, email: true, name: true, role: true } })
  return users
    .sort((a, b) => (a.role === b.role ? a.email.localeCompare(b.email) : a.role === "admin" ? -1 : 1))
    .map((u) => ({ id: u.id, name: displayName(u) }))
}

export function displayName(user: { name: string | null; email: string }) {
  return user.name?.trim() || user.email.split("@")[0]
}

export function toSchedule<C extends Completion>(
  chore: Chore,
  completions: C[],
  timezone: string
): ChoreSchedule<C> {
  return {
    repeatUnit: REPEAT_UNITS.find((u) => u === chore.repeatUnit) ?? "once",
    repeatEvery: Math.max(1, chore.repeatEvery),
    repeatFrom: REPEAT_FROM.find((f) => f === chore.repeatFrom) ?? "schedule",
    startDate: chore.startDate ? toISODate(chore.startDate) : null,
    createdOn: todayInZone(timezone, chore.createdAt),
    active: chore.active,
    completions,
  }
}

const toCompletion = (c: ChoreCompletion): CompletionRow => ({
  date: toISODate(c.date),
  skipped: c.skipped,
  doneById: c.doneById,
  doneAt: c.doneAt,
})

/**
 * Chores with their schedules. Active chores carry every completion, since working out what's due
 * needs their history; archived ones are only loaded for their completions in [from, to], for past weeks.
 */
export async function loadChores(timezone: string, range?: { from: ISODate; to: ISODate }): Promise<ChoreWithSchedule[]> {
  const [active, archived] = await Promise.all([
    db.chore.findMany({ where: { active: true }, include: { completions: true }, orderBy: { title: "asc" } }),
    range
      ? db.chore.findMany({
          where: { active: false, completions: { some: { date: { gte: fromISODate(range.from), lte: fromISODate(range.to) } } } },
          include: { completions: { where: { date: { gte: fromISODate(range.from), lte: fromISODate(range.to) } } } },
          orderBy: { title: "asc" },
        })
      : Promise.resolve([]),
  ])
  return [...active, ...archived].map(({ completions, ...chore }) => ({
    ...chore,
    schedule: toSchedule(chore, completions.map(toCompletion), timezone),
  }))
}

export async function loadChore(id: string) {
  const [chore, timezone] = await Promise.all([
    db.chore.findUniqueOrThrow({ where: { id }, include: { completions: true } }),
    getAthleteTimezone(),
  ])
  return { chore, schedule: toSchedule(chore, chore.completions.map(toCompletion), timezone), today: todayInZone(timezone) }
}
