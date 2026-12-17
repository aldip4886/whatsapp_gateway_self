import { describe, expect, it } from "vitest";
import {
  acceptsContactName,
  campaignFormFromDetail,
  campaignPayloadFromForm,
  describeVariableKey,
  emptyCampaignForm,
  orderedVariableKeys,
  recipientPreviewFromForm,
  withDefaultSender,
  withTemplate,
} from "../../apps/web/lib/campaign-form.js";

const senderId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const tagId = "cccccccc-cccc-cccc-cccc-cccccccccccc";

describe("campaign form", () => {
  it("builds a text draft payload for the selected audience source only", () => {
    const form = { ...emptyCampaignForm(), name: " Promo ", senderId, text: "Halo", audienceSource: "tags" as const, audienceIds: [tagId] };

    expect(campaignPayloadFromForm(form)).toEqual({ ok: true, payload: { name: "Promo", senderId, message: { kind: "text", body: "Halo" }, tagIds: [tagId] } });
  });

  it("parses contact IDs from free text", () => {
    const form = { ...emptyCampaignForm(), name: "P", senderId, text: "Halo", audienceSource: "contacts" as const, contactIdsText: `${tagId},\n ${senderId} ` };

    expect(campaignPayloadFromForm(form)).toMatchObject({ ok: true, payload: { contactIds: [tagId, senderId] } });
  });

  it("builds a template payload with only the catalog variable keys", () => {
    const template = { id: "t-1", providerTemplateId: "promo", name: "promo", language: "id", category: "MARKETING" as const, status: "APPROVED" as const, variables: ["header.image", "1"] };
    const form = withTemplate({ ...emptyCampaignForm(), name: "P", senderId, messageKind: "template" as const, audienceSource: "tags" as const, audienceIds: [tagId], variables: { stale: "x" } }, template);

    expect(form.variables).toEqual({ "header.image": "", "1": "" });
    const filled = { ...form, variables: { "header.image": "https://cdn.example.test/a.jpg", "1": "Ari" } };
    expect(campaignPayloadFromForm(filled)).toMatchObject({ ok: true, payload: { message: { kind: "template", templateId: "promo", language: "id", variables: { "header.image": "https://cdn.example.test/a.jpg", "1": "Ari" } } } });
  });

  it("builds a media payload and omits blank optional fields", () => {
    const form = { ...emptyCampaignForm(), name: "P", senderId, messageKind: "media" as const, mediaType: "image" as const, mediaUrl: "https://cdn.example.test/a.jpg", caption: " ", audienceSource: "tags" as const, audienceIds: [tagId] };

    expect(campaignPayloadFromForm(form)).toMatchObject({ ok: true, payload: { message: { kind: "media", mediaType: "image", url: "https://cdn.example.test/a.jpg" } } });
    expect(campaignPayloadFromForm(form)).not.toMatchObject({ payload: { message: { caption: expect.anything() } } });
  });

  it.each([
    [{ name: "" }, "Nama campaign wajib diisi."],
    [{ senderId: "" }, "Pilih sender."],
    [{ text: " " }, "Isi pesan teks wajib diisi."],
    [{ audienceIds: [] }, "Pilih minimal satu audiens."],
    [{ messageKind: "template" as const, templateId: "" }, "Pilih template."],
    [{ messageKind: "template" as const, templateId: "promo", templateLanguage: "id", variables: { "1": " " } }, "Isi semua variabel template."],
    [{ messageKind: "media" as const, mediaUrl: "http://x" }, "URL media harus HTTPS."],
  ])("rejects an incomplete form %o", (override, error) => {
    const form = { ...emptyCampaignForm(), name: "P", senderId, text: "Halo", audienceSource: "tags" as const, audienceIds: [tagId], ...override };

    expect(campaignPayloadFromForm(form)).toEqual({ ok: false, error });
  });

  it("prefills the form from a stored draft and its audience", () => {
    const form = campaignFormFromDetail({
      id: "campaign-1", name: "Promo", state: "DRAFT", approved: false, recipientCount: 3, updatedAt: "2026-12-13T00:00:00.000Z",
      senderId, approvalThreshold: 1000,
      message: { kind: "template", templateId: "promo", language: "id", variables: { "1": "Ari" }, parameterFormat: "NAMED" },
      audience: { source: "contacts", ids: [tagId] },
    });

    expect(form).toMatchObject({ name: "Promo", senderId, messageKind: "template", templateId: "promo", templateLanguage: "id", variables: { "1": "Ari" }, audienceSource: "contacts", contactIdsText: tagId });
  });

  it("asks for a new audience when the draft has none stored", () => {
    const form = campaignFormFromDetail({
      id: "campaign-1", name: "Promo", state: "DRAFT", approved: false, recipientCount: 3, updatedAt: "2026-12-13T00:00:00.000Z",
      senderId, approvalThreshold: 1000, message: { kind: "text", body: "Halo" }, audience: null,
    });

    expect(form).toMatchObject({ audienceSource: "tags", audienceIds: [], text: "Halo" });
  });

  it("picks the only active sender for a new draft and keeps an explicit choice", () => {
    const one = [{ id: senderId, displayName: "Toko", providerPhoneNumberId: "1" }];
    const two = [...one, { id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", displayName: null, providerPhoneNumberId: "2" }];

    expect(withDefaultSender(emptyCampaignForm(), one).senderId).toBe(senderId);
    expect(withDefaultSender(emptyCampaignForm(), two).senderId).toBe("");
    expect(withDefaultSender({ ...emptyCampaignForm(), senderId: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb" }, one).senderId).toBe("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb");
  });

  it("orders variable fields as the catalog declares them, not as storage returned them", () => {
    const form = { ...emptyCampaignForm(), templateId: "promo", templateLanguage: "id", variables: { discount: "20%", first_name: "Budi", "header.store": "Toko" } };
    const catalog = [{ id: "t-1", providerTemplateId: "promo", name: "promo", language: "id", category: "MARKETING" as const, status: "APPROVED" as const, variables: ["header.store", "first_name", "discount"] }];

    expect(orderedVariableKeys(form, catalog)).toEqual(["header.store", "first_name", "discount"]);
    expect(orderedVariableKeys({ ...form, templateId: "gone" }, catalog)).toEqual(["discount", "first_name", "header.store"]);
  });

  it.each([
    ["1", "Body {{1}}"],
    ["first_name", "Body {{first_name}}"],
    ["header.1", "Header {{1}}"],
    ["header.image", "Header gambar (URL HTTPS)"],
    ["header.document", "Header dokumen (URL HTTPS)"],
    ["button.2", "Tombol #3 (akhiran URL)"],
  ])("labels variable key %s", (key, label) => {
    expect(describeVariableKey(key)).toBe(label);
  });

  describe("contact name variables", () => {
    const base = { ...emptyCampaignForm(), name: "P", senderId, messageKind: "template" as const, templateId: "promo", templateLanguage: "id", audienceSource: "tags" as const, audienceIds: [tagId] };

    it("sends the contact field, omitting a blank fallback", () => {
      const form = { ...base, variables: { "1": { field: "name" as const, fallback: " " }, "2": { field: "name" as const, fallback: " Anda " } } };

      expect(campaignPayloadFromForm(form)).toMatchObject({ ok: true, payload: { message: { variables: { "1": { field: "name" }, "2": { field: "name", fallback: "Anda" } } } } });
      const result = campaignPayloadFromForm(form);
      expect(result.ok && result.payload.message.kind === "template" && result.payload.message.variables["1"]).toEqual({ field: "name" });
    });

    it("offers the contact name only where Meta accepts text", () => {
      expect(["1", "first_name", "header.1", "header.image", "button.0"].map(acceptsContactName)).toEqual([true, true, true, false, false]);
    });

    it("builds a preview request without a name or sender, and asks for an audience first", () => {
      const form = { ...base, name: "", senderId: "", variables: { "1": { field: "name" as const } } };

      expect(recipientPreviewFromForm(form)).toEqual({ ok: true, payload: { tagIds: [tagId], message: { kind: "template", templateId: "promo", language: "id", variables: { "1": { field: "name" } } } } });
      expect(recipientPreviewFromForm({ ...form, audienceIds: [] })).toEqual({ ok: false, error: "Pilih minimal satu audiens." });
    });

    it("sends one participant list with its columns", () => {
      const form = { ...base, audienceSource: "lists" as const, variables: { "1": { field: "column" as const, column: "Pelatihan", fallback: "" } } };

      expect(campaignPayloadFromForm(form)).toEqual({ ok: true, payload: { name: "P", senderId, listIds: [tagId], message: { kind: "template", templateId: "promo", language: "id", variables: { "1": { field: "column", column: "Pelatihan" } } } } });
    });

    it("restores a stored contact field", () => {
      const form = campaignFormFromDetail({
        id: "c", name: "P", state: "DRAFT", approved: false, recipientCount: 1, updatedAt: "2026-12-13T00:00:00.000Z", senderId, approvalThreshold: 1000,
        message: { kind: "template", templateId: "promo", language: "id", variables: { "1": { field: "name", fallback: "Anda" } } },
        audience: { source: "tags", ids: [tagId] },
      });

      expect(form.variables).toEqual({ "1": { field: "name", fallback: "Anda" } });
    });
  });
});
