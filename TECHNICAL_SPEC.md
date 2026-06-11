# Contracts Management System — Technical Specification

**Version:** 1.0  
**Date:** 2026-06-11  
**Classification:** Internal Engineering Reference

---

## Table of Contents

1. [System Overview](#1-system-overview)
2. [Architecture Diagram](#2-architecture-diagram)
3. [Tech Stack](#3-tech-stack)
4. [Docker Compose — Multi-Container Orchestration](#4-docker-compose)
5. [Database Schema — Prisma](#5-database-schema)
6. [Microsoft Entra ID (Azure AD) Authentication](#6-microsoft-entra-id-authentication)
7. [Core Modules — API & Frontend Specs](#7-core-modules)
8. [DocuSeal Integration](#8-docuseal-integration)
9. [Security & Compliance](#9-security--compliance)
10. [Implementation Roadmap](#10-implementation-roadmap)
11. [Environment Variables Reference](#11-environment-variables-reference)

---

## 1. System Overview

The **Contracts Management System (CMS)** is a multi-tenant, enterprise-grade web application for authoring, routing, signing, and archiving legal contracts. It runs on a single **DigitalOcean Droplet** (recommended: 4 vCPU / 8 GB RAM / 160 GB SSD) using Docker Compose, with three primary service containers:

| Container | Role |
|-----------|------|
| `web-app` | Next.js 15 App Router — UI + API layer |
| `db` | PostgreSQL 16 — primary relational store |
| `docuseal` | Self-hosted e-signature engine |

All three share an isolated internal Docker bridge network (`cms_net`). Only the `web-app` and `docuseal` expose ports to the host; the database is never publicly reachable.

### Key User Flows

```
[User Browser]
     │  HTTPS (Caddy / Nginx reverse proxy)
     ▼
[web-app :3000]
     │  Prisma/TCP            │  REST/HTTP (internal)
     ▼                        ▼
[db :5432]              [docuseal :3001]
                              │
                         [Shared volume: /data]
```

---

## 2. Architecture Diagram

```
┌─────────────────────────────────────────────────────────────────┐
│                   DigitalOcean Droplet                          │
│                                                                 │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │                 Docker Compose Stack                     │   │
│  │                                                          │   │
│  │  ┌─────────────┐   cms_net   ┌────────────────────────┐ │   │
│  │  │  web-app    │◄──────────►│       docuseal         │ │   │
│  │  │  Next.js 15 │             │  (self-hosted OSS)     │ │   │
│  │  │  :3000      │             │  :3001                 │ │   │
│  │  └──────┬──────┘             └────────────────────────┘ │   │
│  │         │ cms_net                        │               │   │
│  │         ▼                                │               │   │
│  │  ┌─────────────┐                         │               │   │
│  │  │     db      │◄────────────────────────┘               │   │
│  │  │ PostgreSQL  │                                         │   │
│  │  │  :5432      │                                         │   │
│  │  └─────────────┘                                         │   │
│  │                                                          │   │
│  └──────────────────────────────────────────────────────────┘   │
│                                                                 │
│  Caddy / Nginx (host network, ports 80/443)                     │
│  ├── cms.yourdomain.com → web-app:3000                          │
│  └── sign.yourdomain.com → docuseal:3001                        │
└─────────────────────────────────────────────────────────────────┘
         │
         ▼ OIDC / Azure AD SSO
[Microsoft Entra ID Tenant]
```

---

## 3. Tech Stack

| Layer | Technology | Version |
|-------|-----------|---------|
| Frontend Framework | Next.js (App Router) | 15.x |
| UI Library | React | 19.x |
| Language | TypeScript | 5.x |
| Styling | Tailwind CSS + Shadcn UI | latest |
| Charts | Recharts | 2.x |
| ORM | Prisma | 5.x |
| Database | PostgreSQL | 16 |
| Auth | NextAuth.js v5 (Auth.js) + Azure AD OIDC | 5.x |
| E-Signature | DocuSeal (self-hosted) | latest OSS |
| Containerization | Docker + Docker Compose | v2 |
| Reverse Proxy | Caddy (recommended) or Nginx | 2.x |
| Secret Management | `.env` files + DigitalOcean Secrets (prod) | — |

---

## 4. Docker Compose

### `docker-compose.yml`

```yaml
version: "3.9"

networks:
  cms_net:
    driver: bridge
    internal: false   # web-app needs outbound for Azure AD OIDC

volumes:
  db_data:
    driver: local
  docuseal_data:
    driver: local
  contract_pdfs:          # encrypted mount — see §9
    driver: local

services:

  # ─────────────────────────────────────────────
  # 1. Next.js Web Application
  # ─────────────────────────────────────────────
  web-app:
    build:
      context: .
      dockerfile: Dockerfile
      target: production
    container_name: cms_web
    restart: unless-stopped
    ports:
      - "3000:3000"
    environment:
      NODE_ENV: production
      DATABASE_URL: postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@db:5432/${POSTGRES_DB}?schema=public
      NEXTAUTH_URL: ${NEXTAUTH_URL}
      NEXTAUTH_SECRET: ${NEXTAUTH_SECRET}
      AZURE_AD_CLIENT_ID: ${AZURE_AD_CLIENT_ID}
      AZURE_AD_CLIENT_SECRET: ${AZURE_AD_CLIENT_SECRET}
      AZURE_AD_TENANT_ID: ${AZURE_AD_TENANT_ID}
      DOCUSEAL_BASE_URL: http://docuseal:3001
      DOCUSEAL_API_TOKEN: ${DOCUSEAL_API_TOKEN}
      WEBHOOK_SECRET: ${WEBHOOK_SECRET}
      ENCRYPTION_KEY: ${ENCRYPTION_KEY}
    depends_on:
      db:
        condition: service_healthy
      docuseal:
        condition: service_started
    networks:
      - cms_net
    volumes:
      - contract_pdfs:/app/uploads

  # ─────────────────────────────────────────────
  # 2. PostgreSQL Database
  # ─────────────────────────────────────────────
  db:
    image: postgres:16-alpine
    container_name: cms_db
    restart: unless-stopped
    environment:
      POSTGRES_USER: ${POSTGRES_USER}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
      POSTGRES_DB: ${POSTGRES_DB}
    volumes:
      - db_data:/var/lib/postgresql/data
      - ./infra/init-db.sql:/docker-entrypoint-initdb.d/init.sql:ro
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U ${POSTGRES_USER} -d ${POSTGRES_DB}"]
      interval: 10s
      timeout: 5s
      retries: 5
    networks:
      - cms_net
    # NO ports exposed — internal only

  # ─────────────────────────────────────────────
  # 3. DocuSeal E-Signature Engine
  # ─────────────────────────────────────────────
  docuseal:
    image: docuseal/docuseal:latest
    container_name: cms_docuseal
    restart: unless-stopped
    ports:
      - "3001:3000"        # DocuSeal listens on 3000 internally
    environment:
      DATABASE_URL: postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@db:5432/${DOCUSEAL_DB}
      SECRET_KEY_BASE: ${DOCUSEAL_SECRET_KEY_BASE}
      APP_URL: ${DOCUSEAL_APP_URL}
      FORCE_SSL: "false"   # TLS terminated at Caddy
    volumes:
      - docuseal_data:/data
    depends_on:
      db:
        condition: service_healthy
    networks:
      - cms_net
```

### `infra/init-db.sql`

```sql
-- Create separate schema/database for DocuSeal
CREATE DATABASE docuseal_db;
GRANT ALL PRIVILEGES ON DATABASE docuseal_db TO cms_user;
```

### `.env.example`

```env
# ── PostgreSQL ────────────────────────────────
POSTGRES_USER=cms_user
POSTGRES_PASSWORD=CHANGE_ME_STRONG_PASSWORD
POSTGRES_DB=cms_db
DOCUSEAL_DB=docuseal_db

# ── Next.js / Auth.js ─────────────────────────
NEXTAUTH_URL=https://cms.yourdomain.com
NEXTAUTH_SECRET=CHANGE_ME_32_CHAR_RANDOM_STRING

# ── Azure AD (Microsoft Entra ID) ─────────────
AZURE_AD_CLIENT_ID=xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
AZURE_AD_CLIENT_SECRET=your-client-secret
AZURE_AD_TENANT_ID=xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx

# ── DocuSeal ──────────────────────────────────
DOCUSEAL_API_TOKEN=your-docuseal-api-token
DOCUSEAL_APP_URL=https://sign.yourdomain.com
DOCUSEAL_SECRET_KEY_BASE=CHANGE_ME_64_CHAR_RANDOM_STRING

# ── CMS App ───────────────────────────────────
WEBHOOK_SECRET=CHANGE_ME_WEBHOOK_HMAC_SECRET
ENCRYPTION_KEY=CHANGE_ME_32_BYTE_AES_KEY_BASE64
```

### `Dockerfile`

```dockerfile
# ── Stage 1: Dependencies ──────────────────────
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN npm install -g pnpm && pnpm install --frozen-lockfile

# ── Stage 2: Builder ──────────────────────────
FROM node:22-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm install -g pnpm && pnpm build

# ── Stage 3: Production runner ────────────────
FROM node:22-alpine AS production
WORKDIR /app
ENV NODE_ENV=production

RUN addgroup --system --gid 1001 nodejs \
  && adduser --system --uid 1001 nextjs

COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

# Prisma client needs the generated files
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma

USER nextjs
EXPOSE 3000
ENV PORT=3000

CMD ["node", "server.js"]
```

---

## 5. Database Schema

### `prisma/schema.prisma`

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

// ─────────────────────────────────────────────
// ENUMS
// ─────────────────────────────────────────────

enum ContractStatus {
  DRAFT
  IN_REVIEW
  PENDING_APPROVAL
  PENDING_SIGNATURE
  EXECUTED
  EXPIRED
  TERMINATED
  ARCHIVED
}

enum ApprovalStepStatus {
  PENDING
  APPROVED
  REJECTED
  SKIPPED
}

enum ApprovalWorkflowType {
  SEQUENTIAL
  PARALLEL
}

enum AuditAction {
  CONTRACT_CREATED
  CONTRACT_VIEWED
  CONTRACT_EDITED
  CONTRACT_SUBMITTED_FOR_REVIEW
  CONTRACT_APPROVED
  CONTRACT_REJECTED
  CONTRACT_SENT_FOR_SIGNATURE
  CONTRACT_EXECUTED
  CONTRACT_TERMINATED
  CONTRACT_ARCHIVED
  TEMPLATE_CREATED
  TEMPLATE_UPDATED
  USER_LOGIN
  USER_LOGOUT
  ATTACHMENT_UPLOADED
  ATTACHMENT_DELETED
}

enum UserRole {
  VIEWER
  CONTRIBUTOR
  APPROVER
  LEGAL
  ADMIN
}

// ─────────────────────────────────────────────
// ORGANIZATION (Multi-Tenancy)
// ─────────────────────────────────────────────

model Organization {
  id          String   @id @default(uuid()) @db.Uuid
  name        String
  slug        String   @unique
  azureTenant String?  // Azure AD tenant ID for this org
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  users     User[]
  contracts Contract[]
  templates Template[]

  @@map("organizations")
}

// ─────────────────────────────────────────────
// USER
// ─────────────────────────────────────────────

model User {
  id             String   @id @default(uuid()) @db.Uuid
  azureOid       String   @unique  // Azure AD object ID (sub claim)
  email          String   @unique
  displayName    String
  department     String?
  jobTitle       String?
  avatarUrl      String?
  role           UserRole @default(VIEWER)
  isActive       Boolean  @default(true)
  lastLoginAt    DateTime?
  createdAt      DateTime @default(now())
  updatedAt      DateTime @updatedAt

  organizationId String       @db.Uuid
  organization   Organization @relation(fields: [organizationId], references: [id])

  createdContracts    Contract[]       @relation("ContractCreator")
  ownedContracts      Contract[]       @relation("ContractOwner")
  approvalSteps       ApprovalStep[]
  auditLogs           AuditLog[]

  @@index([azureOid])
  @@index([organizationId])
  @@map("users")
}

// ─────────────────────────────────────────────
// TEMPLATE
// ─────────────────────────────────────────────

model Template {
  id          String   @id @default(uuid()) @db.Uuid
  name        String
  description String?
  content     String   // HTML/Markdown with {{variable}} placeholders
  variables   Json     // { "party_name": "string", "effective_date": "date" }
  isActive    Boolean  @default(true)
  version     Int      @default(1)
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  organizationId String       @db.Uuid
  organization   Organization @relation(fields: [organizationId], references: [id])

  contracts  Contract[]

  @@index([organizationId])
  @@map("templates")
}

// ─────────────────────────────────────────────
// CONTRACT
// ─────────────────────────────────────────────

model Contract {
  id                   String         @id @default(uuid()) @db.Uuid
  title                String
  description          String?
  status               ContractStatus @default(DRAFT)
  content              String         // rendered HTML after variable substitution
  variables            Json?          // resolved variable values
  version              Int            @default(1)
  totalValue           Decimal?       @db.Decimal(15, 2)
  currency             String?        @default("USD")
  effectiveDate        DateTime?
  expirationDate       DateTime?
  parties              Json           // [{ name, email, role }]

  // DocuSeal integration
  docusealSubmissionId String?        @unique
  docusealTemplateId   String?
  docusealSigningUrl   String?
  signedPdfPath        String?        // encrypted path on volume

  organizationId String       @db.Uuid
  organization   Organization @relation(fields: [organizationId], references: [id])

  creatorId String @db.Uuid
  creator   User   @relation("ContractCreator", fields: [creatorId], references: [id])

  ownerId String @db.Uuid
  owner   User   @relation("ContractOwner", fields: [ownerId], references: [id])

  templateId String?   @db.Uuid
  template   Template? @relation(fields: [templateId], references: [id])

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  versions         ContractVersion[]
  attachments      Attachment[]
  approvalWorkflow ApprovalWorkflow?
  auditLogs        AuditLog[]

  @@index([organizationId])
  @@index([status])
  @@index([expirationDate])
  @@index([docusealSubmissionId])
  @@map("contracts")
}

// ─────────────────────────────────────────────
// CONTRACT VERSION (Immutable History)
// ─────────────────────────────────────────────

model ContractVersion {
  id         String   @id @default(uuid()) @db.Uuid
  version    Int
  content    String
  variables  Json?
  changedBy  String   // userId
  changeNote String?
  snapshot   Json     // full contract snapshot at this version
  createdAt  DateTime @default(now())

  contractId String   @db.Uuid
  contract   Contract @relation(fields: [contractId], references: [id], onDelete: Cascade)

  @@unique([contractId, version])
  @@index([contractId])
  @@map("contract_versions")
}

// ─────────────────────────────────────────────
// APPROVAL WORKFLOW
// ─────────────────────────────────────────────

model ApprovalWorkflow {
  id           String               @id @default(uuid()) @db.Uuid
  type         ApprovalWorkflowType @default(SEQUENTIAL)
  currentStep  Int                  @default(0)
  completedAt  DateTime?
  createdAt    DateTime             @default(now())
  updatedAt    DateTime             @updatedAt

  contractId String   @unique @db.Uuid
  contract   Contract @relation(fields: [contractId], references: [id], onDelete: Cascade)

  steps ApprovalStep[]

  @@map("approval_workflows")
}

model ApprovalStep {
  id          String             @id @default(uuid()) @db.Uuid
  stepOrder   Int
  label       String             // "Department Manager", "Legal Review", etc.
  status      ApprovalStepStatus @default(PENDING)
  notes       String?
  decidedAt   DateTime?
  emailToken  String?            @unique // one-time token for email quick-approve
  createdAt   DateTime           @default(now())
  updatedAt   DateTime           @updatedAt

  workflowId String           @db.Uuid
  workflow   ApprovalWorkflow @relation(fields: [workflowId], references: [id], onDelete: Cascade)

  approverId String @db.Uuid
  approver   User   @relation(fields: [approverId], references: [id])

  @@index([workflowId])
  @@index([approverId])
  @@index([emailToken])
  @@map("approval_steps")
}

// ─────────────────────────────────────────────
// ATTACHMENT
// ─────────────────────────────────────────────

model Attachment {
  id           String   @id @default(uuid()) @db.Uuid
  filename     String
  mimeType     String
  sizeBytes    Int
  storagePath  String   // encrypted path on Docker volume
  isEncrypted  Boolean  @default(true)
  uploadedById String
  createdAt    DateTime @default(now())

  contractId String   @db.Uuid
  contract   Contract @relation(fields: [contractId], references: [id], onDelete: Cascade)

  @@index([contractId])
  @@map("attachments")
}

// ─────────────────────────────────────────────
// AUDIT LOG (Immutable)
// ─────────────────────────────────────────────

model AuditLog {
  id         String      @id @default(uuid()) @db.Uuid
  action     AuditAction
  entityType String      // "Contract", "Template", "User"
  entityId   String
  meta       Json?       // additional context (field diffs, etc.)
  ipAddress  String?
  userAgent  String?
  createdAt  DateTime    @default(now())

  userId String? @db.Uuid
  user   User?   @relation(fields: [userId], references: [id])

  contractId String?   @db.Uuid
  contract   Contract? @relation(fields: [contractId], references: [id])

  @@index([entityType, entityId])
  @@index([userId])
  @@index([contractId])
  @@index([createdAt])
  @@map("audit_logs")
}
```

---

## 6. Microsoft Entra ID Authentication

### Azure App Registration Checklist

1. **Azure Portal → App registrations → New registration**
   - Name: `CMS Production`
   - Supported account types: *Accounts in this organizational directory only*
   - Redirect URI: `https://cms.yourdomain.com/api/auth/callback/azure-ad`

2. **Certificates & secrets** → New client secret → copy value to `.env`

3. **API permissions** → Add:
   - `openid`, `profile`, `email`, `User.Read` (Delegated)
   - `GroupMember.Read.All` (Delegated — for group-to-role mapping)

4. **Token configuration** → Add optional claims:
   - ID token: `groups`, `email`, `family_name`, `given_name`, `upn`

5. **Enterprise Applications → CMS Production → Users and groups** → Assign security groups

### `src/auth.ts` (Auth.js v5)

```typescript
import NextAuth from "next-auth";
import AzureAD from "next-auth/providers/microsoft-entra-id";
import { prisma } from "@/lib/prisma";

// Azure AD Security Group → App Role mapping
const GROUP_ROLE_MAP: Record<string, string> = {
  [process.env.AD_GROUP_ADMIN!]: "ADMIN",
  [process.env.AD_GROUP_LEGAL!]: "LEGAL",
  [process.env.AD_GROUP_APPROVERS!]: "APPROVER",
  [process.env.AD_GROUP_CONTRIBUTORS!]: "CONTRIBUTOR",
};

export const { handlers, signIn, signOut, auth } = NextAuth({
  providers: [
    AzureAD({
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
    async signIn({ user, account, profile }) {
      if (!profile?.oid) return false;

      const groups: string[] = (profile as any).groups ?? [];
      const role = groups.find((g) => GROUP_ROLE_MAP[g])
        ? GROUP_ROLE_MAP[groups.find((g) => GROUP_ROLE_MAP[g])!]
        : "VIEWER";

      // Upsert user in our database
      await prisma.user.upsert({
        where: { azureOid: profile.oid as string },
        update: {
          email: user.email!,
          displayName: (profile as any).name ?? user.name ?? "",
          department: (profile as any).department,
          jobTitle: (profile as any).jobTitle,
          role: role as any,
          lastLoginAt: new Date(),
        },
        create: {
          azureOid: profile.oid as string,
          email: user.email!,
          displayName: (profile as any).name ?? user.name ?? "",
          department: (profile as any).department,
          jobTitle: (profile as any).jobTitle,
          role: role as any,
          lastLoginAt: new Date(),
          organizationId: process.env.DEFAULT_ORG_ID!,
        },
      });

      return true;
    },

    async jwt({ token, account, profile }) {
      if (profile?.oid) {
        token.azureOid = profile.oid;
      }
      return token;
    },

    async session({ session, token }) {
      if (token.azureOid) {
        const dbUser = await prisma.user.findUnique({
          where: { azureOid: token.azureOid as string },
          select: { id: true, role: true, organizationId: true, displayName: true },
        });
        if (dbUser) {
          session.user.id = dbUser.id;
          session.user.role = dbUser.role;
          session.user.organizationId = dbUser.organizationId;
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
```

### `src/middleware.ts` (Route Protection)

```typescript
import { auth } from "@/auth";
import { NextResponse } from "next/server";

export default auth((req) => {
  const isAuthenticated = !!req.auth;
  const isAuthRoute = req.nextUrl.pathname.startsWith("/auth");
  const isApiRoute = req.nextUrl.pathname.startsWith("/api");
  const isWebhook = req.nextUrl.pathname.startsWith("/api/webhooks");

  // Allow webhooks without session auth (HMAC-verified internally)
  if (isWebhook) return NextResponse.next();
  if (isAuthRoute) return NextResponse.next();
  if (!isAuthenticated && !isApiRoute) {
    return NextResponse.redirect(new URL("/auth/signin", req.url));
  }
  if (!isAuthenticated && isApiRoute) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.next();
});

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
```

---

## 7. Core Modules

### 7.1 Project Structure

```
src/
├── app/
│   ├── (auth)/
│   │   ├── auth/signin/page.tsx
│   │   └── auth/error/page.tsx
│   ├── (dashboard)/
│   │   ├── layout.tsx              ← responsive shell with sidebar
│   │   ├── page.tsx                ← analytics dashboard
│   │   ├── contracts/
│   │   │   ├── page.tsx            ← contract list
│   │   │   ├── new/page.tsx
│   │   │   └── [id]/
│   │   │       ├── page.tsx        ← contract detail
│   │   │       ├── edit/page.tsx
│   │   │       └── sign/page.tsx   ← DocuSeal iframe embed
│   │   ├── templates/
│   │   │   ├── page.tsx
│   │   │   └── [id]/page.tsx
│   │   ├── approvals/page.tsx
│   │   └── audit/page.tsx
│   └── api/
│       ├── auth/[...nextauth]/route.ts
│       ├── contracts/
│       │   ├── route.ts            ← GET list, POST create
│       │   └── [id]/
│       │       ├── route.ts        ← GET, PATCH, DELETE
│       │       └── submit/route.ts ← Send to DocuSeal
│       ├── templates/route.ts
│       ├── approvals/
│       │   └── [stepId]/route.ts   ← PATCH approve/reject
│       └── webhooks/
│           └── docuseal/route.ts   ← DocuSeal signed callback
├── components/
│   ├── layout/
│   │   ├── AppShell.tsx            ← responsive sidebar + header
│   │   ├── Sidebar.tsx             ← collapsible on mobile
│   │   └── MobileNav.tsx           ← bottom nav bar on phones
│   ├── contracts/
│   │   ├── ContractCard.tsx        ← mobile swipeable card
│   │   ├── ContractTable.tsx       ← desktop data table
│   │   ├── ContractStatusBadge.tsx
│   │   └── ContractForm.tsx
│   ├── signing/
│   │   └── DocuSealEmbed.tsx       ← responsive iframe wrapper
│   ├── dashboard/
│   │   ├── MetricCards.tsx
│   │   ├── ExpirationChart.tsx
│   │   └── SigningRateChart.tsx
│   └── ui/                         ← Shadcn components
├── lib/
│   ├── prisma.ts
│   ├── auth-utils.ts
│   ├── docuseal.ts                 ← DocuSeal API client
│   ├── encryption.ts               ← AES-256-GCM for files
│   ├── audit.ts                    ← audit log helpers
│   └── email.ts                    ← approval email sender
└── types/
    └── next-auth.d.ts              ← session type augmentation
```

### 7.2 Responsive Layout Shell

**`src/components/layout/AppShell.tsx`**

```tsx
"use client";

import { useState } from "react";
import { useMediaQuery } from "@/hooks/use-media-query";
import { Sidebar } from "./Sidebar";
import { MobileNav } from "./MobileNav";
import { cn } from "@/lib/utils";

export function AppShell({ children }: { children: React.ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const isDesktop = useMediaQuery("(min-width: 1024px)");

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      {/* Desktop: persistent sidebar */}
      {isDesktop && (
        <Sidebar
          collapsed={false}
          className="w-64 border-r flex-shrink-0"
        />
      )}

      {/* Mobile: slide-over sidebar */}
      {!isDesktop && sidebarOpen && (
        <>
          <div
            className="fixed inset-0 z-40 bg-black/50"
            onClick={() => setSidebarOpen(false)}
          />
          <Sidebar
            collapsed={false}
            className="fixed left-0 top-0 z-50 h-full w-72 shadow-xl"
          />
        </>
      )}

      {/* Main content area */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Mobile top bar */}
        {!isDesktop && (
          <header className="flex h-14 items-center border-b px-4 gap-3">
            <button
              onClick={() => setSidebarOpen(true)}
              className="rounded-md p-2 hover:bg-accent"
              aria-label="Open menu"
            >
              ☰
            </button>
            <span className="font-semibold text-sm">Contracts CMS</span>
          </header>
        )}

        <main
          className={cn(
            "flex-1 overflow-y-auto",
            "px-4 py-4 md:px-6 md:py-6 lg:px-8"
          )}
        >
          {children}
        </main>

        {/* Mobile bottom navigation */}
        {!isDesktop && <MobileNav />}
      </div>
    </div>
  );
}
```

### 7.3 Contract List — Dual Desktop/Mobile Layout

**`src/app/(dashboard)/contracts/page.tsx`**

```tsx
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { ContractTable } from "@/components/contracts/ContractTable";
import { ContractCard } from "@/components/contracts/ContractCard";

export default async function ContractsPage() {
  const session = await auth();
  const contracts = await prisma.contract.findMany({
    where: { organizationId: session!.user.organizationId },
    include: { creator: true, owner: true },
    orderBy: { updatedAt: "desc" },
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Contracts</h1>
        <a
          href="/contracts/new"
          className="rounded-md bg-primary px-4 py-2 text-sm text-white"
        >
          + New Contract
        </a>
      </div>

      {/* Desktop: data table */}
      <div className="hidden lg:block">
        <ContractTable contracts={contracts} />
      </div>

      {/* Mobile: swipeable cards */}
      <div className="flex flex-col gap-3 lg:hidden">
        {contracts.map((c) => (
          <ContractCard key={c.id} contract={c} />
        ))}
      </div>
    </div>
  );
}
```

### 7.4 API Routes

**`src/app/api/contracts/route.ts`**

```typescript
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { z } from "zod";

const CreateContractSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().optional(),
  templateId: z.string().uuid().optional(),
  variables: z.record(z.unknown()).optional(),
  parties: z.array(z.object({
    name: z.string(),
    email: z.string().email(),
    role: z.string(),
  })),
  totalValue: z.number().optional(),
  currency: z.string().optional(),
  effectiveDate: z.string().datetime().optional(),
  expirationDate: z.string().datetime().optional(),
});

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const status = searchParams.get("status");
  const page = parseInt(searchParams.get("page") ?? "1");
  const limit = parseInt(searchParams.get("limit") ?? "20");

  const contracts = await prisma.contract.findMany({
    where: {
      organizationId: session.user.organizationId,
      ...(status ? { status: status as any } : {}),
    },
    include: {
      creator: { select: { id: true, displayName: true, email: true } },
      owner: { select: { id: true, displayName: true, email: true } },
      approvalWorkflow: { include: { steps: true } },
    },
    orderBy: { updatedAt: "desc" },
    skip: (page - 1) * limit,
    take: limit,
  });

  const total = await prisma.contract.count({
    where: { organizationId: session.user.organizationId },
  });

  return NextResponse.json({ contracts, total, page, limit });
}

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = CreateContractSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 422 });
  }

  const data = parsed.data;

  // Resolve template content if templateId provided
  let content = body.rawContent ?? "";
  if (data.templateId) {
    const template = await prisma.template.findUnique({
      where: { id: data.templateId },
    });
    if (template) {
      content = resolveTemplateVariables(template.content, data.variables ?? {});
    }
  }

  const contract = await prisma.contract.create({
    data: {
      title: data.title,
      description: data.description,
      content,
      variables: data.variables,
      parties: data.parties,
      totalValue: data.totalValue,
      currency: data.currency ?? "USD",
      effectiveDate: data.effectiveDate ? new Date(data.effectiveDate) : undefined,
      expirationDate: data.expirationDate ? new Date(data.expirationDate) : undefined,
      templateId: data.templateId,
      organizationId: session.user.organizationId,
      creatorId: session.user.id,
      ownerId: session.user.id,
    },
  });

  await logAudit({
    action: "CONTRACT_CREATED",
    entityType: "Contract",
    entityId: contract.id,
    userId: session.user.id,
    contractId: contract.id,
    req,
  });

  return NextResponse.json(contract, { status: 201 });
}

function resolveTemplateVariables(
  content: string,
  variables: Record<string, unknown>
): string {
  return content.replace(/\{\{(\w+)\}\}/g, (_, key) =>
    variables[key] !== undefined ? String(variables[key]) : `{{${key}}}`
  );
}
```

### 7.5 Approval Quick-Action API

**`src/app/api/approvals/[stepId]/route.ts`**

```typescript
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { advanceWorkflow } from "@/lib/workflow";

export async function PATCH(
  req: NextRequest,
  { params }: { params: { stepId: string } }
) {
  // Support both session-based and email-token-based auth
  const session = await auth();
  const { searchParams } = new URL(req.url);
  const emailToken = searchParams.get("token");

  let step = await prisma.approvalStep.findUnique({
    where: { id: params.stepId },
    include: { workflow: { include: { contract: true } }, approver: true },
  });

  if (!step) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // Validate access
  const isSessionApprover = session?.user.id === step.approverId;
  const isTokenApprover = emailToken && emailToken === step.emailToken;
  if (!isSessionApprover && !isTokenApprover) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { action, notes } = await req.json(); // action: "APPROVED" | "REJECTED"

  step = await prisma.approvalStep.update({
    where: { id: step.id },
    data: {
      status: action,
      notes,
      decidedAt: new Date(),
      emailToken: null, // invalidate one-time token
    },
    include: { workflow: { include: { contract: true, steps: true } }, approver: true },
  });

  await advanceWorkflow(step.workflow);

  await logAudit({
    action: action === "APPROVED" ? "CONTRACT_APPROVED" : "CONTRACT_REJECTED",
    entityType: "Contract",
    entityId: step.workflow.contractId,
    userId: step.approverId,
    contractId: step.workflow.contractId,
    req,
    meta: { stepId: step.id, notes },
  });

  return NextResponse.json({ ok: true, step });
}
```

---

## 8. DocuSeal Integration

### 8.1 DocuSeal API Client

**`src/lib/docuseal.ts`**

```typescript
const DOCUSEAL_BASE = process.env.DOCUSEAL_BASE_URL!; // http://docuseal:3001
const DOCUSEAL_TOKEN = process.env.DOCUSEAL_API_TOKEN!;

interface DocuSealSubmission {
  id: number;
  slug: string;
  status: string;
  submitters: Array<{
    id: number;
    email: string;
    slug: string;
    embed_src: string;
  }>;
}

async function ds<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${DOCUSEAL_BASE}/api${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      "X-Auth-Token": DOCUSEAL_TOKEN,
      ...init?.headers,
    },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`DocuSeal ${path} ${res.status}: ${text}`);
  }
  return res.json();
}

export async function createDocuSealTemplate(name: string, pdfBase64: string) {
  return ds<{ id: number }>("/templates/pdf", {
    method: "POST",
    body: JSON.stringify({
      name,
      documents: [{ name, file: pdfBase64 }],
    }),
  });
}

export async function createSubmission(
  templateId: number,
  submitters: Array<{ name: string; email: string; role: string }>
): Promise<DocuSealSubmission[]> {
  return ds<DocuSealSubmission[]>("/submissions", {
    method: "POST",
    body: JSON.stringify({
      template_id: templateId,
      send_email: false, // we manage notifications ourselves
      submitters: submitters.map((s) => ({
        name: s.name,
        email: s.email,
        role: s.role,
      })),
    }),
  });
}

export async function getSubmission(submissionId: string) {
  return ds<DocuSealSubmission>(`/submissions/${submissionId}`);
}
```

### 8.2 Send Contract for Signing — Server Action

**`src/app/api/contracts/[id]/submit/route.ts`**

```typescript
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { createDocuSealTemplate, createSubmission } from "@/lib/docuseal";
import { contractToPdfBase64 } from "@/lib/pdf";
import { logAudit } from "@/lib/audit";

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const contract = await prisma.contract.findUnique({
    where: { id: params.id },
  });
  if (!contract) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (contract.status !== "PENDING_SIGNATURE") {
    return NextResponse.json(
      { error: "Contract must be in PENDING_SIGNATURE status" },
      { status: 400 }
    );
  }

  // Render contract HTML → PDF (using Puppeteer or a PDF lib)
  const pdfBase64 = await contractToPdfBase64(contract.content);

  // Upload as DocuSeal template
  const template = await createDocuSealTemplate(contract.title, pdfBase64);

  // Create submission with all signing parties
  const parties = contract.parties as Array<{
    name: string; email: string; role: string;
  }>;
  const submissions = await createSubmission(template.id, parties);

  const firstSubmission = submissions[0];

  // Persist DocuSeal submission ID and signing URL
  const updated = await prisma.contract.update({
    where: { id: contract.id },
    data: {
      docusealSubmissionId: String(firstSubmission.id),
      docusealTemplateId: String(template.id),
      docusealSigningUrl: firstSubmission.submitters[0]?.embed_src,
    },
  });

  await logAudit({
    action: "CONTRACT_SENT_FOR_SIGNATURE",
    entityType: "Contract",
    entityId: contract.id,
    userId: session.user.id,
    contractId: contract.id,
    req,
    meta: { docusealSubmissionId: firstSubmission.id },
  });

  return NextResponse.json({
    signingUrl: updated.docusealSigningUrl,
    submissionId: updated.docusealSubmissionId,
  });
}
```

### 8.3 DocuSeal Webhook Receiver

**`src/app/api/webhooks/docuseal/route.ts`**

```typescript
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { downloadAndEncryptPdf } from "@/lib/encryption";
import { logAudit } from "@/lib/audit";
import { createHmac, timingSafeEqual } from "crypto";

function verifyWebhookSignature(payload: string, signature: string): boolean {
  const expected = createHmac("sha256", process.env.WEBHOOK_SECRET!)
    .update(payload)
    .digest("hex");
  return timingSafeEqual(
    Buffer.from(signature),
    Buffer.from(expected)
  );
}

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const signature = req.headers.get("x-docuseal-signature") ?? "";

  if (!verifyWebhookSignature(rawBody, signature)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  const event = JSON.parse(rawBody);

  if (event.event_type === "submission.completed") {
    const submissionId = String(event.data.id);
    const pdfUrl: string = event.data.documents?.[0]?.url;

    const contract = await prisma.contract.findUnique({
      where: { docusealSubmissionId: submissionId },
    });

    if (!contract) {
      console.warn(`No contract found for DocuSeal submission ${submissionId}`);
      return NextResponse.json({ ok: true });
    }

    // Download and encrypt the signed PDF onto the Docker volume
    const encryptedPath = await downloadAndEncryptPdf(pdfUrl, contract.id);

    await prisma.contract.update({
      where: { id: contract.id },
      data: {
        status: "EXECUTED",
        signedPdfPath: encryptedPath,
      },
    });

    await logAudit({
      action: "CONTRACT_EXECUTED",
      entityType: "Contract",
      entityId: contract.id,
      contractId: contract.id,
      meta: { submissionId, pdfUrl },
    });
  }

  return NextResponse.json({ ok: true });
}
```

### 8.4 Responsive DocuSeal Embed

**`src/components/signing/DocuSealEmbed.tsx`**

```tsx
"use client";

import { useState } from "react";

interface DocuSealEmbedProps {
  signingUrl: string;
  onComplete?: () => void;
}

export function DocuSealEmbed({ signingUrl, onComplete }: DocuSealEmbedProps) {
  const [loaded, setLoaded] = useState(false);

  // Listen for DocuSeal completion message
  if (typeof window !== "undefined") {
    window.addEventListener("message", (e) => {
      if (e.data?.type === "docuseal:completed") {
        onComplete?.();
      }
    }, { once: true });
  }

  return (
    <div className="relative w-full overflow-hidden rounded-lg border bg-background shadow-sm"
      style={{ paddingTop: "min(133%, 90vh)" }}  // 3:4 aspect ratio, capped at 90vh
    >
      {!loaded && (
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
        </div>
      )}
      <iframe
        src={signingUrl}
        className="absolute inset-0 h-full w-full border-0"
        allow="camera; microphone"
        title="Sign Document"
        onLoad={() => setLoaded(true)}
      />
    </div>
  );
}
```

---

## 9. Security & Compliance

### 9.1 Network Isolation

The `cms_net` bridge network prevents containers from reaching arbitrary external hosts *for database traffic*. The database container has **no `ports:` mapping** — it is only reachable from within `cms_net`. DocuSeal and the web app communicate over `http://docuseal:3001` (internal DNS, never exposed to the public internet).

For additional hardening on the Droplet host:

```bash
# UFW firewall rules on the DigitalOcean Droplet
ufw default deny incoming
ufw default allow outgoing
ufw allow ssh
ufw allow 80/tcp    # Caddy HTTP
ufw allow 443/tcp   # Caddy HTTPS
# DO NOT expose 5432, 3000, 3001 to host
ufw enable
```

### 9.2 Encrypting Contract PDFs at Rest

All signed PDFs and uploaded attachments are encrypted with **AES-256-GCM** before writing to the Docker volume.

**`src/lib/encryption.ts`**

```typescript
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  createHmac,
} from "crypto";
import { promises as fs } from "fs";
import path from "path";

const UPLOAD_DIR = process.env.UPLOAD_DIR ?? "/app/uploads";
const KEY = Buffer.from(process.env.ENCRYPTION_KEY!, "base64"); // 32 bytes

export async function encryptAndSave(
  data: Buffer,
  filename: string
): Promise<string> {
  const iv = randomBytes(16);
  const cipher = createCipheriv("aes-256-gcm", KEY, iv);

  const encrypted = Buffer.concat([cipher.update(data), cipher.final()]);
  const authTag = cipher.getAuthTag();

  // File format: [4 bytes IV length][IV][16 bytes authTag][encrypted data]
  const ivLength = Buffer.alloc(4);
  ivLength.writeUInt32BE(iv.length, 0);
  const payload = Buffer.concat([ivLength, iv, authTag, encrypted]);

  const filepath = path.join(UPLOAD_DIR, `${filename}.enc`);
  await fs.mkdir(path.dirname(filepath), { recursive: true });
  await fs.writeFile(filepath, payload);
  return filepath;
}

export async function decryptFile(filepath: string): Promise<Buffer> {
  const payload = await fs.readFile(filepath);

  const ivLength = payload.readUInt32BE(0);
  const iv = payload.slice(4, 4 + ivLength);
  const authTag = payload.slice(4 + ivLength, 4 + ivLength + 16);
  const encrypted = payload.slice(4 + ivLength + 16);

  const decipher = createDecipheriv("aes-256-gcm", KEY, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]);
}

export async function downloadAndEncryptPdf(
  url: string,
  contractId: string
): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to download PDF: ${res.status}`);
  const buffer = Buffer.from(await res.arrayBuffer());
  return encryptAndSave(buffer, `contracts/${contractId}/signed`);
}
```

### 9.3 Volume Encryption at the OS Layer (Recommended for Production)

For defence-in-depth, the DigitalOcean volume storing Docker data should use **LUKS full-disk encryption**:

```bash
# On the Droplet — one-time setup
cryptsetup luksFormat /dev/sda          # DO attached volume
cryptsetup open /dev/sda cms_data
mkfs.ext4 /dev/mapper/cms_data
mount /dev/mapper/cms_data /var/lib/docker/volumes
```

Store the LUKS passphrase in DigitalOcean Spaces (encrypted) or a secrets manager.

### 9.4 Additional Security Measures

| Concern | Mitigation |
|---------|-----------|
| SQL Injection | Prisma parameterized queries only — no raw SQL in user-facing paths |
| XSS | React auto-escaping; `dangerouslySetInnerHTML` only in sandboxed preview iframe |
| CSRF | Auth.js built-in CSRF tokens; SameSite=Strict cookies |
| Webhook forgery | HMAC-SHA256 signature verification with `timingSafeEqual` |
| Session fixation | Auth.js rotates session token on each sign-in |
| Secrets in env | `.env` never committed; production uses DigitalOcean App Platform secrets or Vault |
| Rate limiting | Caddy middleware or `next-rate-limit` on auth and API routes |
| Dependency scanning | `pnpm audit` in CI; Dependabot alerts on GitHub |

---

## 10. Implementation Roadmap

### Phase 1 — Infrastructure Foundation (Week 1–2)

**Goal:** All three containers running and communicating; Azure AD login functional.

**Tasks:**
1. Provision DigitalOcean Droplet (4 vCPU / 8 GB RAM recommended)
2. Install Docker Engine and Docker Compose v2
3. Configure Caddy or Nginx with Let's Encrypt for `cms.yourdomain.com` and `sign.yourdomain.com`
4. Create `docker-compose.yml` as specified in §4
5. Create `.env` and fill all values (Azure App Registration, DocuSeal token)
6. Run `docker compose up -d` — verify all three containers healthy
7. Scaffold Next.js 15 project: `npx create-next-app@latest`
8. Install dependencies: `prisma`, `@prisma/client`, `next-auth@beta`, `tailwindcss`, `shadcn-ui`
9. Write `prisma/schema.prisma` (§5), run `prisma migrate dev`
10. Implement `src/auth.ts` (§6) — Azure AD OIDC with group-to-role mapping
11. Add `src/middleware.ts` — protect all routes except `/auth/*` and `/api/webhooks/*`
12. Implement sign-in page at `/auth/signin` — Microsoft SSO button
13. **Verify:** Login with a test Azure AD user, confirm DB upsert, confirm session `role` resolves correctly

**Deliverable:** Working SSO login that syncs user profile to PostgreSQL

---

### Phase 2 — Core CLM Views, Mobile-First (Week 3–4)

**Goal:** Full contract lifecycle UI across desktop and mobile.

**Tasks:**
1. Build `AppShell.tsx` with responsive sidebar (§7.2) — collapsible on mobile, persistent on desktop
2. Implement `MobileNav.tsx` — bottom tab bar for phones (Dashboard, Contracts, Approvals, Profile)
3. Build `/contracts` list page:
   - Desktop: sortable/filterable `ContractTable` with Shadcn DataTable
   - Mobile: `ContractCard` with status badge, swipe-to-reveal quick actions
4. Build `/contracts/new` — multi-step form wizard:
   - Step 1: Template selection (or blank start)
   - Step 2: Variable binding + rich text editor (Tiptap or Quill)
   - Step 3: Parties (add counterparty name + email per signing role)
   - Step 4: Review & submit for approval
5. Build `/contracts/[id]` detail page:
   - Desktop: two-column (document preview left, metadata/timeline right)
   - Mobile: tabbed layout (Document | Details | History)
6. Implement version control: on every `PATCH /api/contracts/[id]`, create a `ContractVersion` snapshot before updating
7. Build template builder at `/templates/new` with live `{{variable}}` preview
8. Build approval workflow creator — drag-and-drop step ordering (dnd-kit)
9. **Verify:** Full contract lifecycle from DRAFT → IN_REVIEW → PENDING_APPROVAL on both a 375 px phone and 1440 px desktop

**Deliverable:** Complete responsive CLM UI without signing

---

### Phase 3 — DocuSeal API & Webhook Sync (Week 5–6)

**Goal:** End-to-end e-signing flow; contracts auto-update to EXECUTED on signature completion.

**Tasks:**
1. Configure DocuSeal via its web UI at `sign.yourdomain.com`:
   - Create API token → add to `.env`
   - Set webhook URL to `https://cms.yourdomain.com/api/webhooks/docuseal`
   - Set webhook secret → add to `.env`
2. Implement `src/lib/docuseal.ts` API client (§8.1)
3. Implement `POST /api/contracts/[id]/submit` — render PDF, upload to DocuSeal, store submission ID (§8.2)
4. Build `/contracts/[id]/sign` page with `DocuSealEmbed` responsive iframe (§8.4)
5. Implement `POST /api/webhooks/docuseal` webhook handler with HMAC verification (§8.3)
6. Implement `downloadAndEncryptPdf` — download signed PDF from DocuSeal URL, AES-256-GCM encrypt, save to Docker volume
7. Implement PDF download endpoint: `GET /api/contracts/[id]/pdf` — decrypt and stream with `Content-Disposition: attachment`
8. Build approval email sender — on step creation, send email with one-tap Approve/Reject links using `emailToken`
9. **Verify:** Submit a test contract → sign in DocuSeal → confirm webhook fires → contract status → EXECUTED → signed PDF downloadable and decryptable

**Deliverable:** Full DocuSeal integration with encrypted PDF storage

---

### Phase 4 — Analytics Dashboard & Audit Trail (Week 7)

**Goal:** Visual metrics dashboard and immutable audit trail.

**Tasks:**
1. Build dashboard at `/` (root):
   - KPI cards: Total Contracts, Active, Expiring in 30 days, Total Contract Value
   - `ExpirationChart`: bar chart of contracts expiring by month (Recharts `BarChart`)
   - `SigningRateChart`: line chart of signing completion rate over time
   - Responsive: cards stack 2×2 on desktop, 1×1 column on mobile
2. Implement dashboard data aggregation as a Server Action:

```typescript
// src/app/actions/dashboard.ts
"use server";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";

export async function getDashboardMetrics() {
  const session = await auth();
  const orgId = session!.user.organizationId;

  const [total, executed, expiringSoon, totalValue] = await Promise.all([
    prisma.contract.count({ where: { organizationId: orgId } }),
    prisma.contract.count({ where: { organizationId: orgId, status: "EXECUTED" } }),
    prisma.contract.count({
      where: {
        organizationId: orgId,
        expirationDate: {
          gte: new Date(),
          lte: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        },
      },
    }),
    prisma.contract.aggregate({
      where: { organizationId: orgId },
      _sum: { totalValue: true },
    }),
  ]);

  return { total, executed, expiringSoon, totalValue: totalValue._sum.totalValue };
}
```

3. Build `/audit` page — paginated, filterable table of `AuditLog` entries with IP and timestamp columns
4. Ensure every state transition, view, edit, download calls `logAudit()`
5. **Verify:** Generate 20+ test audit events; confirm log immutability (no UPDATE/DELETE on audit_logs table via Prisma)

**Deliverable:** Analytics dashboard with real-time metrics and full audit trail

---

### Phase 5 — Container Hardening & Production Readiness (Week 8)

**Goal:** Production-grade security, performance, and observability.

**Tasks:**

1. **Multi-stage Dockerfile** — final image `node:22-alpine`, non-root user `nextjs:nodejs`, no dev dependencies (§4 Dockerfile)

2. **Next.js output mode** — in `next.config.ts`:
```typescript
export default {
  output: "standalone",  // minimal bundle for Docker
};
```

3. **Database connection pooling** — add PgBouncer sidecar or use Prisma Accelerate to avoid exhausting PostgreSQL connections

4. **Resource limits** in `docker-compose.yml`:
```yaml
deploy:
  resources:
    limits:
      cpus: "1.5"
      memory: 1G
    reservations:
      cpus: "0.5"
      memory: 512M
```

5. **Healthchecks** — add to `web-app` service:
```yaml
healthcheck:
  test: ["CMD", "wget", "-qO-", "http://localhost:3000/api/health"]
  interval: 30s
  timeout: 10s
  retries: 3
```

6. **Structured logging** — integrate `pino` for JSON logs, collected by Docker logging driver:
```yaml
logging:
  driver: "json-file"
  options:
    max-size: "50m"
    max-file: "5"
```

7. **Backup automation** — cron job on Droplet:
```bash
#!/bin/bash
# /etc/cron.daily/cms-backup
docker exec cms_db pg_dump -U cms_user cms_db | gzip \
  > /backups/cms_$(date +%Y%m%d_%H%M%S).sql.gz
# Upload to DigitalOcean Spaces
s3cmd put /backups/cms_*.sql.gz s3://your-bucket/backups/
find /backups -name "*.sql.gz" -mtime +7 -delete
```

8. **Caddy reverse proxy** — `Caddyfile`:
```
cms.yourdomain.com {
  reverse_proxy web-app:3000
  encode gzip
  header Strict-Transport-Security "max-age=31536000; includeSubDomains"
  header X-Frame-Options "SAMEORIGIN"
  header X-Content-Type-Options "nosniff"
}

sign.yourdomain.com {
  reverse_proxy docuseal:3000
  encode gzip
}
```

9. **Deployment script** `infra/deploy.sh`:
```bash
#!/bin/bash
set -euo pipefail

echo "Pulling latest images..."
docker compose pull

echo "Running DB migrations..."
docker compose run --rm web-app npx prisma migrate deploy

echo "Deploying containers..."
docker compose up -d --remove-orphans

echo "Cleaning up old images..."
docker image prune -f

echo "Deployment complete."
docker compose ps
```

10. **Verify:** Run `docker compose ps` — all containers `healthy`; load test with k6; confirm audit logs and PDF encryption survive a container restart

**Deliverable:** Hardened, production-ready deployment on DigitalOcean

---

## 11. Environment Variables Reference

| Variable | Required | Description |
|----------|----------|-------------|
| `DATABASE_URL` | ✅ | Prisma connection string to PostgreSQL |
| `NEXTAUTH_URL` | ✅ | Public base URL of the CMS (e.g. `https://cms.yourdomain.com`) |
| `NEXTAUTH_SECRET` | ✅ | 32+ char random string for Auth.js session signing |
| `AZURE_AD_CLIENT_ID` | ✅ | Azure App Registration client ID |
| `AZURE_AD_CLIENT_SECRET` | ✅ | Azure App Registration client secret |
| `AZURE_AD_TENANT_ID` | ✅ | Azure AD tenant ID |
| `AD_GROUP_ADMIN` | ✅ | Azure AD group object ID → ADMIN role |
| `AD_GROUP_LEGAL` | ✅ | Azure AD group object ID → LEGAL role |
| `AD_GROUP_APPROVERS` | ✅ | Azure AD group object ID → APPROVER role |
| `AD_GROUP_CONTRIBUTORS` | ✅ | Azure AD group object ID → CONTRIBUTOR role |
| `DOCUSEAL_BASE_URL` | ✅ | Internal Docker URL: `http://docuseal:3001` |
| `DOCUSEAL_API_TOKEN` | ✅ | DocuSeal API authentication token |
| `DOCUSEAL_APP_URL` | ✅ | Public DocuSeal URL for signing embeds |
| `DOCUSEAL_SECRET_KEY_BASE` | ✅ | DocuSeal internal secret (64+ chars) |
| `WEBHOOK_SECRET` | ✅ | HMAC secret for verifying DocuSeal webhook payloads |
| `ENCRYPTION_KEY` | ✅ | Base64-encoded 32-byte AES-256-GCM key for PDF encryption |
| `DEFAULT_ORG_ID` | ✅ | UUID of the default organization for new users |
| `UPLOAD_DIR` | — | Path to upload directory (default: `/app/uploads`) |
| `POSTGRES_USER` | ✅ | PostgreSQL superuser name |
| `POSTGRES_PASSWORD` | ✅ | PostgreSQL superuser password |
| `POSTGRES_DB` | ✅ | CMS main database name |
| `DOCUSEAL_DB` | ✅ | DocuSeal database name (separate schema) |

---

*End of Technical Specification*
