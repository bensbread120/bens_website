import NextAuth, { type Session } from "next-auth"
import type { JWT } from "next-auth/jwt"
import Credentials from "next-auth/providers/credentials"
import bcrypt from "bcrypt"
import { db } from "@/lib/db"
import { isRole } from "@/lib/roles"

export const authOptions = {
  providers: [
    Credentials({
      credentials: {
        email: {},
        password: {}
      },

      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) {
          return null
        }

        const user = await db.user.findUnique({
          where: { email: credentials.email }
        })

        if (!user) return null

        const valid = await bcrypt.compare(
          credentials.password,
          user.password
        )

        if (!valid) return null

        return {
          id: user.id,
          email: user.email
        }
      }
    })
  ],

  session: { strategy: "jwt" as const },

  callbacks: {
    // Re-read the role on every check, so a demoted or deleted user loses access straight away
    // rather than when their token expires. token.sub is the user id.
    async jwt({ token }: { token: JWT }) {
      const user = token.sub
        ? await db.user.findUnique({ where: { id: token.sub }, select: { role: true } })
        : null
      token.role = isRole(user?.role) ? user.role : null
      return token
    },

    async session({ session, token }: { session: Session; token: JWT }) {
      if (session.user) {
        session.user.role = token.role ?? null
        session.user.id = token.sub ?? null
      }
      return session
    }
  },

  secret: process.env.NEXTAUTH_SECRET
}

export default NextAuth(authOptions)
