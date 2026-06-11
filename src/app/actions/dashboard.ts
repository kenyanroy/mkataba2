"use server";

import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";

export interface DashboardMetrics {
  totalContracts: number;
  executedContracts: number;
  pendingApproval: number;
  expiringSoon: number;
  totalContractValue: number;
  signingCompletionRate: number;
}

export async function getDashboardMetrics(): Promise<DashboardMetrics> {
  const session = await auth();
  if (!session) throw new Error("Unauthorized");

  const orgId = session.user.organizationId;
  const now = new Date();
  const in30Days = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

  const [
    totalContracts,
    executedContracts,
    pendingApproval,
    expiringSoon,
    totalValue,
    sentForSignature,
  ] = await prisma.$transaction([
    prisma.contract.count({ where: { organizationId: orgId } }),
    prisma.contract.count({ where: { organizationId: orgId, status: "EXECUTED" } }),
    prisma.contract.count({ where: { organizationId: orgId, status: "PENDING_APPROVAL" } }),
    prisma.contract.count({
      where: {
        organizationId: orgId,
        expirationDate: { gte: now, lte: in30Days },
        status: { notIn: ["EXPIRED", "TERMINATED", "ARCHIVED"] },
      },
    }),
    prisma.contract.aggregate({
      where: { organizationId: orgId },
      _sum: { totalValue: true },
    }),
    prisma.contract.count({
      where: {
        organizationId: orgId,
        status: { in: ["PENDING_SIGNATURE", "EXECUTED"] },
      },
    }),
  ]);

  const signingCompletionRate =
    sentForSignature > 0
      ? Math.round((executedContracts / sentForSignature) * 100)
      : 0;

  return {
    totalContracts,
    executedContracts,
    pendingApproval,
    expiringSoon,
    totalContractValue: Number(totalValue._sum.totalValue ?? 0),
    signingCompletionRate,
  };
}

export interface ExpirationDataPoint {
  month: string;
  count: number;
}

export async function getExpirationChartData(): Promise<ExpirationDataPoint[]> {
  const session = await auth();
  if (!session) throw new Error("Unauthorized");

  const orgId = session.user.organizationId;
  const now = new Date();
  const in6Months = new Date(now.getTime() + 6 * 30 * 24 * 60 * 60 * 1000);

  const contracts = await prisma.contract.findMany({
    where: {
      organizationId: orgId,
      expirationDate: { gte: now, lte: in6Months },
      status: { notIn: ["TERMINATED", "ARCHIVED"] },
    },
    select: { expirationDate: true },
  });

  const monthCounts: Record<string, number> = {};
  for (const c of contracts) {
    if (!c.expirationDate) continue;
    const key = new Date(c.expirationDate).toLocaleDateString("en-US", {
      month: "short",
      year: "numeric",
    });
    monthCounts[key] = (monthCounts[key] ?? 0) + 1;
  }

  return Object.entries(monthCounts)
    .map(([month, count]) => ({ month, count }))
    .sort((a, b) => new Date(a.month).getTime() - new Date(b.month).getTime());
}
