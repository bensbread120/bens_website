"use client"

import { useOptimistic, useTransition } from "react"
import { toast } from "sonner"
import { completeChore, skipChore, undoCompletion } from "@/actions/chores"
import type { ActionResult } from "@/lib/action"
import type { ChoreItemView } from "@/lib/chores/format"

type Closed = "done" | "skipped" | null

// A chore on the calendar: ticks and skips show straight away and save in the background
export default function ChoreItem({ item }: { item: ChoreItemView }) {
  const [closed, setClosed] = useOptimistic<Closed>(item.status === "done" || item.status === "skipped" ? item.status : null)
  const [pending, startTransition] = useTransition()

  function save(next: Closed, action: () => Promise<ActionResult>) {
    startTransition(async () => {
      setClosed(next)
      const result = await action()
      if (result && !result.ok) toast.error(result.message)
    })
  }

  const toggle = () =>
    closed && item.date
      ? save(null, () => undoCompletion(item.choreId, item.date!))
      : save("done", () => completeChore(item.choreId, item.date))

  return (
    <li className={`flex items-start gap-3 py-2 first:pt-0 last:pb-0 ${pending ? "opacity-60" : ""}`}>
      <button
        type="button"
        role="checkbox"
        aria-checked={closed === "done" ? true : closed === "skipped" ? "mixed" : false}
        aria-label={item.title}
        title={item.expected ? "Comes up once the one before is done" : closed ? "Undo" : "Mark as done"}
        disabled={pending || item.expected}
        onClick={toggle}
        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border text-xs transition disabled:cursor-not-allowed ${
          closed === "done"
            ? "border-emerald-600 bg-emerald-600 text-white"
            : closed === "skipped"
              ? "border-gray-300 bg-gray-100 text-gray-500"
              : item.expected
                ? "border-dashed border-gray-300 bg-white"
                : "border-gray-400 bg-white hover:border-gray-800"
        }`}
      >
        {closed === "done" ? "✓" : closed === "skipped" ? "–" : ""}
      </button>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className={closed ? "text-gray-500 line-through" : item.expected ? "text-gray-500" : "font-medium text-gray-900"}>
            {item.title}
          </span>
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${item.badge.style}`}>{item.badge.name}</span>
          {!closed && item.status === "overdue" && <Chip className="bg-red-100 text-red-800">Overdue</Chip>}
          {!closed && item.status === "missed" && <Chip className="bg-gray-100 text-gray-600">Missed</Chip>}
          {item.expected && <Chip className="bg-gray-100 text-gray-600">Expected</Chip>}
        </div>
        <p className="text-xs text-gray-500">{item.detail}</p>
        {item.notes && <p className="mt-0.5 whitespace-pre-line text-xs text-gray-600">{item.notes}</p>}
      </div>

      {item.canSkip && !closed && (
        <button
          type="button"
          disabled={pending}
          title="Not doing this one"
          onClick={() => save("skipped", () => skipChore(item.choreId, item.date))}
          className="shrink-0 rounded px-1.5 py-0.5 text-xs text-gray-500 hover:bg-gray-100 hover:text-gray-900 disabled:opacity-50"
        >
          Skip
        </button>
      )}
    </li>
  )
}

function Chip({ className, children }: { className: string; children: React.ReactNode }) {
  return <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${className}`}>{children}</span>
}
