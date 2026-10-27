import { importUpTransactions } from "@/actions/budget"
import ActionForm from "@/components/ActionForm"

// Re-imports replace what's stored for the period, so running it twice is harmless
export default function ImportTransactionsForm() {
  return (
    <ActionForm action={importUpTransactions} submitLabel="Import" pendingLabel="Importing…" variant="secondary" className="flex items-end gap-3">
      <label className="block text-sm">
        <span className="text-gray-700">Months of transactions</span>
        <select name="months" defaultValue="12" className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm">
          {[3, 6, 12, 24].map((n) => (
            <option key={n} value={n}>{n}</option>
          ))}
        </select>
      </label>
    </ActionForm>
  )
}
