import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { advanceWorkflow } from "@/lib/workflow";
import { z } from "zod";

const DecisionSchema = z.object({
  action: z.enum(["APPROVED", "REJECTED"]),
  notes: z.string().max(1000).optional(),
});

export async function PATCH(
  req: NextRequest,
  { params }: { params: { stepId: string } }
) {
  const session = await auth();
  const { searchParams } = new URL(req.url);
  const emailToken = searchParams.get("token");

  const step = await prisma.approvalStep.findUnique({
    where: { id: params.stepId },
    include: {
      workflow: {
        include: { contract: true, steps: { orderBy: { stepOrder: "asc" } } },
      },
      approver: true,
    },
  });

  if (!step) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (step.status !== "PENDING") {
    return NextResponse.json({ error: "Step already decided" }, { status: 409 });
  }

  // Validate access: either an active session as the designated approver,
  // or a matching single-use email token
  const isSessionApprover = session?.user.id === step.approverId;
  const isTokenValid = emailToken && emailToken === step.emailToken;

  if (!isSessionApprover && !isTokenValid) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json();
  const parsed = DecisionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 422 });
  }

  const { action, notes } = parsed.data;

  const updatedStep = await prisma.approvalStep.update({
    where: { id: step.id },
    data: {
      status: action,
      notes,
      decidedAt: new Date(),
      emailToken: null, // invalidate one-time token after use
    },
    include: {
      workflow: {
        include: { contract: true, steps: { orderBy: { stepOrder: "asc" } } },
      },
    },
  });

  await advanceWorkflow(updatedStep.workflow);

  await logAudit({
    action: action === "APPROVED" ? "CONTRACT_APPROVED" : "CONTRACT_REJECTED",
    entityType: "Contract",
    entityId: step.workflow.contractId,
    userId: step.approverId,
    contractId: step.workflow.contractId,
    req,
    meta: { stepId: step.id, stepLabel: step.label, notes },
  });

  return NextResponse.json({ ok: true, step: updatedStep });
}
