import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from "crypto";
import { promises as fs } from "fs";
import path from "path";

const UPLOAD_DIR = process.env.UPLOAD_DIR ?? "/app/uploads";

function getKey(): Buffer {
  const key = process.env.ENCRYPTION_KEY;
  if (!key) throw new Error("ENCRYPTION_KEY environment variable is not set");
  const buf = Buffer.from(key, "base64");
  if (buf.length !== 32) {
    throw new Error("ENCRYPTION_KEY must be exactly 32 bytes (base64-encoded)");
  }
  return buf;
}

// File binary layout:
//   [4 bytes: IV length (big-endian uint32)]
//   [IV bytes]
//   [16 bytes: GCM auth tag]
//   [encrypted payload]
export async function encryptAndSave(
  data: Buffer,
  relativePath: string
): Promise<string> {
  const key = getKey();
  const iv = randomBytes(16);
  const cipher = createCipheriv("aes-256-gcm", key, iv);

  const encrypted = Buffer.concat([cipher.update(data), cipher.final()]);
  const authTag = cipher.getAuthTag();

  const ivLenBuf = Buffer.alloc(4);
  ivLenBuf.writeUInt32BE(iv.length, 0);

  const payload = Buffer.concat([ivLenBuf, iv, authTag, encrypted]);

  const filepath = path.join(UPLOAD_DIR, `${relativePath}.enc`);
  await fs.mkdir(path.dirname(filepath), { recursive: true });
  await fs.writeFile(filepath, payload);

  return filepath;
}

export async function decryptFile(filepath: string): Promise<Buffer> {
  const key = getKey();
  const payload = await fs.readFile(filepath);

  const ivLen = payload.readUInt32BE(0);
  const iv = payload.subarray(4, 4 + ivLen);
  const authTag = payload.subarray(4 + ivLen, 4 + ivLen + 16);
  const encrypted = payload.subarray(4 + ivLen + 16);

  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);

  return Buffer.concat([decipher.update(encrypted), decipher.final()]);
}

export async function downloadAndEncryptPdf(
  url: string,
  contractId: string
): Promise<string> {
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) {
    throw new Error(`Failed to download signed PDF from DocuSeal: HTTP ${res.status}`);
  }
  const buffer = Buffer.from(await res.arrayBuffer());
  return encryptAndSave(buffer, `contracts/${contractId}/signed`);
}
