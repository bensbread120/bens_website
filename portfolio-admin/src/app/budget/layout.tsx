import SectionNav from "@/components/SectionNav"
import { requireAdminPage } from "@/lib/session"

// Everything under /budget is private and admin-only (not shared with household members)
export default async function BudgetLayout({ children }: { children: React.ReactNode }) {
  await requireAdminPage()

  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      <SectionNav
        items={[
          { name: "This week", path: "/budget" },
          { name: "Buckets", path: "/budget/buckets" },
          { name: "Spending", path: "/budget/spending" },
          { name: "Settings", path: "/budget/settings" },
        ]}
      />
      {children}
    </div>
  )
}
