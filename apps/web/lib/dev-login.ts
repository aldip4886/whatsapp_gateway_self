/**
 * One-click login for local development. The API has no login page yet, so
 * `npm run db:seed:dev` writes its admin session token to `.dev-session` and
 * `/dev-login` turns it into the `wgw_session` cookie.
 *
 * It works only in `next dev`, with `DEV_LOGIN=1`, on a loopback host. Bind the
 * dev server to localhost (`next dev -H localhost`) so the Host header cannot
 * be spoofed from another machine on the network.
 */
export const DEV_SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const SESSION_TOKEN = /^[a-f0-9]{64}$/;

export type DevLoginInput = {
  nodeEnv: string | undefined;
  flag: string | undefined;
  host: string | null;
  token: string | undefined;
};

export type DevLoginDecision =
  | { kind: "disabled" }
  | { kind: "missing-session" }
  | { kind: "login"; cookie: string };

export function devLoginDecision(input: DevLoginInput): DevLoginDecision {
  if (input.nodeEnv !== "development" || input.flag !== "1" || !isLoopback(input.host)) return { kind: "disabled" };
  const token = input.token?.trim();
  if (!token || !SESSION_TOKEN.test(token)) return { kind: "missing-session" };
  return { kind: "login", cookie: `wgw_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${DEV_SESSION_MAX_AGE_SECONDS}` };
}

function isLoopback(host: string | null): boolean {
  if (!host) return false;
  const hostname = host.startsWith("[") ? host.slice(0, host.indexOf("]") + 1) : host.split(":")[0]!;
  return LOOPBACK_HOSTS.has(hostname);
}
