import type { DefaultSession, DefaultUser } from "next-auth";
import type { UserRole } from "@prisma/client";

declare module "next-auth" {
  interface Session {
    user: DefaultSession["user"] & {
      id: string;
      role: UserRole;
      organizationId: string;
      department?: string;
    };
  }

  interface User extends DefaultUser {
    role?: UserRole;
    organizationId?: string;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    azureOid?: string;
    role?: UserRole;
    organizationId?: string;
  }
}
