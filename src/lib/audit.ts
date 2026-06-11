import { prisma } from "@/lib/prisma";
import type { AuditAction } from "@prisma/client";
import type { NextRequest } from "next/server";

interface AuditParams {
  action: AuditAction;
  entityType: string;
  entityId: string;
  userId?: string;
  contractId?: string;
  meta?: Record<string, unknown>;
  req?: NextRequest;
}

export async function logAudit(params: AuditParams): Promise<void> {
  const { action, entityType, entityId, userId, contractId, meta, req } = params;

  // Extract IP — respects X-Forwarded-For set by Caddy
  const ipAddress =
    req?.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    req?.headers.get("x-real-ip") ??
    undefined;

  const userAgent = req?.headers.get("user-agent") ?? undefined;

  try {
    await prisma.auditLog.create({
      data: {
        action,
        entityType,
        entityId,
        meta: meta ?? undefined,
        ipAddress,
        userAgent,
        userId,
        contractId,
      },
    });
  } catch (err) {
    // Audit failures must never crash the main flow
    console.error("[audit] Failed to write audit log:", err);
  }
}
