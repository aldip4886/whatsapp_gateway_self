import { createHmac, timingSafeEqual } from "node:crypto";

export function verifyMetaSignature(rawBody: string, signatureHeader: string | undefined, appSecret: string): boolean {
  if (!signatureHeader?.startsWith("sha256=")) return false;
  const expected = Buffer.from(createHmac("sha256", appSecret).update(rawBody).digest("hex"), "utf8");
  const actual = Buffer.from(signatureHeader.slice("sha256=".length), "utf8");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
