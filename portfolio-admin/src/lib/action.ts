import type { Session } from "next-auth"
import { revalidatePath } from "next/cache"
import type { Role } from "@/lib/roles"
import { requireRole } from "@/lib/session"

export type ActionResult = { ok: boolean; message: string } | null

// Wraps a server action: role check (admin unless the section is shared), error-to-message, revalidation
export async function runAction(
  revalidate: string,
  action: (session: Session) => Promise<string>,
  role: Role = "admin"
): Promise<ActionResult> {
  try {
    const session = await requireRole(role)
    const message = await action(session)
    revalidatePath(revalidate, "layout")
    return { ok: true, message }
  } catch (error) {
    console.error(error)
    return { ok: false, message: error instanceof Error ? error.message : "Something went wrong" }
  }
}
