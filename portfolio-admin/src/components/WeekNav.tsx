import Link from "next/link"
import { addDays, type ISODate } from "@/lib/training/dates"
import { longDate } from "@/lib/training/format"

type Props = {
  // Page the links go to; the week is passed as ?week=YYYY-MM-DD
  path: string
  weekStart: ISODate
  // Other search params to keep, e.g. a filter
  query?: Record<string, string>
}

// "← Previous week · Week of … · Next week →" heading for the week-by-week pages
export default function WeekNav({ path, weekStart, query = {} }: Props) {
  const href = (week: ISODate) => `${path}?${new URLSearchParams({ week, ...query })}`
  const link = "rounded-full bg-black/30 px-4 py-1.5 text-sm hover:bg-black/50"

  return (
    <div className="flex flex-wrap items-center justify-between gap-4 text-white">
      <Link href={href(addDays(weekStart, -7))} className={link}>
        ← Previous week
      </Link>
      <h1 className="text-2xl font-semibold">Week of {longDate(weekStart)}</h1>
      <Link href={href(addDays(weekStart, 7))} className={link}>
        Next week →
      </Link>
    </div>
  )
}
