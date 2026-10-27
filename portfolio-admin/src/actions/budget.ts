"use server"

import { redirect } from "next/navigation"
import { z } from "zod"
import { db } from "@/lib/db"
import { runAction, type ActionResult } from "@/lib/action"
import { parseMoney } from "@/lib/budget/money"
import { BUCKET_KINDS } from "@/lib/budget/plan"
import {
  budgetToday,
  recordUpBalance,
  syncRecentUpTransactions,
  syncUpBalances,
  syncUpTransactions,
} from "@/lib/budget/service"
import { fromISODate, todayInZone } from "@/lib/training/dates"
import { getAthleteTimezone } from "@/lib/training/profile"

const run = (action: () => Promise<string>) => runAction("/budget", action)

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a date")
const optionalDate = z.union([z.literal(""), isoDate]).optional().transform((v) => v || null)
const optionalText = (max: number) => z.string().trim().max(max).optional().transform((v) => v || null)

// Amount in dollars as typed → cents; blank → null
const money = (label: string) =>
  z
    .string()
    .optional()
    .transform((value, ctx) => {
      const cents = parseMoney(value)
      if (Number.isNaN(cents)) {
        ctx.addIssue({ code: "custom", message: `${label}: enter an amount like 120 or 120.50` })
        return z.NEVER
      }
      return cents
    })

function parse<T extends z.ZodType>(schema: T, formData: FormData): z.output<T> {
  const parsed = schema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) throw new Error(parsed.error.issues[0].message)
  return parsed.data
}

// ---- Settings ----

export async function saveSettings(_: ActionResult, formData: FormData): Promise<ActionResult> {
  return run(async () => {
    const { weeklyPay } = parse(z.object({ weeklyPay: money("Weekly pay") }), formData)
    if (weeklyPay === null || weeklyPay < 0) throw new Error("Enter your weekly take-home pay")
    await db.budgetSettings.upsert({
      where: { id: 1 },
      create: { id: 1, weeklyPayCents: weeklyPay },
      update: { weeklyPayCents: weeklyPay },
    })
    return "Pay saved"
  })
}

export async function syncUp(): Promise<ActionResult> {
  return run(async () => {
    const { accounts, buckets } = await syncUpBalances()
    const { transactions } = await syncRecentUpTransactions()
    return `Synced ${accounts} Up account${accounts === 1 ? "" : "s"} (${buckets} linked to buckets) and ${transactions} recent transactions`
  })
}

export async function importUpTransactions(_: ActionResult, formData: FormData): Promise<ActionResult> {
  return run(async () => {
    const months = z.coerce.number().int().min(1).max(36).parse(formData.get("months"))
    const { transactions } = await syncUpTransactions(new Date(Date.now() - months * 30.44 * 86_400_000))
    return `Imported ${transactions} transactions from the last ${months} months`
  })
}

// Links an Up category to the bucket that pays for it; "" unlinks
export async function setCategoryBucket(categoryId: string, bucketId: string): Promise<ActionResult> {
  return run(async () => {
    const category = await db.upCategory.update({ where: { id: categoryId }, data: { bucketId: bucketId || null } })
    if (!bucketId) return `${category.name} unlinked`
    const bucket = await db.budgetBucket.findUniqueOrThrow({ where: { id: bucketId } })
    return `${category.name} now counts towards ${bucket.name}`
  })
}

// ---- Buckets ----

const bucketSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1, "Name is required").max(80),
  kind: z.enum(BUCKET_KINDS),
  weekly: money("Weekly amount"),
  target: money("Target"),
  targetDate: optionalDate,
  sharePercent: z.coerce.number().int().min(1, "Your share must be 1–100%").max(100, "Your share must be 1–100%"),
  upAccountId: optionalText(100),
  notes: optionalText(2000),
})

export async function saveBucket(_: ActionResult, formData: FormData): Promise<ActionResult> {
  let createdId: string | null = null
  const result = await run(async () => {
    const { id, name, kind, weekly, target, targetDate, sharePercent, upAccountId, notes } = parse(bucketSchema, formData)

    // Keep only the fields this kind uses, so switching kind doesn't leave stale numbers behind
    let fields: { weeklyCents: number | null; targetCents: number | null; targetDate: Date | null }
    switch (kind) {
      case "spending":
        if (!weekly || weekly <= 0) throw new Error("Set the weekly amount")
        fields = { weeklyCents: weekly, targetCents: null, targetDate: null }
        break
      case "bills":
        fields = { weeklyCents: null, targetCents: null, targetDate: null }
        break
      case "goal":
        if (!target || target <= 0) throw new Error("Set the target amount")
        if (!targetDate && (!weekly || weekly <= 0)) throw new Error("Set a target date or a weekly amount")
        fields = { weeklyCents: targetDate ? null : weekly, targetCents: target, targetDate: targetDate ? fromISODate(targetDate) : null }
        break
      case "buffer":
        if (!target || target <= 0) throw new Error("Set the target balance")
        if (!weekly || weekly <= 0) throw new Error("Set how much to top it up by each week while it's below target")
        fields = { weeklyCents: weekly, targetCents: target, targetDate: null }
        break
    }

    if (upAccountId) {
      const clash = await db.budgetBucket.findFirst({ where: { upAccountId, NOT: id ? { id } : undefined } })
      if (clash) throw new Error(`That Up account is already linked to ${clash.name}`)
    }

    const data = { name, kind, sharePercent, upAccountId, notes, ...fields }
    const before = id ? await db.budgetBucket.findUniqueOrThrow({ where: { id } }) : null
    const bucket = id ? await db.budgetBucket.update({ where: { id }, data }) : await db.budgetBucket.create({ data })
    if (!id) createdId = bucket.id

    // A newly linked account starts with the balance from the last sync rather than nothing
    if (upAccountId && before?.upAccountId !== upAccountId) {
      const account = await db.upAccount.findUnique({ where: { id: upAccountId } })
      if (account) await recordUpBalance(bucket.id, todayInZone(await getAthleteTimezone(), account.syncedAt), account.balanceCents)
    }
    return `Saved ${name}`
  })
  if (createdId) redirect(`/budget/buckets/${createdId}`)
  return result
}

export async function setBucketActive(id: string, active: boolean): Promise<ActionResult> {
  return run(async () => {
    const bucket = await db.budgetBucket.update({
      where: { id },
      // Free the Up account so it can be linked to another bucket
      data: active ? { active } : { active, upAccountId: null },
    })
    return active ? `${bucket.name} is back in the plan` : `${bucket.name} archived`
  })
}

// ---- Bills ----

const expenseSchema = z.object({
  id: z.string().optional(),
  bucketId: z.string().min(1),
  name: z.string().trim().min(1, "Name the bill").max(80),
  amount: money("Amount"),
  intervalMonths: z.coerce.number().int().min(1).max(120),
  nextDue: isoDate,
})

export async function saveExpense(_: ActionResult, formData: FormData): Promise<ActionResult> {
  return run(async () => {
    const { id, bucketId, name, amount, intervalMonths, nextDue } = parse(expenseSchema, formData)
    if (!amount || amount <= 0) throw new Error("Enter the bill's amount")
    const data = { name, amountCents: amount, intervalMonths, nextDue: fromISODate(nextDue) }

    const bucket = await db.budgetBucket.findUniqueOrThrow({ where: { id: bucketId } })
    if (bucket.kind !== "bills") throw new Error("Only bills buckets have bills")
    if (id) await db.budgetExpense.update({ where: { id, bucketId }, data })
    else await db.budgetExpense.create({ data: { bucketId, ...data } })
    return `Saved ${name}`
  })
}

export async function deleteExpense(id: string): Promise<ActionResult> {
  return run(async () => {
    const expense = await db.budgetExpense.delete({ where: { id } })
    return `Removed ${expense.name}`
  })
}

// ---- Balances ----

const balanceSchema = z.object({
  bucketId: z.string().min(1),
  balance: money("Balance"),
  date: optionalDate,
  note: optionalText(200),
  coverBucketId: optionalText(100),
})

export async function recordBalance(_: ActionResult, formData: FormData): Promise<ActionResult> {
  return run(async () => {
    const { bucketId, balance, date, note, coverBucketId } = parse(balanceSchema, formData)
    if (balance === null) throw new Error("Enter the balance")
    const today = await budgetToday()
    if (date && date > today) throw new Error("That date is in the future")

    const bucket = await db.budgetBucket.findUniqueOrThrow({ where: { id: bucketId } })
    await db.budgetBalance.create({
      data: {
        bucketId,
        date: fromISODate(date ?? today),
        balanceCents: balance,
        source: "manual",
        note,
        coverBucketId: coverBucketId === bucketId ? null : coverBucketId,
      },
    })
    return `${bucket.name} balance updated`
  })
}

export async function deleteBalance(id: string): Promise<ActionResult> {
  return run(async () => {
    await db.budgetBalance.delete({ where: { id } })
    return "Entry removed"
  })
}
