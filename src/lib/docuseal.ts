// DocuSeal REST API client.
// All requests go to the internal Docker network address (http://docuseal:3000)
// so they never traverse the public internet.

const DOCUSEAL_BASE = process.env.DOCUSEAL_BASE_URL!;
const DOCUSEAL_TOKEN = process.env.DOCUSEAL_API_TOKEN!;

async function dsRequest<T>(
  path: string,
  init?: RequestInit
): Promise<T> {
  const res = await fetch(`${DOCUSEAL_BASE}/api${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      "X-Auth-Token": DOCUSEAL_TOKEN,
      ...(init?.headers ?? {}),
    },
    signal: AbortSignal.timeout(30_000),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`DocuSeal API error [${path}] HTTP ${res.status}: ${body}`);
  }

  return res.json() as Promise<T>;
}

// ── Type definitions matching DocuSeal API responses ──────────────────────

export interface DocuSealTemplate {
  id: number;
  name: string;
  slug: string;
}

export interface DocuSealSubmitter {
  id: number;
  email: string;
  slug: string;
  embed_src: string;
  status: string;
}

export interface DocuSealSubmission {
  id: number;
  slug: string;
  status: string;
  submitters: DocuSealSubmitter[];
  documents?: Array<{ name: string; url: string }>;
}

// ── API Methods ────────────────────────────────────────────────────────────

/**
 * Upload a PDF as a new DocuSeal template.
 * Returns the template object including its integer ID.
 */
export async function createDocuSealTemplate(
  name: string,
  pdfBase64: string
): Promise<DocuSealTemplate> {
  return dsRequest<DocuSealTemplate>("/templates/pdf", {
    method: "POST",
    body: JSON.stringify({
      name,
      documents: [{ name, file: pdfBase64 }],
    }),
  });
}

/**
 * Create a submission for a given template with one or more signers.
 * Returns an array of submission objects (one per submitter in some versions).
 */
export async function createSubmission(
  templateId: number,
  submitters: Array<{ name: string; email: string; role: string }>
): Promise<DocuSealSubmission[]> {
  return dsRequest<DocuSealSubmission[]>("/submissions", {
    method: "POST",
    body: JSON.stringify({
      template_id: templateId,
      send_email: false, // CMS manages its own email notifications
      submitters: submitters.map((s) => ({
        name: s.name,
        email: s.email,
        role: s.role,
      })),
    }),
  });
}

/**
 * Fetch the current status of a submission (useful for polling if webhook misses).
 */
export async function getSubmission(
  submissionId: string | number
): Promise<DocuSealSubmission> {
  return dsRequest<DocuSealSubmission>(`/submissions/${submissionId}`);
}

/**
 * Delete a submission (e.g. when a contract is terminated before signing).
 */
export async function deleteSubmission(
  submissionId: string | number
): Promise<void> {
  await dsRequest<unknown>(`/submissions/${submissionId}`, {
    method: "DELETE",
  });
}
