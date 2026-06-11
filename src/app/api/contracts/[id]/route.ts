import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const contract = await prisma.contract.findFirst({
    where: { id: params.id, organizationId: session.user.organizationId },
    include: {
      creator: { select: { id: true, displayName: true, email: true } },
      owner: { select: { id: true, displayName: true, email: true } },
      template: { select: { id: true, name: true } },
      attachments: true,
      versions: { orderBy: { version: "desc" } },
      approvalWorkflow: {
        include: {
          steps: {
            include: {
              approver: { select: { id: true, displayName: true, email: true } },
            },
            orderBy: { stepOrder: "asc" },
          },
        },
      },
    },
  });

  if (!contract) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await logAudit({
    action: "CONTRACT_VIEWED",
    entityType: "Contract",
    entityId: contract.id,
    userId: session.user.id,
    contractId: contract.id,
    req,
  });

  return NextResponse.json(contract);
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const contract = await prisma.contract.findFirst({
    where: { id: params.id, organizationId: session.user.organizationId },
  });

  if (!contract) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // Only draft contracts can be edited
  if (!["DRAFT", "IN_REVIEW"].includes(contract.status)) {
    return NextResponse.json(
      { error: "Only DRAFT or IN_REVIEW contracts can be edited" },
      { status: 409 }
    );
  }

  const body = await req.json();
  const newVersion = contract.version + 1;

  const [updated] = await prisma.$transaction([
    // Snapshot current state before overwriting
    prisma.contractVersion.create({
      data: {
        contractId: contract.id,
        version: contract.version,
        content: contract.content,
        variables: contract.variables ?? undefined,
        changedBy: session.user.id,
        changeNote: body.changeNote,
        snapshot: contract as any,
      },
    }),
    prisma.contract.update({
      where: { id: contract.id },
      data: {
        ...(body.title && { title: body.title }),
        ...(body.description !== undefined && { description: body.description }),
        ...(body.content && { content: body.content }),
        ...(body.variables && { variables: body.variables }),
        ...(body.parties && { parties: body.parties }),
        ...(body.totalValue !== undefined && { totalValue: body.totalValue }),
        ...(body.effectiveDate && { effectiveDate: new Date(body.effectiveDate) }),
        ...(body.expirationDate && { expirationDate: new Date(body.expirationDate) }),
        ...(body.status && { status: body.status }),
        version: newVersion,
      },
    }),
  ]);

  await logAudit({
    action: "CONTRACT_EDITED",
    entityType: "Contract",
    entityId: contract.id,
    userId: session.user.id,
    contractId: contract.id,
    req,
    meta: { previousVersion: contract.version, newVersion },
  });

  return NextResponse.json(updated[1]);
}
