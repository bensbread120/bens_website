import { Card } from "@/components/Card"
import RecipeForm from "@/components/meals/RecipeForm"
import { db } from "@/lib/db"
import { requireMemberPage } from "@/lib/session"

export default async function NewRecipePage() {
  await requireMemberPage()
  const items = await db.groceryItem.findMany({ select: { name: true, category: true }, orderBy: { name: "asc" } })

  return (
    <Card title="New recipe">
      <RecipeForm items={items} />
    </Card>
  )
}
