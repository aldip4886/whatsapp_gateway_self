import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import type { ApiDependencies } from "./v1/router.js";
import { handleApiRequest } from "./v1/router.js";

export function createApiServer(dependencies: ApiDependencies): Server {
  return createServer(async (incoming: IncomingMessage, outgoing: ServerResponse) => {
    const requestedId = incoming.headers["x-request-id"];
    const requestId = typeof requestedId === "string" && /^[A-Za-z0-9._-]{1,128}$/.test(requestedId) ? requestedId : randomUUID();
    try {
      const body = await readBody(incoming);
      const headers = new Headers();
      for (const [key, value] of Object.entries(incoming.headers)) {
        if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(", ") : value);
      }
      headers.set("x-request-id", requestId);
      headers.set("x-client-address", clientAddress(incoming));
      const request = new Request(`http://${incoming.headers.host ?? "localhost"}${incoming.url ?? "/"}`, {
        method: incoming.method ?? "GET",
        headers,
        ...(body.length === 0 ? {} : { body }),
      });
      const response = await handleApiRequest(request, dependencies);
      outgoing.statusCode = response.status;
      response.headers.forEach((value, key) => outgoing.setHeader(key, value));
      const cookies = response.headers.getSetCookie();
      if (cookies.length > 0) outgoing.setHeader("set-cookie", cookies);
      outgoing.setHeader("x-request-id", requestId);
      outgoing.end(await response.text());
    } catch (error) {
      console.error(JSON.stringify({
        event: "api_request_failed",
        requestId,
        method: incoming.method ?? "GET",
        errorType: error instanceof Error ? error.name : "UnknownError",
      }));
      outgoing.statusCode = 500;
      outgoing.setHeader("content-type", "application/json");
      outgoing.setHeader("x-request-id", requestId);
      outgoing.end(JSON.stringify({ error: "Internal server error" }));
    }
  });
}

/**
 * Who is calling, for rate limits. Only a proxy on this machine, such as the web
 * app, may name another address, and only the entry it added itself is used.
 */
function clientAddress(request: IncomingMessage): string {
  const address = (request.socket.remoteAddress ?? "unknown").replace(/^::ffff:/, "");
  if (address !== "127.0.0.1" && address !== "::1") return address;
  const forwarded = request.headers["x-forwarded-for"];
  return (Array.isArray(forwarded) ? forwarded.join(",") : forwarded)?.split(",").at(-1)?.trim() || address;
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    request.on("error", reject);
  });
}
