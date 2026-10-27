import { saveSettings, syncUp } from "@/actions/budget"
import ActionButton from "@/components/ActionButton"
import ActionForm from "@/components/ActionForm"
import ImportTransactionsForm from "@/components/budget/ImportTransactionsForm"
import { Card } from "@/components/Card"
import { centsToInput, fmtMoney } from "@/lib/budget/money"
import { getBudgetSettings, upAccountOptions } from "@/lib/budget/service"
import { db } from "@/lib/db"
import { requireAdminPage } from "@/lib/session"
import { getAthleteTimezone } from "@/lib/training/profile"
import { upEnabled } from "@/lib/up"

// Importing a year of transactions can take a while
export const maxDuration = 120

const input = "w-full rounded-md border border-gray-300 px-3 py-2 text-sm"

export default async function BudgetSettingsPage() {
  await requireAdminPage()
  const [settings, accounts, lastSync, timezone, transactions] = await Promise.all([
    getBudgetSettings(),
    upAccountOptions(),
    db.upAccount.aggregate({ _max: { syncedAt: true } }),
    getAthleteTimezone(),
    db.upTransaction.count(),
  ])
  const syncedAt = lastSync._max.syncedAt

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card title="Pay">
        <ActionForm action={saveSettings} submitLabel="Save" pendingLabel="Saving…" className="space-y-4">
          <label className="block text-sm">
            <span className="text-gray-700">Weekly take-home pay</span>
            <input name="weeklyPay" inputMode="decimal" required defaultValue={centsToInput(settings.weeklyPayCents || null)} placeholder="$" className={input} />
            <span className="text-xs text-gray-500">After tax. If you&apos;re paid fortnightly, halve it.</span>
          </label>
        </ActionForm>
      </Card>

      <Card
        title="Up"
        action={upEnabled() ? <ActionButton action={syncUp} args={[]}>Sync now</ActionButton> : undefined}
      >
        {upEnabled() ? (
          <>
            <p className="mb-3 text-sm text-gray-600">
              Balances and transactions sync daily. Transactions are stored with just their date, description, amount,
              category and account; never messages, notes, card or customer details.
              {syncedAt && ` Last synced ${syncedAt.toLocaleString("en-AU", { timeZone: timezone })}.`}
            </p>
            {accounts.length === 0 ? (
              <p className="text-sm text-gray-600">No accounts yet. Sync to load them.</p>
            ) : (
              <ul className="divide-y divide-gray-100 text-sm">
                {accounts.map((a) => (
                  <li key={a.id} className="flex justify-between gap-4 py-2">
                    <span>
                      <span className="text-gray-900">{a.name}</span>
                      {a.joint && <span className="ml-2 text-xs text-gray-500">2Up</span>}
                    </span>
                    <span className="text-gray-600">
                      {fmtMoney(a.balanceCents, { exact: true })}
                      <span className="ml-2 text-xs text-gray-500">{a.linkedTo ? `→ ${a.linkedTo}` : "not linked"}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-4 border-t border-gray-100 pt-4">
              <p className="mb-2 text-sm text-gray-600">
                {transactions ? `${transactions.toLocaleString("en-AU")} transactions stored.` : "No transactions imported yet."} Re-import to
                pick up older re-categorisations.
              </p>
              <ImportTransactionsForm />
            </div>
          </>
        ) : (
          <div className="space-y-2 text-sm text-gray-600">
            <p>Not connected. To pull balances from Up automatically:</p>
            <ol className="list-decimal space-y-1 pl-5">
              <li>Get a personal access token at api.up.com.au (it&apos;s read-only).</li>
              <li>Add it as <code>UP_API_TOKEN</code> in Vercel and your local <code>.env</code>, then redeploy.</li>
            </ol>
            <p>Until then, every balance can be entered by hand.</p>
          </div>
        )}
      </Card>
    </div>
  )
}
