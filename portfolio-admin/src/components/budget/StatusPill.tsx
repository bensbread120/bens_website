import { STATUS_LABELS, STATUS_STYLES } from "@/lib/budget/format"
import type { BucketStatus } from "@/lib/budget/plan"

export default function StatusPill({ status }: { status: BucketStatus }) {
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLES[status]}`}>{STATUS_LABELS[status]}</span>
}
