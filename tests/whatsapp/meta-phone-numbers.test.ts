import { describe, expect, it, vi } from "vitest";
import { findBusinessPhoneNumber } from "../../src/adapters/whatsapp/meta-phone-numbers.js";

const options = { accessToken: "secret", apiVersion: "v23.0", businessAccountId: "waba-1" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("findBusinessPhoneNumber", () => {
  it("returns the phone number when it belongs to the business account", async () => {
    const transport = vi.fn(async (_url: string, _init: RequestInit) => json({
      data: [
        { id: "111", display_phone_number: "+1 555-0100", verified_name: "Test Number" },
        { id: "222", display_phone_number: "+62 812-0000-0000", verified_name: "Toko Maju" },
      ],
    }));

    await expect(findBusinessPhoneNumber({ ...options, phoneNumberId: "222", transport }))
      .resolves.toEqual({ id: "222", displayPhoneNumber: "+62 812-0000-0000", verifiedName: "Toko Maju" });
    const [url, init] = transport.mock.calls[0]!;
    expect(url).toMatch(/^https:\/\/graph\.facebook\.com\/v23\.0\/waba-1\/phone_numbers\?/);
    expect(init.headers).toMatchObject({ authorization: "Bearer secret" });
  });

  it("explains when the phone number is not in the business account", async () => {
    const transport = async () => json({ data: [{ id: "111", display_phone_number: "+1 555-0100", verified_name: "Test" }] });

    await expect(findBusinessPhoneNumber({ ...options, phoneNumberId: "999", transport }))
      .rejects.toThrow("Phone number ID 999 is not registered in WhatsApp Business Account waba-1.");
  });

  it("passes Meta's error message through without the token", async () => {
    const transport = async () => json({ error: { message: "Invalid OAuth access token - Cannot parse access token", code: 190 } }, 401);

    await expect(findBusinessPhoneNumber({ ...options, phoneNumberId: "222", transport }))
      .rejects.toThrow("Meta rejected the request (401): Invalid OAuth access token - Cannot parse access token");
  });
});
