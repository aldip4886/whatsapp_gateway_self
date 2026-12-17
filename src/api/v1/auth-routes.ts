import type { SignInService } from "../../modules/team/application/sign-in-service.js";
import { ATTEMPT_LIFETIME_MS } from "../../modules/team/application/sign-in-service.js";
import type { RateLimiter } from "../../platform/rate-limit.js";

const GOOGLE_PATH = "/api/v1/auth/google";
const SESSION_COOKIE = "wgw_session";
/** Ties a sign-in attempt to the browser that started it. */
const ATTEMPT_COOKIE = "wgw_sign_in";

export type SignInRoutes = {
  service: Pick<SignInService, "start" | "finish" | "signOut">;
  /** False only when the gateway is served over plain HTTP on this machine. */
  secureCookies: boolean;
  limiter: RateLimiter;
};

type ReturnReason = "refused" | "expired" | "unavailable" | "cancelled" | "busy" | "not-configured";

/** The routes that work without a session. Returns undefined for any other request. */
export async function handleSignInRequest(request: Request, url: URL, signIn: SignInRoutes | undefined): Promise<Response | undefined> {
  if (request.method === "POST" && url.pathname === "/api/v1/auth/sign-out" && signIn) return signOut(request, signIn);
  const isStart = url.pathname === `${GOOGLE_PATH}/start`;
  if (request.method !== "GET" || (!isStart && url.pathname !== `${GOOGLE_PATH}/callback`)) return undefined;
  if (!signIn) return backToSignIn("not-configured");
  if (!(await signIn.limiter.allow(request.headers.get("x-client-address") ?? "unknown"))) return backToSignIn("busy");
  return isStart ? startSignIn(signIn) : finishSignIn(request, url, signIn);
}

async function startSignIn({ service, secureCookies }: SignInRoutes): Promise<Response> {
  const { url, state } = await service.start();
  return redirect(url, [cookie(ATTEMPT_COOKIE, state, { path: GOOGLE_PATH, maxAgeSeconds: ATTEMPT_LIFETIME_MS / 1_000, secure: secureCookies })]);
}

async function finishSignIn(request: Request, url: URL, { service, secureCookies: secure }: SignInRoutes): Promise<Response> {
  const clearAttempt = cookie(ATTEMPT_COOKIE, "", { path: GOOGLE_PATH, maxAgeSeconds: 0, secure });
  if (url.searchParams.has("error")) return backToSignIn("cancelled", [clearAttempt]);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const browserState = readCookie(request, ATTEMPT_COOKIE);
  if (!code) return backToSignIn("expired", [clearAttempt]);

  const outcome = await service.finish({ code, ...(state ? { state } : {}), ...(browserState ? { browserState } : {}) });
  if (outcome.kind !== "signed-in") return backToSignIn(outcome.kind, [clearAttempt]);
  const maxAgeSeconds = Math.floor((outcome.expiresAt.getTime() - Date.now()) / 1_000);
  return redirect("/", [cookie(SESSION_COOKIE, outcome.token, { path: "/", maxAgeSeconds, secure }), clearAttempt]);
}

async function signOut(request: Request, { service, secureCookies: secure }: SignInRoutes): Promise<Response> {
  const token = readCookie(request, SESSION_COOKIE);
  if (token) await service.signOut(token);
  return new Response(null, { status: 204, headers: responseHeaders([cookie(SESSION_COOKIE, "", { path: "/", maxAgeSeconds: 0, secure })]) });
}

function backToSignIn(reason: ReturnReason, cookies: readonly string[] = []): Response {
  return redirect(`/login?error=${reason}`, cookies);
}

/** Paths stay relative: the browser sees the web app's address, not the API's. */
function redirect(location: string, cookies: readonly string[]): Response {
  const headers = responseHeaders(cookies);
  headers.set("location", location);
  return new Response(null, { status: 302, headers });
}

function responseHeaders(cookies: readonly string[]): Headers {
  const headers = new Headers({ "cache-control": "no-store" });
  for (const value of cookies) headers.append("set-cookie", value);
  return headers;
}

function cookie(name: string, value: string, { path, maxAgeSeconds, secure }: { path: string; maxAgeSeconds: number; secure: boolean }): string {
  return `${name}=${value}; Path=${path}; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure ? "; Secure" : ""}`;
}

function readCookie(request: Request, name: string): string | undefined {
  return request.headers.get("cookie")?.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1) || undefined;
}
