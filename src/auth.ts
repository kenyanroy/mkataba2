import NextAuth from "next-auth";
import MicrosoftEntraID from "next-auth/providers/microsoft-entra-id";
import { prisma } from "@/lib/prisma";

// Map Azure AD Security Group Object IDs to CMS application roles.
// All group IDs are supplied via environment variables to avoid hardcoding
// tenant-specific values in source code.
const GROUP_ROLE_MAP: Record<string, string> = {
  [process.env.AD_GROUP_ADMIN!]: "ADMIN",
  [process.env.AD_GROUP_LEGAL!]: "LEGAL",
  [process.env.AD_GROUP_APPROVERS!]: "APPROVER",
  [process.env.AD_GROUP_CONTRIBUTORS!]: "CONTRIBUTOR",
};

function resolveRole(groups: string[]): string {
  // Priority: ADMIN > LEGAL > APPROVER > CONTRIBUTOR > VIEWER
  const priority = ["ADMIN", "LEGAL", "APPROVER", "CONTRIBUTOR", "VIEWER"];
  const mapped = groups
    .map((g) => GROUP_ROLE_MAP[g])
    .filter(Boolean);
  return priority.find((r) => mapped.includes(r)) ?? "VIEWER";
}

export const { handlers, signIn, signOut, auth } = NextAuth({
  providers: [
    MicrosoftEntraID({
      clientId: process.env.AZURE_AD_CLIENT_ID!,
      clientSecret: process.env.AZURE_AD_CLIENT_SECRET!,
      tenantId: process.env.AZURE_AD_TENANT_ID!,
      authorization: {
        params: {
          scope: "openid profile email User.Read GroupMember.Read.All",
        },
      },
    }),
  ],

  callbacks: {
    async signIn({ user, profile }) {
      if (!profile?.oid) return false;

      const groups: string[] = (profile as Record<string, unknown>).groups as string[] ?? [];
      const role = resolveRole(groups);

      await prisma.user.upsert({
        where: { azureOid: profile.oid as string },
        update: {
          email: user.email!,
          displayName: (profile.name as string) ?? user.name ?? "",
          department: (profile as Record<string, unknown>).department as string | undefined,
          jobTitle: (profile as Record<string, unknown>).jobTitle as string | undefined,
          role: role as "VIEWER" | "CONTRIBUTOR" | "APPROVER" | "LEGAL" | "ADMIN",
          lastLoginAt: new Date(),
        },
        create: {
          azureOid: profile.oid as string,
          email: user.email!,
          displayName: (profile.name as string) ?? user.name ?? "",
          department: (profile as Record<string, unknown>).department as string | undefined,
          jobTitle: (profile as Record<string, unknown>).jobTitle as string | undefined,
          role: role as "VIEWER" | "CONTRIBUTOR" | "APPROVER" | "LEGAL" | "ADMIN",
          lastLoginAt: new Date(),
          organizationId: process.env.DEFAULT_ORG_ID!,
        },
      });

      return true;
    },

    async jwt({ token, profile }) {
      if (profile?.oid) {
        token.azureOid = profile.oid;
      }
      return token;
    },

    async session({ session, token }) {
      if (token.azureOid) {
        const dbUser = await prisma.user.findUnique({
          where: { azureOid: token.azureOid as string },
          select: {
            id: true,
            role: true,
            organizationId: true,
            displayName: true,
            department: true,
          },
        });

        if (dbUser) {
          session.user.id = dbUser.id;
          session.user.role = dbUser.role;
          session.user.organizationId = dbUser.organizationId;
          session.user.department = dbUser.department ?? undefined;
        }
      }
      return session;
    },
  },

  pages: {
    signIn: "/auth/signin",
    error: "/auth/error",
  },
});
