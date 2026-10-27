"use client"

import { useTransition } from "react"
import { toast } from "sonner"
import { setCategoryBucket } from "@/actions/budget"

type Props = {
  categoryId: string
  bucketId: string | null
  buckets: { id: string; name: string }[]
}

// Saves as soon as a bucket is picked, so a long category list doesn't need a button per row
export default function CategoryBucketSelect({ categoryId, bucketId, buckets }: Props) {
  const [pending, startTransition] = useTransition()

  return (
    <select
      aria-label="Bucket that pays for this category"
      defaultValue={bucketId ?? ""}
      disabled={pending}
      className="rounded-md border border-gray-300 px-2 py-1 text-xs disabled:opacity-50"
      onChange={(e) => {
        const value = e.target.value
        startTransition(async () => {
          const result = await setCategoryBucket(categoryId, value)
          if (result && !result.ok) toast.error(result.message)
          else if (result) toast.success(result.message)
        })
      }}
    >
      <option value="">No bucket</option>
      {buckets.map((b) => (
        <option key={b.id} value={b.id}>{b.name}</option>
      ))}
    </select>
  )
}
