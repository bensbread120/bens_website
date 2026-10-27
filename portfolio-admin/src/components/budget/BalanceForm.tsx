import { recordBalance } from "@/actions/budget"
import ActionForm from "@/components/ActionForm"

type Props = {
  bucketId: string
  today: string
  // Buffers ask what a withdrawal was for, so dips can be traced to a bucket that should have covered them
  askWhy?: boolean
  coverOptions?: { id: string; name: string }[]
  withDate?: boolean
}

const input = "w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm"

export default function BalanceForm({ bucketId, today, askWhy = false, coverOptions = [], withDate = false }: Props) {
  return (
    <ActionForm
      action={recordBalance}
      submitLabel="Update"
      pendingLabel="Saving…"
      variant="secondary"
      className="flex flex-wrap items-end gap-2"
    >
      <input type="hidden" name="bucketId" value={bucketId} />
      <label className="w-32 text-sm">
        <span className="text-gray-700">Balance</span>
        <input name="balance" inputMode="decimal" required placeholder="$" className={input} />
      </label>
      {withDate && (
        <label className="text-sm">
          <span className="text-gray-700">As at</span>
          <input name="date" type="date" max={today} defaultValue={today} className={input} />
        </label>
      )}
      {askWhy && (
        <>
          <label className="min-w-40 flex-1 text-sm">
            <span className="text-gray-700">If you took money out, what for?</span>
            <input name="note" maxLength={200} placeholder="Vet bill" className={input} />
          </label>
          <label className="text-sm">
            <span className="text-gray-700">Should have come from</span>
            <select name="coverBucketId" defaultValue="" className={input}>
              <option value="">Nothing: a real emergency</option>
              {coverOptions.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </label>
        </>
      )}
    </ActionForm>
  )
}
