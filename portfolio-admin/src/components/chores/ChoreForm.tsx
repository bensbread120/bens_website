"use client"

import { useState } from "react"
import { saveChore } from "@/actions/chores"
import ActionForm from "@/components/ActionForm"
import type { RepeatFrom, RepeatUnit } from "@/lib/chores/schedule"

export type ChoreFormValues = {
  id: string
  title: string
  notes: string | null
  // null = both of you
  assigneeId: string | null
  repeatUnit: RepeatUnit
  repeatEvery: number
  repeatFrom: RepeatFrom
  startDate: string | null
}

type Props = {
  chore?: ChoreFormValues
  people: { id: string; name: string }[]
  sharedLabel: string
  // New chores: the first due date to suggest
  defaultDate?: string
}

const input = "w-full rounded-md border border-gray-300 px-3 py-2 text-sm"

const UNITS: { value: RepeatUnit; label: string; plural: string }[] = [
  { value: "once", label: "Doesn't repeat", plural: "" },
  { value: "day", label: "Daily", plural: "days" },
  { value: "week", label: "Weekly", plural: "weeks" },
  { value: "month", label: "Monthly", plural: "months" },
]

// Shows only the fields the chosen repeat uses
export default function ChoreForm({ chore, people, sharedLabel, defaultDate }: Props) {
  const [unit, setUnit] = useState<RepeatUnit>(chore?.repeatUnit ?? "week")
  const repeats = unit !== "once"
  const from = chore?.repeatFrom ?? "schedule"

  return (
    <ActionForm
      action={saveChore}
      submitLabel={chore ? "Save" : "Add chore"}
      pendingLabel="Saving…"
      variant={chore ? "secondary" : "primary"}
      className="space-y-3"
    >
      {chore && <input type="hidden" name="id" value={chore.id} />}

      <label className="block text-sm">
        <span className="text-gray-700">Chore</span>
        <input name="title" required maxLength={120} defaultValue={chore?.title} placeholder="Take the bins out" className={input} />
      </label>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          <span className="text-gray-700">Who</span>
          <select name="assignee" defaultValue={chore ? (chore.assigneeId ?? "both") : "both"} className={input}>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
            <option value="both">{sharedLabel}</option>
          </select>
        </label>
        <label className="block text-sm">
          <span className="text-gray-700">Repeats</span>
          <select name="repeatUnit" value={unit} onChange={(e) => setUnit(e.target.value as RepeatUnit)} className={input}>
            {UNITS.map((u) => (
              <option key={u.value} value={u.value}>
                {u.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {repeats && (
          <label className="block text-sm">
            <span className="text-gray-700">Every</span>
            <span className="flex items-center gap-2">
              <input name="repeatEvery" type="number" min={1} max={365} required defaultValue={chore?.repeatEvery ?? 1} className={input} />
              <span className="text-gray-600">{UNITS.find((u) => u.value === unit)?.plural}</span>
            </span>
          </label>
        )}
        <label className="block text-sm">
          <span className="text-gray-700">{repeats ? "First due" : "Due (optional)"}</span>
          <input
            name="startDate"
            type="date"
            required={repeats}
            defaultValue={chore ? (chore.startDate ?? "") : defaultDate}
            className={input}
          />
        </label>
      </div>
      {!repeats && <p className="text-xs text-gray-500">Leave the date blank for a job that can be done whenever.</p>}

      {repeats && (
        <fieldset className="space-y-1 text-sm">
          <legend className="text-gray-700">Count each one from</legend>
          <label className="flex items-start gap-2">
            <input type="radio" name="repeatFrom" value="schedule" defaultChecked={from === "schedule"} className="mt-1" />
            <span>
              The schedule <span className="text-gray-500">(bins every Tuesday, done or not)</span>
            </span>
          </label>
          <label className="flex items-start gap-2">
            <input type="radio" name="repeatFrom" value="done" defaultChecked={from === "done"} className="mt-1" />
            <span>
              When it was last done <span className="text-gray-500">(clean the oven 3 months after last time)</span>
            </span>
          </label>
        </fieldset>
      )}

      <label className="block text-sm">
        <span className="text-gray-700">Notes</span>
        <textarea name="notes" rows={2} maxLength={2000} defaultValue={chore?.notes ?? ""} className={input} />
      </label>
    </ActionForm>
  )
}
