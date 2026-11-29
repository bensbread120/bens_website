"use server"

import type { Session } from "next-auth"
import { z } from "zod"
import { db } from "@/lib/db"
import { runAction, type ActionResult } from "@/lib/action"
import { completionDate, REPEAT_FROM, REPEAT_UNITS } from "@/lib/chores/schedule"
import { loadChore } from "@/lib/chores/service"
import { fromISODate } from "@/lib/training/dates"

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
// Chores are shared with household members
const run = (action: (session: Session) => Promise<string>) => runAction("/chores", action, "member")

// ---- Ticking off ----

// occurrence: the due date being ticked off, or null for a one-off with no date
export async function completeChore(choreId: string, occurrence: string | null): Promise<ActionResult> {
  return run((session) => close(session, choreId, occurrence, false))
}

// Not doing this one: it stops being overdue, and a chore counted from when it's done starts counting again
export async function skipChore(choreId: string, occurrence: string | null): Promise<ActionResult> {
  return run((session) => close(session, choreId, occurrence, true))
}

async function close(session: Session, choreId: string, occurrence: string | null, skipped: boolean) {
  const { chore, schedule, today } = await loadChore(choreId)
  if (!chore.active) throw new Error(`${chore.title} is archived`)
  if (skipped && schedule.repeatUnit === "once") throw new Error("One-off chores can't be skipped. Archive it instead.")
  const date = fromISODate(completionDate(schedule, occurrence === null ? null : isoDate.parse(occurrence), today))
  const data = { skipped, doneById: session.user?.id ?? null, doneAt: new Date() }
  await db.choreCompletion.upsert({
    where: { choreId_date: { choreId, date } },
    create: { choreId, date, ...data },
    update: data,
  })
  return skipped ? `Skipped ${chore.title}` : `${chore.title}: done`
}

// date: the completion's date, as shown on the calendar
export async function undoCompletion(choreId: string, date: string): Promise<ActionResult> {
  return run(async () => {
    await db.choreCompletion.deleteMany({ where: { choreId, date: fromISODate(isoDate.parse(date)) } })
    return "Undone"
  })
}

// ---- Chores ----

const choreSchema = z
  .object({
    id: z.string().optional(),
    title: z.string().trim().min(1, "Give the chore a name").max(120),
    notes: z
      .string()
      .trim()
      .max(2000)
      .optional()
      .transform((v) => v || null),
    // A user id, or "both"
    assignee: z.string().min(1, "Choose who it's for"),
    repeatUnit: z.enum(REPEAT_UNITS),
    repeatEvery: z.coerce.number().int("How often must be a whole number").min(1, "Repeat at least every 1").max(365).optional(),
    repeatFrom: z.enum(REPEAT_FROM).optional(),
    startDate: z
      .union([isoDate, z.literal("")])
      .optional()
      .transform((v) => v || null),
  })
  .refine((c) => c.repeatUnit === "once" || c.startDate, { message: "Choose when it's first due", path: ["startDate"] })

export async function saveChore(_: ActionResult, formData: FormData): Promise<ActionResult> {
  return run(async () => {
    const parsed = choreSchema.safeParse(Object.fromEntries(formData))
    if (!parsed.success) throw new Error(parsed.error.issues[0].message)
    const { id, title, notes, assignee, repeatUnit, repeatEvery, repeatFrom, startDate } = parsed.data

    let assigneeId: string | null = null
    if (assignee !== "both") {
      const user = await db.user.findUnique({ where: { id: assignee }, select: { id: true } })
      if (!user) throw new Error("Choose who it's for")
      assigneeId = user.id
    }
    const once = repeatUnit === "once"
    const data = {
      title,
      notes,
      assigneeId,
      repeatUnit,
      repeatEvery: once ? 1 : (repeatEvery ?? 1),
      repeatFrom: once ? "schedule" : (repeatFrom ?? "schedule"),
      startDate: startDate ? fromISODate(startDate) : null,
    }

    if (id) await db.chore.update({ where: { id }, data })
    else await db.chore.create({ data })
    return `Saved ${title}`
  })
}

export async function setChoreActive(id: string, active: boolean): Promise<ActionResult> {
  return run(async () => {
    const chore = await db.chore.update({ where: { id }, data: { active } })
    return active ? `${chore.title} is back` : `${chore.title} archived`
  })
}

// Only for chores that were never done, e.g. added by mistake; anything with history is archived instead
export async function deleteChore(id: string): Promise<ActionResult> {
  return run(async () => {
    const history = await db.choreCompletion.count({ where: { choreId: id } })
    if (history > 0) throw new Error("It's been done before, so archive it instead")
    const chore = await db.chore.delete({ where: { id } })
    return `Deleted ${chore.title}`
  })
}

// ---- Names ----

const nameSchema = z.object({
  userId: z.string().min(1),
  name: z.string().trim().max(40, "Keep it under 40 characters"),
})

// What chores call each person; blank goes back to the start of their email
export async function saveName(_: ActionResult, formData: FormData): Promise<ActionResult> {
  return run(async () => {
    const parsed = nameSchema.safeParse(Object.fromEntries(formData))
    if (!parsed.success) throw new Error(parsed.error.issues[0].message)
    const { userId, name } = parsed.data
    await db.user.update({ where: { id: userId }, data: { name: name || null }, select: { id: true } })
    return name ? `Saved ${name}` : "Name cleared"
  })
}
