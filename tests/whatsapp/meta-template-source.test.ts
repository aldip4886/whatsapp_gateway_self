import { describe, expect, it, vi } from "vitest";
import { MetaCloudApiError } from "../../src/adapters/whatsapp/meta-cloud-api.js";
import { MetaTemplateSource } from "../../src/adapters/whatsapp/meta-template-source.js";

const options = { accessToken: "secret", apiVersion: "v23.0", businessAccountId: "waba-1" };

function page(data: unknown[], next?: string): Response {
  return new Response(JSON.stringify({ data, ...(next ? { paging: { next } } : {}) }), { status: 200 });
}

const body = (text: string) => ({ type: "BODY", text });

describe("MetaTemplateSource", () => {
  it("requests the business account templates with a bearer token and maps positional body variables", async () => {
    const transport = vi.fn(async (_url: string, _init: RequestInit) => page([
      { name: "welcome_v2", language: "id", status: "APPROVED", category: "UTILITY", parameter_format: "POSITIONAL", components: [{ type: "HEADER", format: "TEXT", text: "Halo" }, body("Hai {{1}}, pesanan {{2}} siap. {{1}}")] },
    ]));

    await expect(new MetaTemplateSource({ ...options, transport }).listTemplates()).resolves.toEqual({
      templates: [{ providerTemplateId: "welcome_v2", name: "welcome_v2", language: "id", category: "UTILITY", status: "APPROVED", parameterFormat: "POSITIONAL", variables: ["1", "2"], body: "Hai {{1}}, pesanan {{2}} siap. {{1}}" }],
      skipped: [],
    });
    const [url, init] = transport.mock.calls[0]!;
    expect(url).toMatch(/^https:\/\/graph\.facebook\.com\/v23\.0\/waba-1\/message_templates\?/);
    expect(new URL(url).searchParams.get("fields")).toContain("components");
    expect(init.headers).toMatchObject({ authorization: "Bearer secret" });
  });

  it("follows Graph API paging until the last page", async () => {
    const transport = vi.fn()
      .mockResolvedValueOnce(page([{ name: "a", language: "id", status: "APPROVED", category: "MARKETING", components: [body("A")] }], "https://graph.facebook.com/v23.0/waba-1/message_templates?after=cursor"))
      .mockResolvedValueOnce(page([{ name: "a", language: "en", status: "PENDING", category: "MARKETING", components: [body("A")] }]));

    const result = await new MetaTemplateSource({ ...options, transport }).listTemplates();
    expect(result.templates.map((template) => `${template.providerTemplateId}:${template.language}`)).toEqual(["a:id", "a:en"]);
    expect(transport.mock.calls[1]![0]).toBe("https://graph.facebook.com/v23.0/waba-1/message_templates?after=cursor");
  });

  it("refuses to send the access token to a paging URL outside the Graph API", async () => {
    const transport = vi.fn().mockResolvedValueOnce(page([], "https://attacker.example/steal"));

    await expect(new MetaTemplateSource({ ...options, transport }).listTemplates()).rejects.toThrow("Meta template paging URL is not a Graph API URL.");
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["IN_APPEAL", "PENDING"],
    ["REJECTED", "REJECTED"],
    ["PAUSED", "PAUSED"],
    ["DISABLED", "PAUSED"],
    ["PENDING_DELETION", "PAUSED"],
    ["SOMETHING_NEW", "PAUSED"],
  ])("maps provider status %s to catalog status %s", async (providerStatus, status) => {
    const transport = vi.fn(async () => page([{ name: "a", language: "id", status: providerStatus, category: "UTILITY", components: [body("A")] }]));

    const result = await new MetaTemplateSource({ ...options, transport }).listTemplates();
    expect(result.templates[0]).toMatchObject({ status });
  });

  it("maps named, header, media header, and URL button variables to component-scoped keys", async () => {
    const transport = vi.fn(async () => page([
      { name: "named", language: "id", status: "APPROVED", category: "MARKETING", parameter_format: "NAMED", components: [{ type: "HEADER", format: "TEXT", text: "Toko {{store}}" }, body("Hai {{first_name}}, {{first_name}}")] },
      { name: "media", language: "id", status: "APPROVED", category: "MARKETING", components: [{ type: "HEADER", format: "IMAGE" }, body("Promo {{1}}")] },
      { name: "header_var", language: "id", status: "APPROVED", category: "MARKETING", components: [{ type: "HEADER", format: "TEXT", text: "Hai {{1}}" }, body("A")] },
      { name: "url_button", language: "id", status: "APPROVED", category: "MARKETING", components: [body("A"), { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY", text: "Ya" }, { type: "URL", url: "https://shop.example/{{1}}" }] }] },
    ]));

    const result = await new MetaTemplateSource({ ...options, transport }).listTemplates();
    expect(result.skipped).toEqual([]);
    expect(result.templates.map(({ providerTemplateId, variables, parameterFormat }) => ({ providerTemplateId, variables, parameterFormat }))).toEqual([
      { providerTemplateId: "named", variables: ["header.store", "first_name"], parameterFormat: "NAMED" },
      { providerTemplateId: "media", variables: ["header.image", "1"], parameterFormat: "POSITIONAL" },
      { providerTemplateId: "header_var", variables: ["header.1"], parameterFormat: "POSITIONAL" },
      { providerTemplateId: "url_button", variables: ["button.1"], parameterFormat: "POSITIONAL" },
    ]);
  });

  it("skips templates the dispatch adapter cannot fill and reports why", async () => {
    const transport = vi.fn(async () => page([
      { name: "otp", language: "id", status: "APPROVED", category: "AUTHENTICATION", components: [body("{{1}}"), { type: "BUTTONS", buttons: [{ type: "OTP", otp_type: "COPY_CODE" }] }] },
      { name: "location", language: "id", status: "APPROVED", category: "UTILITY", components: [{ type: "HEADER", format: "LOCATION" }, body("A")] },
      { name: "bad_name", language: "id", status: "APPROVED", category: "MARKETING", parameter_format: "NAMED", components: [body("Hai {{First Name}}")] },
      { name: "gap", language: "id", status: "APPROVED", category: "UTILITY", components: [body("{{1}} {{3}}")] },
      { name: "odd_category", language: "id", status: "APPROVED", category: "OTHER", components: [body("A")] },
      { name: "static_buttons", language: "id", status: "APPROVED", category: "MARKETING", components: [body("A"), { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY", text: "Ya" }, { type: "URL", url: "https://shop.example" }, { type: "PHONE_NUMBER", phone_number: "+62" }] }] },
    ]));

    const result = await new MetaTemplateSource({ ...options, transport }).listTemplates();
    expect(result.templates.map((template) => template.providerTemplateId)).toEqual(["static_buttons"]);
    expect(result.skipped).toEqual([
      { providerTemplateId: "otp", language: "id", reason: "Template button parameters are not supported." },
      { providerTemplateId: "location", language: "id", reason: "Location template headers are not supported." },
      { providerTemplateId: "bad_name", language: "id", reason: "Named template parameters must use lowercase letters, digits, and underscores." },
      { providerTemplateId: "gap", language: "id", reason: "Template body variables must be numbered from {{1}} without gaps." },
      { providerTemplateId: "odd_category", language: "id", reason: "Template category is not supported." },
    ]);
  });

  it("raises a classified provider error for a failed request", async () => {
    const transport = vi.fn(async () => new Response("{}", { status: 401 }));

    await expect(new MetaTemplateSource({ ...options, transport }).listTemplates()).rejects.toBeInstanceOf(MetaCloudApiError);
  });
});
