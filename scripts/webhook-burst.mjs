import { createHmac, randomUUID } from "node:crypto";

const endpoint = new URL(process.env.WEBHOOK_BURST_URL ?? "http://127.0.0.1:3000/webhooks/whatsapp");
const secret = process.env.WHATSAPP_APP_SECRET;
const requestCount = Number(process.env.WEBHOOK_BURST_COUNT ?? 1_000);
const concurrency = Number(process.env.WEBHOOK_BURST_CONCURRENCY ?? 50);
const maxP95Ms = Number(process.env.WEBHOOK_BURST_MAX_P95_MS ?? 2_500);
const localHosts = new Set(["localhost", "127.0.0.1", "::1"]);

if (!localHosts.has(endpoint.hostname)) throw new Error("Webhook burst checks are restricted to a local API URL.");
if (!secret) throw new Error("Set WHATSAPP_APP_SECRET for the local webhook burst check.");
if (![requestCount, concurrency, maxP95Ms].every(Number.isSafeInteger) || requestCount < 1 || concurrency < 1 || maxP95Ms < 1) {
  throw new Error("Webhook burst count, concurrency, and P95 limit must be positive integers.");
}

const body = JSON.stringify({ object: "whatsapp_business_account", entry: [] });
const signature = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
const eventId = `release-burst-${randomUUID()}`;
const latencies = [];
const statusCounts = new Map();
let nextRequest = 0;

async function sendOne() {
  while (nextRequest < requestCount) {
    nextRequest += 1;
    const startedAt = performance.now();
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-hub-signature-256": signature,
        "x-meta-event-id": eventId,
      },
      body,
      signal: AbortSignal.timeout(10_000),
    });
    latencies.push(performance.now() - startedAt);
    statusCounts.set(response.status, (statusCounts.get(response.status) ?? 0) + 1);
    await response.arrayBuffer();
  }
}

await Promise.all(Array.from({ length: Math.min(concurrency, requestCount) }, sendOne));
latencies.sort((left, right) => left - right);
const p95Ms = Math.round(latencies[Math.ceil(latencies.length * 0.95) - 1] ?? 0);
const accepted = statusCounts.get(202) ?? 0;
const duplicates = statusCounts.get(200) ?? 0;
const failures = requestCount - accepted - duplicates;
const result = {
  event: "webhook_burst_check_completed",
  requestCount,
  concurrency: Math.min(concurrency, requestCount),
  accepted,
  duplicates,
  failures,
  p95Ms,
  statusCodes: Object.fromEntries(statusCounts),
};
process.stdout.write(`${JSON.stringify(result)}\n`);

if (accepted !== 1 || duplicates !== requestCount - 1 || failures !== 0 || p95Ms > maxP95Ms) process.exitCode = 1;
