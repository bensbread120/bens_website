// Creates a household member: can use /meals and /chores, nothing else (no training, budget or blog admin).
// Usage: MEMBER_EMAIL=... MEMBER_PASSWORD=... npx tsx --env-file=.env script/create-Member.ts
// Running it again for an existing email resets that user's password and makes them a member.
import bcrypt from "bcrypt"
import { db } from "../src/lib/db"

async function main() {
  const email = process.env.MEMBER_EMAIL?.trim()
  const plainPassword = process.env.MEMBER_PASSWORD

  if (!email || !plainPassword) {
    throw new Error("MEMBER_EMAIL and MEMBER_PASSWORD must be set")
  }
  // if (plainPassword.length < 12) {
  //   throw new Error("Use a password of at least 12 characters")
  // }

  const password = await bcrypt.hash(plainPassword, 10)

  const existing = await db.user.findUnique({ where: { email } })
  if (existing?.role === "admin") {
    throw new Error(`${email} is an admin; refusing to downgrade it. Use a different email.`)
  }

  await db.user.upsert({
    where: { email },
    create: { email, password, role: "member" },
    update: { password, role: "member" }
  })

  console.log(existing ? "Member password reset" : "Member user created")
}

main()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(() => db.$disconnect())
