import { deleteChore, saveName, setChoreActive, undoCompletion } from "@/actions/chores"
import ActionButton from "@/components/ActionButton"
import ActionForm from "@/components/ActionForm"
import { Card } from "@/components/Card"
import ChoreForm from "@/components/chores/ChoreForm"
import { badgeFor, dayDate, nextText, sharedLabel } from "@/lib/chores/format"
import { describeRepeat, nextDue } from "@/lib/chores/schedule"
import { getHousehold, loadChores, type ChoreWithSchedule, type Person } from "@/lib/chores/service"
import { db } from "@/lib/db"
import { requireMemberPage } from "@/lib/session"
import { addDays, todayInZone, type ISODate } from "@/lib/training/dates"
import { getAthleteTimezone } from "@/lib/training/profile"

const input = "w-full rounded-md border border-gray-300 px-3 py-2 text-sm"

export default async function AllChoresPage() {
  const session = await requireMemberPage()
  const timezone = await getAthleteTimezone()
  const today = todayInZone(timezone)
  const [people, chores, archived, users] = await Promise.all([
    getHousehold(),
    loadChores(timezone),
    db.chore.findMany({ where: { active: false }, orderBy: { title: "asc" }, select: { id: true, title: true } }),
    db.user.findMany({ select: { id: true, email: true, name: true }, orderBy: { email: "asc" } }),
  ])

  const isOnce = (c: ChoreWithSchedule) => c.schedule.repeatUnit === "once"
  const finished = (c: ChoreWithSchedule) => isOnce(c) && c.schedule.completions.length > 0
  // Overdue first, then soonest due; one-offs for whenever go last
  const dueOrder = (c: ChoreWithSchedule) => nextDue(c.schedule, today) ?? "9999-12-31"
  const bySoonest = (a: ChoreWithSchedule, b: ChoreWithSchedule) => dueOrder(a).localeCompare(dueOrder(b)) || a.title.localeCompare(b.title)

  const repeating = chores.filter((c) => !isOnce(c)).sort(bySoonest)
  const oneOffs = chores.filter((c) => isOnce(c) && !finished(c)).sort(bySoonest)
  // Done in the last 30 days, newest first
  const recentlyDone = chores
    .filter(finished)
    .map((chore) => {
      const completion = chore.schedule.completions[0]
      const by = people.find((p) => p.id === completion.doneById)
      return { chore, completion, doneOn: todayInZone(timezone, completion.doneAt), by: by ? ` by ${by.name}` : "" }
    })
    .filter(({ doneOn }) => doneOn >= addDays(today, -30))
    .sort((a, b) => b.completion.doneAt.getTime() - a.completion.doneAt.getTime())

  const rowProps = { people, today, timezone }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-6">
        <Card title={`Repeating (${repeating.length})`}>
          {repeating.length === 0 ? (
            <p className="text-sm text-gray-600">Nothing repeating yet.</p>
          ) : (
            <ul className="divide-y divide-gray-100">
              {repeating.map((chore) => (
                <ChoreRow key={chore.id} chore={chore} {...rowProps} />
              ))}
            </ul>
          )}
        </Card>

        <Card title={`One-offs to do (${oneOffs.length})`}>
          {oneOffs.length === 0 ? (
            <p className="text-sm text-gray-600">No one-off jobs waiting.</p>
          ) : (
            <ul className="divide-y divide-gray-100">
              {oneOffs.map((chore) => (
                <ChoreRow key={chore.id} chore={chore} {...rowProps} />
              ))}
            </ul>
          )}
        </Card>

        {recentlyDone.length > 0 && (
          <Card title="Recently done">
            <ul className="divide-y divide-gray-100 text-sm">
              {recentlyDone.map(({ chore, completion, doneOn, by }) => (
                <li key={chore.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                  <span>
                    <span className="text-gray-900">{chore.title}</span>
                    <span className="ml-2 text-gray-500">
                      Done {dayDate(doneOn)}
                      {by}
                    </span>
                  </span>
                  <span className="flex gap-2">
                    <ActionButton action={undoCompletion} args={[chore.id, completion.date]}>
                      Not done
                    </ActionButton>
                    <ActionButton action={setChoreActive} args={[chore.id, false]} className="text-gray-600 hover:text-gray-900">
                      Archive
                    </ActionButton>
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        )}

        {archived.length > 0 && (
          <Card title="Archived">
            <ul className="divide-y divide-gray-100 text-sm">
              {archived.map((chore) => (
                <li key={chore.id} className="flex items-center justify-between gap-3 py-2">
                  <span className="text-gray-700">{chore.title}</span>
                  <ActionButton action={setChoreActive} args={[chore.id, true]}>
                    Restore
                  </ActionButton>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>

      <div className="space-y-6">
        <Card title="Add a chore">
          <ChoreForm people={people} sharedLabel={sharedLabel(people)} defaultDate={today} />
        </Card>

        <Card title="Names">
          <p className="mb-3 text-sm text-gray-600">What the chore lists call each of you.</p>
          <div className="space-y-3">
            {users.map((user) => (
              <ActionForm key={user.id} action={saveName} submitLabel="Save" variant="secondary" className="flex items-end gap-2">
                <input type="hidden" name="userId" value={user.id} />
                <label className="min-w-0 flex-1 text-sm">
                  <span className="block truncate text-gray-700">
                    {user.email}
                    {user.id === session.user?.id && " (you)"}
                  </span>
                  <input name="name" maxLength={40} defaultValue={user.name ?? ""} placeholder={user.email.split("@")[0]} className={input} />
                </label>
              </ActionForm>
            ))}
          </div>
          {users.length === 1 && (
            <p className="mt-3 text-xs text-gray-500">
              To share chores, give your partner a household login with <code>script/create-Member.ts</code>.
            </p>
          )}
        </Card>
      </div>
    </div>
  )
}

function ChoreRow({ chore, people, today, timezone }: { chore: ChoreWithSchedule; people: Person[]; today: ISODate; timezone: string }) {
  const badge = badgeFor(people, chore.assigneeId)
  const next = nextText(chore, today, timezone)
  const { schedule } = chore

  return (
    <li className="py-2">
      <details>
        <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-gray-900">{chore.title}</span>
            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${badge.style}`}>{badge.name}</span>
            <span className="text-sm text-gray-500">{describeRepeat(schedule)}</span>
          </span>
          <span className={`text-sm ${next.overdue ? "font-medium text-red-700" : "text-gray-500"}`}>{next.text}</span>
        </summary>
        <div className="mt-3 space-y-3 rounded-lg bg-gray-50 p-3">
          <ChoreForm
            chore={{
              id: chore.id,
              title: chore.title,
              notes: chore.notes,
              assigneeId: chore.assigneeId,
              repeatUnit: schedule.repeatUnit,
              repeatEvery: schedule.repeatEvery,
              repeatFrom: schedule.repeatFrom,
              startDate: schedule.startDate,
            }}
            people={people}
            sharedLabel={sharedLabel(people)}
          />
          <div className="flex flex-wrap gap-2">
            <ActionButton action={setChoreActive} args={[chore.id, false]}>
              Archive
            </ActionButton>
            {schedule.completions.length === 0 && (
              <ActionButton action={deleteChore} args={[chore.id]} className="text-red-600 hover:text-red-800">
                Delete
              </ActionButton>
            )}
          </div>
        </div>
      </details>
    </li>
  )
}
