import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import {
  createDocuSealTemplate,
  createSubmission,
} from "@/lib/docuseal";
import { logAudit } from "@/lib/audit";

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const contract = await prisma.contract.findFirst({
    where: { id: params.id, organizationId: session.user.organizationId },
  });

  if (!contract) return NextResponse.json({ error: "Not found" }, { status: 404 });

  if (contract.status !== "PENDING_SIGNATURE") {
    return NextResponse.json(
      { error: "Contract must reach PENDING_SIGNATURE status before sending to DocuSeal" },
      { status: 400 }
    );
  }

  const parties = contract.parties as Array<{
    name: string;
    email: string;
    role: string;
  }>;

  // Render the contract HTML to PDF using an external conversion service
  // (Puppeteer, Gotenberg, or WeasyPrint — integrate based on your stack)
  const pdfBase64 = await renderContractToPdfBase64(contract.content, contract.title);

  // Upload PDF as a DocuSeal template
  const template = await createDocuSealTemplate(contract.title, pdfBase64);

  // Create a DocuSeal submission for all signing parties
  const submissions = await createSubmission(template.id, parties);
  const firstSubmission = submissions[0];

  if (!firstSubmission) {
    return NextResponse.json(
      { error: "DocuSeal returned no submission object" },
      { status: 502 }
    );
  }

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
    meta: {
      docusealSubmissionId: firstSubmission.id,
      docusealTemplateId: template.id,
    },
  });

  return NextResponse.json({
    signingUrl: updated.docusealSigningUrl,
    submissionId: updated.docusealSubmissionId,
  });
}

// Placeholder — replace with your chosen HTML→PDF renderer
async function renderContractToPdfBase64(
  _html: string,
  _title: string
): Promise<string> {
  // Option A: Puppeteer (install puppeteer + chromium in Docker image)
  // Option B: Gotenberg sidecar container: fetch("http://gotenberg:3000/forms/chromium/convert/html", ...)
  // Option C: WeasyPrint via subprocess
  throw new Error(
    "renderContractToPdfBase64 not implemented. " +
      "Integrate Puppeteer or a Gotenberg sidecar container."
  );
}
