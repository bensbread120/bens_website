// "admin" sees everything; "member" (household) only sees the shared sections: meals and chores
export const ROLES = ["admin", "member"] as const
export type Role = (typeof ROLES)[number]

export function isRole(value: unknown): value is Role {
  return ROLES.includes(value as Role)
}

// What a role can reach: admin pages need "admin", shared pages accept either role
export function canAccess(role: Role | null | undefined, required: Role): boolean {
  if (!role) return false
  return required === "member" || role === "admin"
}
