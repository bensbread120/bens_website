"use client"

import { useState } from "react"
import { saveBucket } from "@/actions/budget"
import ActionForm from "@/components/ActionForm"
import { centsToInput, fmtMoney } from "@/lib/budget/money"
import { BUCKET_KINDS, KIND_HELP, KIND_LABELS, type BucketKind } from "@/lib/budget/plan"

export type BucketFormValues = {
  id: string
  name: string
  kind: BucketKind
  weeklyCents: number | null
  targetCents: number | null
  targetDate: string | null
  sharePercent: number
  upAccountId: string | null
  notes: string | null
}

export type UpAccountOption = { id: string; name: string; joint: boolean; balanceCents: number; linkedTo: string | null }

const input = "w-full rounded-md border border-gray-300 px-3 py-2 text-sm"

// Shows only the fields the chosen kind uses
export default function BucketForm({ bucket, upAccounts }: { bucket?: BucketFormValues; upAccounts: UpAccountOption[] }) {
  const [kind, setKind] = useState<BucketKind>(bucket?.kind ?? "bills")
  const [shared, setShared] = useState((bucket?.sharePercent ?? 100) < 100)
  const [upAccountId, setUpAccountId] = useState(bucket?.upAccountId ?? "")

  const pickAccount = (id: string) => {
    setUpAccountId(id)
    // 2Up accounts are shared, so suggest a split
    if (upAccounts.find((a) => a.id === id)?.joint) setShared(true)
  }
  const whole = shared ? " (whole account)" : ""

  return (
    <ActionForm action={saveBucket} submitLabel={bucket ? "Save" : "Add bucket"} pendingLabel="Saving…" className="space-y-4">
      {bucket && <input type="hidden" name="id" value={bucket.id} />}

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm">
          <span className="text-gray-700">Name</span>
          <input name="name" required defaultValue={bucket?.name} placeholder="Car" className={input} />
        </label>
        <label className="block text-sm">
          <span className="text-gray-700">Type</span>
          <select name="kind" value={kind} onChange={(e) => setKind(e.target.value as BucketKind)} className={input}>
            {BUCKET_KINDS.map((k) => (
              <option key={k} value={k}>{KIND_LABELS[k]}</option>
            ))}
          </select>
        </label>
      </div>
      <p className="text-xs text-gray-500">{KIND_HELP[kind]}</p>

      {kind === "bills" && (
        <p className="text-sm text-gray-600">After saving, add the bills it covers. The weekly amount is worked out from them.</p>
      )}

      {(kind === "goal" || kind === "buffer") && (
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="text-gray-700">{kind === "goal" ? "Target amount" : "Target balance"}{whole}</span>
            <input name="target" inputMode="decimal" required defaultValue={centsToInput(bucket?.targetCents)} placeholder="$" className={input} />
          </label>
          {kind === "goal" && (
            <label className="block text-sm">
              <span className="text-gray-700">Target date</span>
              <input name="targetDate" type="date" defaultValue={bucket?.targetDate ?? ""} className={input} />
            </label>
          )}
        </div>
      )}

      {kind !== "bills" && (
        <label className="block text-sm">
          <span className="text-gray-700">
            {kind === "spending" ? "Weekly amount" : kind === "buffer" ? "Top-up per week while below target" : "Weekly amount"}
            {whole}
          </span>
          <input name="weekly" inputMode="decimal" required={kind !== "goal"} defaultValue={centsToInput(bucket?.weeklyCents)} placeholder="$" className={input} />
          {kind === "goal" && (
            <span className="text-xs text-gray-500">
              With a target date this is worked out for you; without one, it&apos;s what you put in and the plan shows when you&apos;ll get there.
            </span>
          )}
        </label>
      )}

      <fieldset className="space-y-2 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} />
          <span className="text-gray-700">Shared with my partner</span>
        </label>
        {shared ? (
          <label className="block">
            <span className="text-gray-700">My share of contributions (%)</span>
            <input name="sharePercent" type="number" min={1} max={99} required defaultValue={bucket && bucket.sharePercent < 100 ? bucket.sharePercent : 50} className={input} />
            <span className="text-xs text-gray-500">50 for an even split, or in proportion to your incomes.</span>
          </label>
        ) : (
          <input type="hidden" name="sharePercent" value="100" />
        )}
      </fieldset>

      <label className="block text-sm">
        <span className="text-gray-700">Balance</span>
        <select name="upAccountId" value={upAccountId} onChange={(e) => pickAccount(e.target.value)} className={input}>
          <option value="">Entered by hand (another bank)</option>
          {upAccounts.map((a) => (
            <option key={a.id} value={a.id} disabled={a.linkedTo !== null && a.id !== bucket?.upAccountId}>
              Up: {a.name}{a.joint ? " (2Up)" : ""} · {fmtMoney(a.balanceCents)}
              {a.linkedTo && a.id !== bucket?.upAccountId ? ` · linked to ${a.linkedTo}` : ""}
            </option>
          ))}
        </select>
        {upAccounts.length === 0 && (
          <span className="text-xs text-gray-500">Sync Up on the settings page to link a saver.</span>
        )}
      </label>

      <label className="block text-sm">
        <span className="text-gray-700">Notes</span>
        <textarea name="notes" rows={2} defaultValue={bucket?.notes ?? ""} className={input} />
      </label>
    </ActionForm>
  )
}
