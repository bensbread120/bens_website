import { getServerSession } from "next-auth"
import { redirect } from "next/navigation"
import { authOptions } from "@/lib/auth"
import { canAccess, type Role } from "@/lib/roles"

export async function getRole(): Promise<Role | null> {
  const session = await getServerSession(authOptions)
  return session?.user?.role ?? null
}

// For pages: send signed-out visitors to the login page, and members to the section they can use
export async function requireAdminPage() {
  return requirePage("admin")
}

// For pages shared with the household (meals, chores)
export async function requireMemberPage() {
  return requirePage("member")
}

async function requirePage(required: Role) {
  const session = await getServerSession(authOptions)
  if (!session) redirect("/login")
  if (!canAccess(session.user?.role, required)) redirect(session.user?.role ? "/meals" : "/login")
  return session
}

// For server actions, which are callable directly and need their own check
export async function requireAdmin() {
  return requireRole("admin")
}

export async function requireRole(required: Role) {
  const session = await getServerSession(authOptions)
  if (!session || !canAccess(session.user?.role, required)) throw new Error("Unauthorized")
  return session
}
