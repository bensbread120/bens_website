import Link from "next/link"
import { setBucketActive } from "@/actions/budget"
import ActionButton from "@/components/ActionButton"
import BucketForm from "@/components/budget/BucketForm"
import StatusPill from "@/components/budget/StatusPill"
import { Card } from "@/components/Card"
import { db } from "@/lib/db"
import { fmtMoney } from "@/lib/budget/money"
import { BUCKET_KINDS, KIND_LABELS } from "@/lib/budget/plan"
import { loadBudget, upAccountOptions } from "@/lib/budget/service"
import { requireAdminPage } from "@/lib/session"

export default async function BucketsPage() {
  await requireAdminPage()
  const [{ planned }, archived, upAccounts] = await Promise.all([
    loadBudget(),
    db.budgetBucket.findMany({ where: { active: false }, orderBy: { name: "asc" } }),
    upAccountOptions(),
  ])

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_26rem]">
      <div className="space-y-6">
        {planned.length === 0 && (
          <Card title="Buckets">
            <p className="text-sm text-gray-600">No buckets yet. Add one for each saver account.</p>
          </Card>
        )}
        {BUCKET_KINDS.map((kind) => {
          const ofKind = planned.filter((p) => p.bucket.kind === kind)
          if (ofKind.length === 0) return null
          return (
            <Card key={kind} title={KIND_LABELS[kind]}>
              <ul className="divide-y divide-gray-100">
                {ofKind.map(({ bucket, plan, balance }) => (
                  <li key={bucket.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div>
                      <Link href={`/budget/buckets/${bucket.id}`} className="font-medium text-gray-900 hover:underline">
                        {bucket.name}
                      </Link>
                      <div className="text-xs text-gray-500">
                        {[
                          bucket.upAccount ? `Up: ${bucket.upAccount.name}` : "Entered by hand",
                          bucket.sharePercent < 100 ? `shared, your ${bucket.sharePercent}%` : null,
                          kind === "bills" ? `${bucket.expenses.length} bill${bucket.expenses.length === 1 ? "" : "s"}` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 text-sm">
                      <span className="text-gray-600">{balance ? fmtMoney(balance.balanceCents) : "—"}</span>
                      <StatusPill status={plan.status} />
                      <span className="w-16 text-right font-medium text-gray-900">{fmtMoney(plan.weeklyCents)}/wk</span>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          )
        })}

        {archived.length > 0 && (
          <Card title="Archived">
            <ul className="divide-y divide-gray-100 text-sm">
              {archived.map((bucket) => (
                <li key={bucket.id} className="flex items-center justify-between gap-3 py-2">
                  <Link href={`/budget/buckets/${bucket.id}`} className="text-gray-700 hover:underline">{bucket.name}</Link>
                  <ActionButton action={setBucketActive} args={[bucket.id, true]}>Restore</ActionButton>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>

      <Card title="Add a bucket">
        <BucketForm upAccounts={upAccounts} />
      </Card>
    </div>
  )
}
