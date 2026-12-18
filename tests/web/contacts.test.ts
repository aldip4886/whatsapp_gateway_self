import { describe, expect, it, vi } from "vitest";
import { listContacts, localPhone } from "../../apps/web/lib/contacts-api.js";

describe("contacts page", () => {
  it("asks for a page of contacts, with the search when there is one", async () => {
    const fetcher = vi.fn(async (_url: string | URL | Request) => new Response(JSON.stringify({ contacts: [], total: 0, page: 1, limit: 20 })));
    await listContacts({ search: " agus ", page: 2 }, fetcher);
    await listContacts({ search: "", page: 1 }, fetcher);
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual(["/api/v1/contacts?page=2&limit=20&query=agus", "/api/v1/contacts?page=1&limit=20"]);
  });

  it("shows Indonesian numbers the way people write them", () => {
    expect(localPhone("+6281100000013")).toBe("0811-0000-0013");
    expect(localPhone("+14155550100")).toBe("+14155550100");
  });
});
