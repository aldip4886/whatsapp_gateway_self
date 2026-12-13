import { readFile } from "node:fs/promises";
import path from "node:path";
import { devLoginDecision } from "../../lib/dev-login";

export const dynamic = "force-dynamic";

// `next dev` runs from apps/web; the seed writes the file at the repository root.
const SESSION_FILE = process.env.DEV_SESSION_FILE ?? path.resolve(process.cwd(), "../../.dev-session");

async function readSessionToken(): Promise<string | undefined> {
  try {
    return await readFile(SESSION_FILE, "utf8");
  } catch {
    return undefined;
  }
}

const MISSING_SESSION_PAGE = `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>Dev login</title></head>
<body style="max-width:640px;margin:48px auto;font-family:system-ui">
<h1>Sesi development belum ada</h1>
<p>Jalankan <code>npm run db:seed:dev</code> dari folder proyek, lalu muat ulang halaman ini.</p>
</body></html>`;

export async function GET(request: Request): Promise<Response> {
  const decision = devLoginDecision({
    nodeEnv: process.env.NODE_ENV,
    flag: process.env.DEV_LOGIN,
    host: request.headers.get("host"),
    token: await readSessionToken(),
  });
  if (decision.kind === "disabled") return new Response("Not found", { status: 404 });
  if (decision.kind === "missing-session") {
    return new Response(MISSING_SESSION_PAGE, { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
  }
  return new Response(null, { status: 303, headers: { location: "/", "set-cookie": decision.cookie, "cache-control": "no-store" } });
}
