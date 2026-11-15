"use client"

import { useOptimistic, useRef, useTransition } from "react"
import { toast } from "sonner"
import { addListItem, addRegularToList, removeListItem, setAlreadyHave, setShopping, toggleListItem } from "@/actions/meals"
import ActionButton from "@/components/ActionButton"
import type { ActionResult } from "@/lib/action"
import { CATEGORIES, itemKey, sortLines } from "@/lib/meals/shopping"
import { daysBetween, type ISODate } from "@/lib/training/dates"

export type ListItemView = {
  id: string
  name: string
  quantity: string
  category: string
  usedIn: string[]
  pantry: boolean
  source: string
  checked: boolean
  alreadyHave: boolean
  lastPurchased: ISODate | null
}

// preview: draft week, list computed from the plan
// checking: confirmed, crossing off what's already in the cupboard (no purchases recorded)
// shopping: in the shop, ticks record purchases
export type ListMode = "preview" | "checking" | "shopping"

type Suggestion = { id: string; name: string; category: string; quantity: string; lastPurchased: ISODate | null }

type Props = {
  weekStart: ISODate
  today: ISODate
  items: ListItemView[]
  mode: ListMode
  suggestions: Suggestion[]
  // Every known grocery item, for autocomplete and to file new rows under the right aisle straight away
  knownItems: { name: string; category: string }[]
}

type Change =
  | { type: "add"; item: ListItemView; suggestionId?: string }
  | { type: "remove"; id: string }
  | { type: "patch"; id: string; patch: Partial<ListItemView> }

// Rows added on this device but not saved yet
const PENDING = "pending-"

export default function ShoppingList({ weekStart, today, items, mode, suggestions, knownItems }: Props) {
  // Every change shows at once and saves in the background; the server's copy replaces it when the save lands
  const [state, apply] = useOptimistic({ items, suggestions }, (current, change: Change) => {
    switch (change.type) {
      case "add":
        return {
          items: sortLines([...current.items, change.item]),
          suggestions: current.suggestions.filter((s) => s.id !== change.suggestionId),
        }
      case "remove":
        return { ...current, items: current.items.filter((i) => i.id !== change.id) }
      case "patch":
        return { ...current, items: current.items.map((i) => (i.id === change.id ? { ...i, ...change.patch } : i)) }
    }
  })
  const [, startTransition] = useTransition()
  const nameInput = useRef<HTMLInputElement>(null)
  const categories = new Map(knownItems.map((i) => [itemKey(i.name), i.category]))

  function save(change: Change, action: () => Promise<ActionResult>, failure?: string) {
    startTransition(async () => {
      apply(change)
      const result = await action()
      if (result && !result.ok) toast.error(failure ? `${failure}: ${result.message}` : result.message)
    })
  }

  function add(name: string, quantity: string, suggestionId?: string) {
    const trimmed = name.trim().replace(/\s+/g, " ")
    if (!trimmed) return false
    const key = itemKey(trimmed)
    const existing = state.items.find((i) => itemKey(i.name) === key)
    if (existing) {
      toast.error(`${existing.name} is already on the list`)
      return false
    }
    const item: ListItemView = {
      id: `${PENDING}${key}`,
      name: trimmed,
      quantity: quantity.trim(),
      category: categories.get(key) ?? "Other",
      usedIn: [],
      pantry: false,
      source: "extra",
      checked: false,
      alreadyHave: false,
      lastPurchased: null,
    }
    save(
      { type: "add", item, suggestionId },
      () => (suggestionId ? addRegularToList(weekStart, suggestionId) : addListItem(weekStart, trimmed, quantity)),
      `Couldn't add ${trimmed}`
    )
    return true
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    if (add(String(data.get("name") ?? ""), String(data.get("quantity") ?? ""))) {
      form.reset()
      nameInput.current?.focus()
    }
  }

  const actions: RowActions = {
    toggleBought: (item) =>
      save({ type: "patch", id: item.id, patch: { checked: !item.checked, alreadyHave: false } }, () =>
        toggleListItem(item.id, !item.checked)
      ),
    toggleHave: (item) =>
      save({ type: "patch", id: item.id, patch: { alreadyHave: !item.alreadyHave } }, () =>
        setAlreadyHave(item.id, !item.alreadyHave)
      ),
    remove: (item) => save({ type: "remove", id: item.id }, () => removeListItem(item.id), `Couldn't remove ${item.name}`),
  }

  const all = state.items
  const have = mode === "preview" ? [] : all.filter((i) => i.alreadyHave)
  const needed = all.filter((i) => mode === "preview" || !i.alreadyHave)
  // Once shopping, anything left from the pantry check is needed, so it goes in its aisle
  const pantry = mode === "shopping" ? [] : needed.filter((i) => i.pantry)
  const toBuy = mode === "shopping" ? needed : needed.filter((i) => !i.pantry)
  const groups = CATEGORIES.map((category) => ({ category, items: toBuy.filter((i) => i.category === category) })).filter(
    (g) => g.items.length > 0
  )
  const rowProps = { today, mode, actions }

  return (
    <div className="space-y-6">
      {mode === "checking" && (
        <div className="rounded-md bg-sky-50 p-3 text-sm text-sky-950">
          <p>
            Go through the list and mark anything you <strong>already have</strong>. Nothing is recorded as bought until you start
            shopping.
          </p>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <span>
              {needed.length} to buy{have.length > 0 && ` · ${have.length} already have`}
            </span>
            <ActionButton action={setShopping} args={[weekStart, true]} announce={false} className="bg-black text-white hover:bg-gray-800">
              Start shopping →
            </ActionButton>
          </div>
        </div>
      )}

      {mode === "shopping" && all.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-gray-600">
          <span>
            {needed.filter((i) => i.checked).length} of {needed.length} bought
          </span>
          <ActionButton action={setShopping} args={[weekStart, false]} announce={false} className="text-gray-500 hover:text-gray-900">
            ← Back to checking
          </ActionButton>
        </div>
      )}

      {groups.map((group) => (
        <section key={group.category}>
          <h3 className="mb-1 text-sm font-semibold uppercase tracking-wide text-gray-500">{group.category}</h3>
          <ul className="divide-y divide-gray-100">
            {group.items.map((item) => (
              <Row key={item.id} item={item} {...rowProps} />
            ))}
          </ul>
        </section>
      ))}

      {pantry.length > 0 && (
        <section>
          <h3 className="mb-1 text-sm font-semibold uppercase tracking-wide text-gray-500">Check the pantry</h3>
          <p className="mb-1 text-xs text-gray-500">
            {mode === "preview" ? "Usually in stock." : "Usually in stock. Anything you don't mark as had goes on the list to buy."}
          </p>
          <ul className="divide-y divide-gray-100">
            {pantry.map((item) => (
              <Row key={item.id} item={item} {...rowProps} />
            ))}
          </ul>
        </section>
      )}

      {all.length === 0 && <p className="text-sm text-gray-600">Nothing on the list yet.</p>}

      {have.length > 0 && (
        <details open={mode === "checking"} className="group">
          <summary className="cursor-pointer text-sm font-semibold uppercase tracking-wide text-gray-500">
            Already have ({have.length})
          </summary>
          <ul className="mt-1 divide-y divide-gray-100">
            {have.map((item) => (
              <Row key={item.id} item={item} {...rowProps} />
            ))}
          </ul>
        </details>
      )}

      {state.suggestions.length > 0 && (
        <section>
          <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-gray-500">Anything else?</h3>
          <div className="flex flex-wrap gap-2">
            {state.suggestions.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => add(s.name, s.quantity, s.id)}
                className="rounded-full border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-800 hover:bg-gray-50"
              >
                + {s.name}
                <span className="ml-1 font-normal text-gray-500">{s.lastPurchased ? `· ${ago(s.lastPurchased, today)}` : "· never bought"}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-1 text-sm">
          <span className="text-gray-700">Add an item</span>
          <input
            ref={nameInput}
            name="name"
            list="grocery-items"
            required
            autoComplete="off"
            className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
          />
        </label>
        <label className="w-28 text-sm">
          <span className="text-gray-700">How much</span>
          <input name="quantity" autoComplete="off" className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm" />
        </label>
        <button type="submit" className="rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-900 hover:bg-gray-50">
          Add
        </button>
        <datalist id="grocery-items">
          {knownItems.map((i) => (
            <option key={i.name} value={i.name} />
          ))}
        </datalist>
      </form>
    </div>
  )
}

type RowActions = {
  toggleBought: (item: ListItemView) => void
  toggleHave: (item: ListItemView) => void
  remove: (item: ListItemView) => void
}

function Row({ item, today, mode, actions }: { item: ListItemView; today: ISODate; mode: ListMode; actions: RowActions }) {
  const pending = item.id.startsWith(PENDING) || item.id.startsWith("preview-")
  const saving = item.id.startsWith(PENDING)
  const muted = item.checked || item.alreadyHave
  // Hand-added extras are removed rather than marked as had
  const canHave = mode !== "preview" && item.source !== "extra" && !item.checked && !pending

  return (
    <li className={`flex items-start gap-3 py-2 ${saving ? "opacity-60" : ""}`}>
      {mode === "shopping" && !item.alreadyHave && (
        <input
          type="checkbox"
          checked={item.checked}
          disabled={pending}
          onChange={() => actions.toggleBought(item)}
          aria-label={`Bought ${item.name}`}
          className="mt-1 h-5 w-5 shrink-0 accent-gray-900"
        />
      )}
      <div className={`min-w-0 flex-1 ${muted ? "text-gray-400 line-through" : ""}`}>
        <div>
          <span className="font-medium">{item.name}</span>
          {item.quantity && <span className="ml-2 text-sm">{item.quantity}</span>}
        </div>
        <div className="text-xs text-gray-500 no-underline">
          {[
            item.usedIn.join(", "),
            mode === "checking" && item.checked ? "bought" : null,
            item.lastPurchased ? `last bought ${ago(item.lastPurchased, today)}` : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </div>
      </div>
      {canHave && (mode === "checking" || item.alreadyHave) && (
        <button
          type="button"
          onClick={() => actions.toggleHave(item)}
          aria-label={item.alreadyHave ? `Need ${item.name} after all` : `Already have ${item.name}`}
          className={`shrink-0 rounded-full border px-3 py-1 text-sm font-medium transition ${
            item.alreadyHave ? "border-gray-300 bg-white text-gray-600 hover:bg-gray-50" : "border-sky-300 bg-sky-50 text-sky-900 hover:bg-sky-100"
          }`}
        >
          {item.alreadyHave ? "Need it" : "Have it"}
        </button>
      )}
      {item.source === "extra" && (
        <button
          type="button"
          disabled={pending}
          onClick={() => actions.remove(item)}
          title={`Remove ${item.name}`}
          aria-label={`Remove ${item.name}`}
          className="shrink-0 rounded-md px-3 py-1.5 text-sm text-gray-400 hover:text-red-600 disabled:opacity-50"
        >
          ✕
        </button>
      )}
    </li>
  )
}

function ago(date: ISODate, today: ISODate) {
  const days = daysBetween(date, today)
  if (days <= 0) return "today"
  if (days === 1) return "yesterday"
  if (days < 14) return `${days} days ago`
  return `${Math.round(days / 7)} weeks ago`
}
