import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { downloadAndEncryptPdf } from "@/lib/encryption";
import { logAudit } from "@/lib/audit";
import { createHmac, timingSafeEqual } from "crypto";

function verifySignature(payload: string, signature: string): boolean {
  const secret = process.env.WEBHOOK_SECRET;
  if (!secret) {
    console.error("[webhook] WEBHOOK_SECRET is not configured");
    return false;
  }
  const expected = createHmac("sha256", secret).update(payload).digest("hex");
  try {
    return timingSafeEqual(
      Buffer.from(signature.replace(/^sha256=/, ""), "hex"),
      Buffer.from(expected, "hex")
    );
  } catch {
    return false;
  }
}

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const signature = req.headers.get("x-docuseal-signature") ?? "";

  if (!verifySignature(rawBody, signature)) {
    console.warn("[webhook/docuseal] Rejected: invalid HMAC signature");
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  let event: Record<string, unknown>;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (event.event_type !== "submission.completed") {
    // Acknowledge but ignore other event types
    return NextResponse.json({ ok: true, ignored: true });
  }

  const data = event.data as Record<string, unknown>;
  const submissionId = String(data.id);
  const documents = data.documents as Array<{ url: string }> | undefined;
  const pdfUrl = documents?.[0]?.url;

  if (!pdfUrl) {
    console.error("[webhook/docuseal] No document URL in payload", data);
    return NextResponse.json(
      { error: "No signed document URL in payload" },
      { status: 422 }
    );
  }

  const contract = await prisma.contract.findUnique({
    where: { docusealSubmissionId: submissionId },
  });

  if (!contract) {
    console.warn(`[webhook/docuseal] No contract for submission ${submissionId}`);
    return NextResponse.json({ ok: true, matched: false });
  }

  // Download the signed PDF from DocuSeal and encrypt it on the Docker volume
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
    meta: { submissionId, encryptedPath },
  });

  console.info(`[webhook/docuseal] Contract ${contract.id} executed.`);
  return NextResponse.json({ ok: true });
}
