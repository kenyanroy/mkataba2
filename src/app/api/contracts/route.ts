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
  rawContent: z.string().optional(),
  parties: z.array(
    z.object({
      name: z.string().min(1),
      email: z.string().email(),
      role: z.string().min(1),
    })
  ).min(1),
  totalValue: z.number().positive().optional(),
  currency: z.string().length(3).optional(),
  effectiveDate: z.string().datetime().optional(),
  expirationDate: z.string().datetime().optional(),
});

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const status = searchParams.get("status");
  const page = Math.max(1, parseInt(searchParams.get("page") ?? "1"));
  const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") ?? "20")));
  const search = searchParams.get("q");

  const where = {
    organizationId: session.user.organizationId,
    ...(status ? { status: status as any } : {}),
    ...(search
      ? {
          OR: [
            { title: { contains: search, mode: "insensitive" as const } },
            { description: { contains: search, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  const [contracts, total] = await prisma.$transaction([
    prisma.contract.findMany({
      where,
      include: {
        creator: { select: { id: true, displayName: true, email: true } },
        owner: { select: { id: true, displayName: true, email: true } },
        approvalWorkflow: {
          include: { steps: { orderBy: { stepOrder: "asc" } } },
        },
      },
      orderBy: { updatedAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.contract.count({ where }),
  ]);

  return NextResponse.json({ contracts, total, page, limit });
}

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  if (!["CONTRIBUTOR", "LEGAL", "ADMIN"].includes(session.user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json();
  const parsed = CreateContractSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 422 });
  }

  const data = parsed.data;
  let content = data.rawContent ?? "";

  if (data.templateId) {
    const template = await prisma.template.findFirst({
      where: { id: data.templateId, organizationId: session.user.organizationId },
    });
    if (template) {
      content = resolveVariables(template.content, data.variables ?? {});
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

function resolveVariables(
  content: string,
  variables: Record<string, unknown>
): string {
  return content.replace(
    /\{\{(\w+)\}\}/g,
    (_, key) => (variables[key] !== undefined ? String(variables[key]) : `{{${key}}}`)
  );
}
