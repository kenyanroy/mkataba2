import { prisma } from "@/lib/prisma";
import type { ApprovalWorkflow, ApprovalStep, Contract } from "@prisma/client";

type WorkflowWithStepsAndContract = ApprovalWorkflow & {
  steps: ApprovalStep[];
  contract: Contract;
};

/**
 * After an approval step decision, advance (or complete) the workflow.
 * - SEQUENTIAL: move to the next PENDING step, or complete if all done.
 * - PARALLEL: complete only when all steps are non-PENDING.
 */
export async function advanceWorkflow(
  workflow: WorkflowWithStepsAndContract
): Promise<void> {
  const { type, steps, contract } = workflow;

  if (type === "SEQUENTIAL") {
    const currentStep = steps.find((s) => s.stepOrder === workflow.currentStep);

    if (currentStep?.status === "REJECTED") {
      // Rejection returns the contract to draft for rework
      await prisma.contract.update({
        where: { id: contract.id },
        data: { status: "DRAFT" },
      });
      return;
    }

    const nextStep = steps
      .filter((s) => s.status === "PENDING")
      .sort((a, b) => a.stepOrder - b.stepOrder)[0];

    if (nextStep) {
      await prisma.approvalWorkflow.update({
        where: { id: workflow.id },
        data: { currentStep: nextStep.stepOrder },
      });
      // TODO: send approval request email to nextStep.approver
    } else {
      await completeWorkflow(workflow.id, contract.id);
    }
  } else {
    // PARALLEL: all steps must be approved/rejected/skipped
    const allSettled = steps.every((s) => s.status !== "PENDING");
    const anyRejected = steps.some((s) => s.status === "REJECTED");

    if (!allSettled) return;

    if (anyRejected) {
      await prisma.contract.update({
        where: { id: contract.id },
        data: { status: "DRAFT" },
      });
    } else {
      await completeWorkflow(workflow.id, contract.id);
    }
  }
}

async function completeWorkflow(
  workflowId: string,
  contractId: string
): Promise<void> {
  await prisma.$transaction([
    prisma.approvalWorkflow.update({
      where: { id: workflowId },
      data: { completedAt: new Date() },
    }),
    prisma.contract.update({
      where: { id: contractId },
      data: { status: "PENDING_SIGNATURE" },
    }),
  ]);
}
