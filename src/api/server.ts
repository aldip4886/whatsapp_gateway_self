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
      const request = new Request(`http://${incoming.headers.host ?? "localhost"}${incoming.url ?? "/"}`, {
        method: incoming.method ?? "GET",
        headers,
        ...(body.length === 0 ? {} : { body }),
      });
      const response = await handleApiRequest(request, dependencies);
      outgoing.statusCode = response.status;
      response.headers.forEach((value, key) => outgoing.setHeader(key, value));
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

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    request.on("error", reject);
  });
}
