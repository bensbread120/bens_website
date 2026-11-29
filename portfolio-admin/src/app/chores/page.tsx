import Link from "next/link"
import { Card } from "@/components/Card"
import ChoreForm from "@/components/chores/ChoreForm"
import ChoreItem from "@/components/chores/ChoreItem"
import WeekNav from "@/components/WeekNav"
import { itemView, sharedLabel, type ChoreItemView } from "@/lib/chores/format"
import { nextDue, occurrencesBetween } from "@/lib/chores/schedule"
import { getHousehold, loadChores } from "@/lib/chores/service"
import { MEAL_DAY_NAMES, mealWeekStart, weekDates } from "@/lib/meals/week"
import { requireMemberPage } from "@/lib/session"
import { todayInZone } from "@/lib/training/dates"
import { shortDate } from "@/lib/training/format"
import { getAthleteTimezone } from "@/lib/training/profile"

type Props = {
  // who: a user id, to show only their chores (and shared ones)
  searchParams: Promise<{ week?: string; who?: string }>
}

const byTitle = (a: ChoreItemView, b: ChoreItemView) => a.title.localeCompare(b.title)

export default async function ChoreWeekPage({ searchParams }: Props) {
  await requireMemberPage()
  const timezone = await getAthleteTimezone()
  const today = todayInZone(timezone)
  const { week: weekParam, who } = await searchParams
  // Sunday to Saturday, the same weeks as meals
  const weekStart = mealWeekStart(weekParam && /^\d{4}-\d{2}-\d{2}$/.test(weekParam) ? weekParam : today)
  const days = weekDates(weekStart)
  const weekEnd = days[6]

  const [people, chores] = await Promise.all([getHousehold(), loadChores(timezone, { from: weekStart, to: weekEnd })])
  const person = people.find((p) => p.id === who) ?? null
  const shown = chores.filter((c) => !person || c.assigneeId === null || c.assigneeId === person.id)
  const context = { people, timezone }

  const byDay = new Map<string, ChoreItemView[]>(days.map((d) => [d, []]))
  for (const chore of shown) {
    for (const occurrence of occurrencesBetween(chore.schedule, weekStart, weekEnd, today)) {
      byDay.get(occurrence.date)?.push(itemView(chore, occurrence, context))
    }
  }
  const items = [...byDay.values()].flat()
  const done = items.filter((i) => i.status === "done").length
  const total = items.filter((i) => i.status !== "skipped").length

  // This week only: anything still to do from before it started
  const thisWeek = today >= weekStart && today <= weekEnd
  const overdue = thisWeek
    ? shown
        .flatMap((chore) => {
          const due = nextDue(chore.schedule, today)
          return due && due < weekStart
            ? [itemView(chore, { date: due, status: "overdue", completion: null, expected: false }, context, { showDue: true })]
            : []
        })
        .sort(byTitle)
    : []
  const anytime = shown
    .filter((c) => c.active && c.schedule.repeatUnit === "once" && !c.schedule.startDate && c.schedule.completions.length === 0)
    .map((c) => itemView(c, null, context))
    .sort(byTitle)

  const filterHref = (id?: string) => `/chores?${new URLSearchParams({ week: weekStart, ...(id ? { who: id } : {}) })}`
  const pill = (active: boolean) =>
    `rounded-full px-3 py-1 text-sm transition ${active ? "bg-white text-gray-900 shadow" : "bg-black/30 text-gray-100 hover:bg-black/50"}`

  return (
    <div className="space-y-6">
      <WeekNav path="/chores" weekStart={weekStart} query={person ? { who: person.id } : {}} />

      {people.length > 1 && (
        <nav aria-label="Whose chores" className="flex flex-wrap items-center gap-2">
          <Link href={filterHref()} className={pill(!person)}>
            Everyone
          </Link>
          {people.map((p) => (
            <Link key={p.id} href={filterHref(p.id)} className={pill(person?.id === p.id)}>
              {p.name}
            </Link>
          ))}
        </nav>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <Card title="Chores" action={total > 0 && <span className="text-sm text-gray-500">{done} of {total} done</span>}>
          {chores.length === 0 && (
            <p className="mb-4 rounded-md bg-amber-50 p-3 text-sm text-amber-900">
              No chores yet. Add your first one with the form <span className="lg:hidden">below</span>
              <span className="hidden lg:inline">on the right</span>.
            </p>
          )}

          {overdue.length > 0 && (
            <section className="mb-4 rounded-lg bg-red-50 p-3">
              <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-red-800">Overdue from earlier</h3>
              <ul className="divide-y divide-red-100">
                {overdue.map((item) => (
                  <ChoreItem key={item.key} item={item} />
                ))}
              </ul>
            </section>
          )}

          <ol className="divide-y divide-gray-100">
            {days.map((date, i) => {
              const dayItems = byDay.get(date)!.sort(byTitle)
              return (
                <li key={date} className={`grid gap-2 py-3 sm:grid-cols-[8rem_1fr] ${date === today ? "-mx-3 rounded-lg bg-sky-50 px-3" : ""}`}>
                  <div>
                    <div className="font-medium text-gray-900">{MEAL_DAY_NAMES[i]}</div>
                    <div className="text-sm text-gray-500">
                      {shortDate(date)}
                      {date === today && " · today"}
                    </div>
                  </div>
                  {dayItems.length > 0 ? (
                    <ul className="divide-y divide-gray-100">
                      {dayItems.map((item) => (
                        <ChoreItem key={item.key} item={item} />
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-gray-400">Nothing due</p>
                  )}
                </li>
              )
            })}
          </ol>
        </Card>

        <div className="space-y-6">
          <Card title="Anytime">
            {anytime.length > 0 ? (
              <ul className="divide-y divide-gray-100">
                {anytime.map((item) => (
                  <ChoreItem key={item.key} item={item} />
                ))}
              </ul>
            ) : (
              <p className="text-sm text-gray-600">One-off jobs with no date wait here until they&apos;re done.</p>
            )}
          </Card>

          <Card title="Add a chore">
            <ChoreForm people={people} sharedLabel={sharedLabel(people)} defaultDate={weekStart > today ? weekStart : today} />
          </Card>
        </div>
      </div>
    </div>
  )
}
