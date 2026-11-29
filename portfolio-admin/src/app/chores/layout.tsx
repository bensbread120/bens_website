import SectionNav from "@/components/SectionNav"
import { requireMemberPage } from "@/lib/session"

// Everything under /chores is private, shared with household members
export default async function ChoresLayout({ children }: { children: React.ReactNode }) {
  await requireMemberPage()

  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <SectionNav
        items={[
          { name: "This week", path: "/chores" },
          { name: "All chores", path: "/chores/list" },
        ]}
      />
      {children}
    </div>
  )
}
